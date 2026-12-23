import { cleanPacks } from "@/pos/lookup";
import { branchPrice } from "@/pos/price-lists";
import { primaryPrices } from "./price-list-prices";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { branchPricing, cleanCustomer } from "@/pos/cart";
import { buildSale, paymentMethodEnabled, paymentProblem, priceSale, sameTotal, settlePayment, shareByWeight } from "@/pos/checkout";
import { normalizeSettings } from "@/pos/settings";
import { catalogRecordProblem, customerStep, itemSaveProblem } from "@/pos/catalog";
import { variantFullName } from "@/pos/variants";
import { COMPANY_LOGO_EXTENSIONS, companyLogoProblem } from "@/pos/company";
import { normalizeCardNumber } from "@/pos/nfc";
import { offlineSaleProblem } from "@/pos/offline";
import { orderTotals } from "@/pos/order";

import {
  heldOrderFromRow,
  orderCustomerFromRow,
  promotionFromRow,
  stockTransactionFromRow,
} from "./catalog-mapping";
import type { PosDatabase } from "./pos-database";
import { catalogScreen } from "@/pos/permissions";
import { loadManagedBranch, posAdmin, requireCompanyAdmin, requireScreen } from "./supabase-admin.server";
import type {
  CatalogRecord,
  ItemSave,
  CheckoutInput,
  HeldOrder,
  OfflineSale,
  OrderCustomer,
  OrderDraft,
  Product,
  Promotion,
  Sale,
  StockTransaction,
} from "./types";

type CallerClient = SupabaseClient<Database>;

/** The caller's own access rules decide: a branch they can't open is simply not returned. */
export async function requireBranchAccess(caller: CallerClient, companyId: string, branchId: string) {
  const { data, error } = await (caller as unknown as SupabaseClient<PosDatabase>)
    .schema("pos")
    .from("branches")
    .select("id")
    .eq("id", branchId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
}

async function requireCompanyMember(caller: CallerClient, userId: string, companyId: string) {
  const { data, error } = await (caller as unknown as SupabaseClient<PosDatabase>)
    .schema("pos")
    .rpc("is_company_member", { _user_id: userId, _company_id: companyId });
  if (error || data !== true) throw new Error("forbidden");
}

export async function applyStockChange(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  input: { type: "stock_in" | "stock_out"; productId: string; quantity: number; reason: string; note: string },
): Promise<StockTransaction> {
  await requireScreen(caller, userId, companyId, "stock");
  await requireBranchAccess(caller, companyId, branchId);
  const { data, error } = await posAdmin().rpc("apply_stock_change", {
    p_user_id: userId,
    p_company_id: companyId,
    p_branch_id: branchId,
    p_product_id: input.productId,
    p_type: input.type,
    p_quantity: input.quantity,
    p_reason: input.reason,
    p_note: input.note,
  });
  if (error || !data) {
    if (error?.message.includes("insufficient_stock")) throw new Error("insufficient_stock");
    throw new Error("server");
  }
  return stockTransactionFromRow(data);
}

/**
 * Keeps each line's scanned packs (batch and expiry) with the saved sale. The sale itself is already saved, so
 * a failure here is logged and never turns a paid sale into an error.
 */
async function savePacks(saleId: string, lines: readonly { id: string; quantity: number; packs?: unknown }[]): Promise<void> {
  for (const line of lines) {
    const packs = cleanPacks(line.packs, line.quantity);
    if (packs.length === 0) continue;
    const { error } = await posAdmin().from("retail_items").update({ packs }).eq("retail_id", saleId).eq("product_id", line.id);
    if (error) console.error("The scanned packs of a sale could not be saved", saleId, error.message);
  }
}

/** Offers and item groups as saved now, so the held total matches what the cashier saw. */
async function companyPricing(companyId: string, itemIds: string[]): Promise<{ promotions: Promotion[]; products: Product[] }> {
  const [groups, products, promotions] = await Promise.all([
    posAdmin().from("product_groups").select("id, name").eq("company_id", companyId),
    // Only the order's own items: a long menu is never read whole to price one order.
    posAdmin().from("products").select("id, group_id, is_include_vat").eq("company_id", companyId).eq("active", true).in("id", itemIds),
    posAdmin().from("promotions").select("*").eq("company_id", companyId).eq("active", true),
  ]);
  if (groups.error || products.error || promotions.error) throw new Error("server");
  const groupName = (id: string) => groups.data.find((group) => group.id === id)?.name;
  return {
    promotions: promotions.data.flatMap((row) => promotionFromRow(row, groupName) ?? []),
    products: products.data.map((row) => ({
      id: row.id,
      name: "",
      price: 0,
      category: groupName(row.group_id) ?? "",
      isIncludeVat: row.is_include_vat,
    })),
  };
}

const HELD_DRAFT_MAX_BYTES = 200 * 1024;

export async function holdOrder(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  draft: OrderDraft,
): Promise<HeldOrder> {
  await requireBranchAccess(caller, companyId, branchId);
  if (draft.lines.length === 0) throw new Error("server");
  if (JSON.stringify(draft).length > HELD_DRAFT_MAX_BYTES) throw new Error("server");
  const [{ promotions, products }, settingsRow] = await Promise.all([
    companyPricing(companyId, draft.lines.map((line) => line.id)),
    posAdmin().from("branch_settings").select("settings").eq("branch_id", branchId).maybeSingle(),
  ]);
  if (settingsRow.error) throw new Error("server");
  const settings = normalizeSettings(settingsRow.data?.settings);
  const total = orderTotals(draft.lines, branchPricing(draft, promotions, products, settings)).total;
  const { data, error } = await posAdmin()
    .from("held_orders")
    .insert({ company_id: companyId, branch_id: branchId, draft, total, held_by: userId })
    .select("*")
    .single();
  if (error || !data) throw new Error("server");
  return heldOrderFromRow(data);
}

/** The customer on an order, found by mobile number, or by name for a card with no mobile number. */
async function orderCustomerRow(companyId: string, customer: OrderDraft["customer"]) {
  const mobile = customer.mobile.trim();
  const name = customer.name.trim();
  if (!mobile && !name) return null;
  const query = posAdmin().from("customers").select("*").eq("company_id", companyId).eq("active", true);
  const { data, error } = await (mobile
    ? query.eq("mobile", mobile)
    : query.eq("name", name).not("card_number", "is", null)
  )
    .order("discount_percent", { ascending: false })
    .limit(1);
  if (error) throw new Error("server");
  return data[0] ?? null;
}

/**
 * Takes payment and saves the sale. Names, prices, offers and discounts are read from the database,
 * never taken from the till; a total that differs from what the cashier saw is refused.
 */
export async function checkout(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  input: CheckoutInput,
): Promise<Sale> {
  await requireBranchAccess(caller, companyId, branchId);
  // A cashier sells only inside their own open shift.
  const { requireOpenShift } = await import("./supabase-shifts.server");
  await requireOpenShift(userId, branchId);
  const db = posAdmin();
  const { draft } = input;
  const [prices, groups, products, promotionRows, settingsRow, customerRow] = await Promise.all([
    // What this branch charges: its Primary Price List first, the Default price for anything it lacks.
    primaryPrices(db, branchId, draft.lines.map((line) => line.id)),
    db.from("product_groups").select("id, name").eq("company_id", companyId),
    db.from("products").select("id, group_id, name, code, price, is_include_vat").eq("company_id", companyId).eq("active", true).in("id", draft.lines.map((line) => line.id)),
    db.from("promotions").select("*").eq("company_id", companyId).eq("active", true),
    db.from("branch_settings").select("settings").eq("branch_id", branchId).maybeSingle(),
    orderCustomerRow(companyId, draft.customer),
  ]);
  if (groups.error || products.error || promotionRows.error || settingsRow.error) throw new Error("server");
  const groupName = (id: string) => groups.data.find((group) => group.id === id)?.name;
  const productById = new Map(products.data.map((row) => [row.id, row]));

  // An item no longer on the menu, or a discount no longer offered, means the order has changed.
  const lines = draft.lines.map((line) => {
    const row = productById.get(line.id);
    if (!row) throw new Error("price_changed");
    return {
      id: row.id,
      name: row.name,
      quantity: line.quantity,
      unitPrice: branchPrice(Number(row.price), prices.get(row.id)),
      taxIncluded: row.is_include_vat,
      ...(cleanPacks(line.packs, line.quantity).length > 0 ? { packs: cleanPacks(line.packs, line.quantity) } : {}),
    };
  });
  let discount: OrderDraft["discount"];
  if (draft.discount) {
    const { data, error } = await db
      .from("discount_options")
      .select("*")
      .eq("id", draft.discount.id)
      .eq("company_id", companyId)
      .eq("active", true)
      .maybeSingle();
    if (error) throw new Error("server");
    if (!data) throw new Error("price_changed");
    discount = { id: data.id, name: data.name, type: data.type, value: Number(data.value) };
  }
  const customerPercent = Number(customerRow?.discount_percent ?? 0);
  const { discountPercent: _claimed, ...shownCustomer } = cleanCustomer(draft.customer);
  const priced: OrderDraft = {
    customer: { ...shownCustomer, ...(customerPercent > 0 ? { discountPercent: customerPercent } : {}) },
    lines,
    ...(discount ? { discount } : {}),
    ...(draft.customerDiscountApplied ? { customerDiscountApplied: true } : {}),
  };
  const promotions = promotionRows.data.flatMap((row) => promotionFromRow(row, groupName) ?? []);
  const menu: Product[] = products.data.map((row) => ({
    id: row.id,
    name: row.name,
    price: branchPrice(Number(row.price), prices.get(row.id)),
    category: groupName(row.group_id) ?? "",
    isIncludeVat: row.is_include_vat,
  }));
  const settings = normalizeSettings(settingsRow.data?.settings);
  const sale = priceSale(priced, branchPricing(priced, promotions, menu, settings));
  const total = sale.totals.total;
  if (!sameTotal(total, input.expectedTotal)) throw new Error("price_changed");
  if (total > 0 && !paymentMethodEnabled(input.payment.method, settings.enabledPaymentMethods)) {
    throw new Error("invalid_payment");
  }

  const balance = customerRow ? Number(customerRow.prepaid_balance) : undefined;
  if (paymentProblem(total, input.payment, balance)) {
    throw new Error(input.payment.method === "prepaid_balance" ? "insufficient_balance" : "invalid_payment");
  }
  let platform: { id: string; name: string } | null = null;
  if (input.payment.method === "platform" && total > 0) {
    const { data, error } = await db
      .from("payment_platforms")
      .select("id, name")
      .eq("id", input.payment.platformId ?? "")
      .eq("company_id", companyId)
      .eq("active", true)
      .maybeSingle();
    if (error) throw new Error("server");
    if (!data) throw new Error("invalid_payment");
    platform = data;
  }
  const payment = settlePayment(total, input.payment, platform?.name);
  const built = buildSale(
    { id: "", invoiceNumber: "", soldAt: "", cashierName: "" },
    priced.customer,
    sale,
    payment,
    settings.currency,
  );
  const lineNumber = new Map(sale.lines.map((line, index) => [line.id, index + 1]));
  const lineVat = shareByWeight(built.tax, sale.lines.map((line) => line.total));

  const { data, error } = await db.rpc("record_sale", {
    p_user_id: userId,
    p_company_id: companyId,
    p_branch_id: branchId,
    p_sale: {
      client_request_id: input.requestId,
      allow_negative_stock: settings.sellNegativeStock,
      order_type: priced.customer.takeaway ? "takeaway" : "dine_in",
      table_name: priced.customer.table ?? "",
      customer_id: customerRow?.id ?? "",
      customer_name: priced.customer.name,
      customer_mobile: priced.customer.mobile,
      currency: settings.currency,
      item_count: built.itemCount,
      subtotal: built.subtotal,
      discount_total: built.discountTotal,
      vat_percent: built.taxPercent,
      vat_total: built.tax,
      total,
      paid_total: payment?.tendered ?? 0,
      change_due: payment?.change ?? 0,
      items: sale.lines.map((line, index) => {
        const row = productById.get(line.id);
        return {
          line_number: index + 1,
          product_id: line.id,
          product_name: line.name,
          product_code: row?.code ?? "",
          group_name: row ? (groupName(row.group_id) ?? "") : "",
          quantity: line.quantity,
          unit_price: line.unitPrice,
          line_subtotal: line.total + line.discount,
          discount_amount: line.discount,
          vat_amount: lineVat[index] ?? 0,
          line_total: line.total,
        };
      }),
      discounts: sale.discounts.map((item) => ({
        line_number: item.lineId ? (lineNumber.get(item.lineId) ?? null) : null,
        source: item.source,
        promotion_id: item.promotionId ?? "",
        discount_option_id: item.discountOptionId ?? "",
        name: item.name,
        type: item.type ?? "",
        value: item.value ?? null,
        amount: item.amount,
      })),
      payment: payment
        ? {
            method: payment.method,
            platform: payment.platform ?? "",
            amount: payment.amount,
            tendered: payment.tendered,
            change_given: payment.change,
            reference: payment.reference ?? "",
          }
        : null,
    },
  });
  if (error || !data) {
    const message = error?.message ?? "";
    if (message.includes("insufficient_stock")) throw new Error("insufficient_stock");
    if (message.includes("insufficient_balance")) throw new Error("insufficient_balance");
    throw new Error("server");
  }
  if (!data.duplicate) await savePacks(data.id, lines);
  if (platform && !data.duplicate) {
    // Which platform record it was; the platform's name is already saved with the payment.
    await db.from("retail_payments").update({ platform_id: platform.id }).eq("retail_id", data.id);
  }
  return {
    ...built,
    id: data.id,
    invoiceNumber: data.invoice_number,
    soldAt: data.sold_at,
    cashierName: data.cashier_name,
  };
}

/**
 * Saves a sale the till made without internet. The money is already taken, so the till's own figures are
 * saved as sold (never priced again, never refused for stock); they must add up, and the same sale sent
 * twice is saved once.
 */
export async function recordOfflineSale(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  sale: OfflineSale,
): Promise<{ invoiceNumber: string; alreadySaved: boolean }> {
  await requireBranchAccess(caller, companyId, branchId);
  if (offlineSaleProblem(sale)) throw new Error("invalid_sale");
  const db = posAdmin();
  const [groups, products, customerRow] = await Promise.all([
    db.from("product_groups").select("id, name").eq("company_id", companyId),
    db.from("products").select("id, group_id, code").eq("company_id", companyId).in("id", sale.lines.map((line) => line.id)),
    orderCustomerRow(companyId, sale.customer),
  ]);
  if (groups.error || products.error) throw new Error("server");
  const productById = new Map(products.data.map((row) => [row.id, row]));
  const groupName = (id: string) => groups.data.find((group) => group.id === id)?.name ?? "";
  const lineNumber = new Map(sale.lines.map((line, index) => [line.id, index + 1]));
  const lineVat = shareByWeight(sale.tax, sale.lines.map((line) => line.total));
  const payment = sale.payment;

  const { data, error } = await db.rpc("record_sale", {
    p_user_id: userId,
    p_company_id: companyId,
    p_branch_id: branchId,
    p_sale: {
      client_request_id: sale.requestId,
      invoice_number: sale.invoiceNumber,
      sold_at: sale.soldAt,
      allow_negative_stock: true,
      order_type: sale.customer.takeaway ? "takeaway" : "dine_in",
      table_name: sale.customer.takeaway ? "" : (sale.customer.table ?? ""),
      customer_id: customerRow?.id ?? "",
      customer_name: sale.customer.name,
      customer_mobile: sale.customer.mobile,
      currency: sale.currency,
      item_count: sale.itemCount,
      subtotal: sale.subtotal,
      discount_total: sale.discountTotal,
      vat_percent: sale.taxPercent,
      vat_total: sale.tax,
      total: sale.total,
      paid_total: payment?.tendered ?? 0,
      change_due: payment?.change ?? 0,
      items: sale.lines.map((line, index) => {
        const row = productById.get(line.id);
        return {
          line_number: index + 1,
          // An item removed from the menu since the sale is still saved, by its name.
          product_id: row ? line.id : null,
          product_name: line.name,
          product_code: row?.code ?? "",
          group_name: row ? groupName(row.group_id) : "",
          quantity: line.quantity,
          unit_price: line.unitPrice,
          line_subtotal: line.total + line.discount,
          discount_amount: line.discount,
          vat_amount: lineVat[index] ?? 0,
          line_total: line.total,
        };
      }),
      discounts: sale.discounts.map((item) => ({
        line_number: item.lineId ? (lineNumber.get(item.lineId) ?? null) : null,
        source: item.source,
        promotion_id: item.promotionId ?? "",
        discount_option_id: item.discountOptionId ?? "",
        name: item.name,
        type: item.type ?? "",
        value: item.value ?? null,
        amount: item.amount,
      })),
      payment: payment
        ? {
            method: payment.method,
            platform: "",
            amount: payment.amount,
            tendered: payment.tendered,
            change_given: payment.change,
            reference: payment.reference ?? "",
          }
        : null,
    },
  });
  if (error || !data) {
    const message = error?.message ?? "";
    if (message.includes("duplicate")) throw new Error("duplicate");
    if (message.includes("invalid_invoice_number")) throw new Error("invalid_sale");
    throw new Error("server");
  }
  if (!data.duplicate) await savePacks(data.id, sale.lines);
  return { invoiceNumber: data.invoice_number, alreadySaved: data.duplicate === true };
}

export async function resumeHeldOrder(
  caller: CallerClient,
  companyId: string,
  branchId: string,
  orderId: string,
): Promise<HeldOrder> {
  await requireBranchAccess(caller, companyId, branchId);
  // Deleting and returning in one step: two tills can never resume the same order.
  const { data, error } = await posAdmin()
    .from("held_orders")
    .delete()
    .eq("id", orderId)
    .eq("branch_id", branchId)
    .eq("company_id", companyId)
    .select("*")
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("not_found");
  return heldOrderFromRow(data);
}

/**
 * The customer with this mobile number, for the till's Customer Details; null when the company has none. Only the
 * name is given back, and it is the same customer checkout would take for that number.
 */
export async function findCustomerByMobile(
  caller: CallerClient,
  userId: string,
  companyId: string,
  mobile: string,
): Promise<{ name: string } | null> {
  await requireCompanyMember(caller, userId, companyId);
  const row = await orderCustomerRow(companyId, { mobile, name: "" });
  return row ? { name: row.name } : null;
}

/**
 * Continue in Customer Details: the customer who has this mobile number is used as saved; a new number with a name
 * becomes a customer of the company, with no card, discount or balance; a new number without a name is not saved.
 */
export async function keepCustomerByMobile(
  caller: CallerClient,
  userId: string,
  companyId: string,
  mobile: string,
  name: string,
): Promise<{ found: boolean; saved: boolean; name: string }> {
  await requireCompanyMember(caller, userId, companyId);
  const row = await orderCustomerRow(companyId, { mobile, name: "" });
  const step = customerStep(row ? row.name : null, name);
  if (row) return { found: true, saved: false, name: row.name };
  if (step === "ask") return { found: false, saved: false, name: "" };
  const { error } = await posAdmin().from("customers").insert({ company_id: companyId, mobile: mobile.trim(), name: name.trim() });
  if (error) throw new Error("server");
  return { found: false, saved: true, name: name.trim() };
}

export async function findCustomerByCard(
  caller: CallerClient,
  userId: string,
  companyId: string,
  cardNumber: string,
): Promise<OrderCustomer> {
  await requireCompanyMember(caller, userId, companyId);
  const normalized = normalizeCardNumber(cardNumber);
  if (!normalized) throw new Error("unknown_card");
  const { data, error } = await posAdmin()
    .from("customers")
    .select("*")
    .eq("company_id", companyId)
    .eq("card_number", normalized)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("unknown_card");
  return orderCustomerFromRow(data);
}

type WriteResult = { data: { id: string } | null; error: { code?: string } | null };

/** A changed row that isn't this company's comes back empty and is refused. */
function finish(result: WriteResult) {
  if (result.error) throw new Error(result.error.code === "23505" ? "duplicate" : "server");
  if (!result.data) throw new Error("forbidden");
}

async function requireOwned(
  table: "product_groups" | "products" | "payment_platforms",
  companyId: string,
  id: string,
) {
  const { data, error } = await posAdmin()
    .from(table)
    .select("id")
    .eq("id", id)
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
}

/**
 * Saves an item with its variants. Every variant is a product row of its own sharing the item's details; a typed
 * stock number becomes a stock transaction for the difference at the open branch, and removed variants are deleted
 * (their past sales keep their lines).
 */
export async function saveItem(caller: CallerClient, userId: string, companyId: string, branchId: string, input: ItemSave): Promise<void> {
  await requireScreen(caller, userId, companyId, "items");
  if (itemSaveProblem(input)) throw new Error("server");
  const { item, variants, removed } = input;
  await requireOwned("product_groups", companyId, item.groupId);
  const db = posAdmin();
  const blank = (value: string) => value.trim() || null;

  const known = [...variants.flatMap((variant) => (variant.id ? [variant.id] : [])), ...removed];
  const stockNow = new Map<string, number>();
  if (known.length > 0) {
    const owned = await db.from("products").select("id").eq("company_id", companyId).in("id", known);
    if (owned.error) throw new Error("server");
    if (owned.data.length !== known.length) throw new Error("forbidden");
  }
  const countsStock = item.active && variants.some((variant) => variant.stock !== null);
  if (countsStock) {
    await requireBranchAccess(caller, companyId, branchId);
    if (known.length > 0) {
      const counts = await db.from("product_stock").select("product_id, quantity").eq("branch_id", branchId).in("product_id", known);
      if (counts.error) throw new Error("server");
      for (const row of counts.data) stockNow.set(row.product_id, Number(row.quantity));
    }
  }

  const name = item.name.trim();
  let mayChangeStock = false;
  for (const [index, variant] of variants.entries()) {
    const values = {
      group_id: item.groupId,
      name: variantFullName(name, variant.name, variants.length),
      name_ar: blank(item.nameAr),
      variant_item: name,
      variant_item_ar: blank(item.nameAr),
      variant_name: variant.name.trim(),
      variant_sort: index,
      code: blank(variant.code),
      price: variant.price,
      is_include_vat: item.isIncludeVat,
      description: blank(item.description),
      ingredients: item.ingredients.map((entry) => entry.trim()).filter(Boolean).slice(0, 50),
      track_stock: variant.stock !== null,
      stock_unit: item.stockUnit.trim(),
      stock_per_unit: item.stockPerUnit,
      sort_order: item.sortOrder,
      active: item.active,
    };
    const saved = variant.id
      ? await db.from("products").update(values).eq("id", variant.id).eq("company_id", companyId).select("id").maybeSingle()
      : await db.from("products").insert({ ...values, company_id: companyId }).select("id").maybeSingle();
    if (saved.error) throw new Error("server");
    if (!saved.data) throw new Error("forbidden");
    // The stock box holds the open branch's count: the difference is recorded as a stock transaction.
    const change = countsStock && variant.stock !== null ? variant.stock - (stockNow.get(saved.data.id) ?? 0) : 0;
    if (change === 0) continue;
    if (!mayChangeStock) {
      await requireScreen(caller, userId, companyId, "stock");
      mayChangeStock = true;
    }
    const applied = await db.rpc("apply_stock_change", {
      p_user_id: userId,
      p_company_id: companyId,
      p_branch_id: branchId,
      p_product_id: saved.data.id,
      p_type: change > 0 ? "stock_in" : "stock_out",
      p_quantity: change > 0 ? change / item.stockPerUnit : -change,
      p_reason: change > 0 ? "" : "Correction",
      p_note: "Stock set on the item's variants",
    });
    if (applied.error) throw new Error(applied.error.message.includes("insufficient_stock") ? "insufficient_stock" : "server");
  }
  if (removed.length > 0) {
    const gone = await db.from("products").delete().eq("company_id", companyId).in("id", removed);
    if (gone.error) throw new Error("server");
  }
}

export async function saveCatalogRecord(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  record: CatalogRecord,
): Promise<void> {
  // Items, groups, discounts and offers follow the user's screens; tables, customers and platforms stay the admin's.
  const screen = catalogScreen(record.kind);
  if (screen) await requireScreen(caller, userId, companyId, screen);
  else await requireCompanyAdmin(caller, userId, companyId);
  if (catalogRecordProblem(record)) throw new Error("server");
  const db = posAdmin();
  const name = record.name.trim();
  const blank = (value: string) => value.trim() || null;

  switch (record.kind) {
    case "group": {
      // Left out by a caller that does not know the Arabic name, so the saved one stays.
      const values = { name, sort_order: record.sortOrder, active: record.active, ...(record.nameAr === undefined ? {} : { name_ar: blank(record.nameAr) }) };
      finish(
        record.id
          ? await db.from("product_groups").update(values).eq("id", record.id).eq("company_id", companyId).select("id").maybeSingle()
          : await db.from("product_groups").insert({ ...values, company_id: companyId }).select("id").maybeSingle(),
      );
      return;
    }
    case "item": {
      await requireOwned("product_groups", companyId, record.groupId);
      const values = {
        group_id: record.groupId,
        name,
        ...(record.nameAr === undefined ? {} : { name_ar: blank(record.nameAr) }),
        code: blank(record.code),
        price: record.price,
        is_include_vat: record.isIncludeVat,
        description: blank(record.description),
        ingredients: record.ingredients.map((item) => item.trim()).filter(Boolean).slice(0, 50),
        track_stock: record.trackStock,
        stock_unit: record.stockUnit.trim(),
        stock_per_unit: record.stockPerUnit,
        sort_order: record.sortOrder,
        active: record.active,
        // Left out by an older screen: the item's variant fields stay as they are.
        ...(record.variantItem === undefined || record.variantName === undefined
          ? {}
          : {
              variant_item: blank(record.variantItem),
              variant_item_ar: blank(record.variantItem) ? blank(record.variantItemAr ?? "") : null,
              variant_name: blank(record.variantName),
            }),
      };
      finish(
        record.id
          ? await db.from("products").update(values).eq("id", record.id).eq("company_id", companyId).select("id").maybeSingle()
          : await db.from("products").insert({ ...values, company_id: companyId }).select("id").maybeSingle(),
      );
      return;
    }
    case "discount": {
      const values = { name, type: record.type, value: record.value, active: record.active };
      finish(
        record.id
          ? await db.from("discount_options").update(values).eq("id", record.id).eq("company_id", companyId).select("id").maybeSingle()
          : await db.from("discount_options").insert({ ...values, company_id: companyId }).select("id").maybeSingle(),
      );
      return;
    }
    case "offer": {
      const rule = record.rule;
      let scopeGroupId: string | null = null;
      let scopeProductId: string | null = null;
      if (rule.kind !== "amount_off_order") {
        if (rule.scope.type === "category") {
          const { data, error } = await db
            .from("product_groups")
            .select("id")
            .eq("company_id", companyId)
            .eq("name", rule.scope.category)
            .maybeSingle();
          if (error) throw new Error("server");
          if (!data) throw new Error("forbidden");
          scopeGroupId = data.id;
        } else if (rule.scope.type === "product") {
          await requireOwned("products", companyId, rule.scope.productId);
          scopeProductId = rule.scope.productId;
        }
      }
      const values = {
        name,
        kind: rule.kind,
        percent: rule.kind === "percent_off" ? rule.percent : null,
        buy_quantity: rule.kind === "buy_x_get_y" ? rule.buy : null,
        free_quantity: rule.kind === "buy_x_get_y" ? rule.free : null,
        percent_off: rule.kind === "buy_x_get_y" ? (rule.percentOff ?? null) : null,
        amount: rule.kind === "amount_off_order" ? rule.amount : null,
        min_order: rule.kind === "amount_off_order" ? rule.minOrder : null,
        scope_type: rule.kind === "amount_off_order" ? null : rule.scope.type,
        scope_group_id: scopeGroupId,
        scope_product_id: scopeProductId,
        active: record.active,
      };
      finish(
        record.id
          ? await db.from("promotions").update(values).eq("id", record.id).eq("company_id", companyId).select("id").maybeSingle()
          : await db.from("promotions").insert({ ...values, company_id: companyId }).select("id").maybeSingle(),
      );
      return;
    }
    case "table": {
      await loadManagedBranch(companyId, branchId);
      const values = { name, sort_order: record.sortOrder, active: record.active };
      finish(
        record.id
          ? await db.from("dining_tables").update(values).eq("id", record.id).eq("company_id", companyId).eq("branch_id", branchId).select("id").maybeSingle()
          : await db.from("dining_tables").insert({ ...values, company_id: companyId, branch_id: branchId }).select("id").maybeSingle(),
      );
      return;
    }
    case "platform": {
      const values = { name, sort_order: record.sortOrder, active: record.active };
      finish(
        record.id
          ? await db.from("payment_platforms").update(values).eq("id", record.id).eq("company_id", companyId).select("id").maybeSingle()
          : await db.from("payment_platforms").insert({ ...values, company_id: companyId }).select("id").maybeSingle(),
      );
      return;
    }
    case "customer": {
      const values = {
        name,
        mobile: blank(record.mobile),
        card_number: normalizeCardNumber(record.cardNumber) || null,
        discount_percent: record.discountPercent,
        membership_level: blank(record.membershipLevel),
        loyalty_points: record.loyaltyPoints,
        prepaid_balance: record.prepaidBalance,
        active: record.active,
      };
      finish(
        record.id
          ? await db.from("customers").update(values).eq("id", record.id).eq("company_id", companyId).select("id").maybeSingle()
          : await db.from("customers").insert({ ...values, company_id: companyId }).select("id").maybeSingle(),
      );
      return;
    }
  }
}

export async function uploadItemPhoto(
  caller: CallerClient,
  userId: string,
  companyId: string,
  itemId: string,
  photo: File,
  target: "item" | "platform" = "item",
): Promise<void> {
  if (target === "item") await requireScreen(caller, userId, companyId, "items");
  else await requireCompanyAdmin(caller, userId, companyId);
  const table = target === "platform" ? "payment_platforms" : "products";
  await requireOwned(table, companyId, itemId);
  if (companyLogoProblem(photo)) throw new Error("invalid_logo");
  const extension = COMPANY_LOGO_EXTENSIONS[photo.type];
  if (!extension) throw new Error("invalid_logo");
  const path = `${companyId}/${target === "platform" ? "platform-" : ""}${itemId}.${extension}`;
  const { error: uploadError } = await supabaseAdmin.storage
    .from("product-images")
    .upload(path, await photo.arrayBuffer(), { contentType: photo.type, upsert: true });
  if (uploadError) throw new Error("server");
  const saved =
    target === "platform"
      ? await posAdmin().from("payment_platforms").update({ logo_url: path }).eq("id", itemId).eq("company_id", companyId)
      : await posAdmin().from("products").update({ image_url: path }).eq("id", itemId).eq("company_id", companyId);
  if (saved.error) throw new Error("server");
}
