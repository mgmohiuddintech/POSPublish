/** What the phone app's routes read and write. Reads run as the caller, so the access rules decide what comes back. */
import { allRows } from "./all-rows";
import { primaryPrices } from "./price-list-prices";
import { branchPrice } from "@/pos/price-lists";
import { cleanPacks } from "@/pos/lookup";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { apiError } from "@/lib/api-route";
import { DEFAULT_PRINTING } from "@/pos/printing";
import { normalizeSettings } from "@/pos/settings";

import { isStoredImage, promotionFromRow, sortMenu, stockTransactionFromRow, type ProductWithGroup } from "./catalog-mapping";
import type { PosDatabase, ProductGroupRow, ProductRow } from "./pos-database";
import type { HeldOrder, PrintProfile, Sale, SystemSettings } from "./types";

type Caller = SupabaseClient<Database>;
const pos = (caller: Caller) => (caller as unknown as SupabaseClient<PosDatabase>).schema("pos");

const SIGNED_SECONDS = 60 * 60 * 24 * 7;
const ANSWERS: Record<string, [number, string]> = {
  forbidden: [403, "forbidden"],
  not_found: [404, "not_found"],
  price_changed: [409, "price_changed"],
  insufficient_stock: [409, "insufficient_stock"],
  insufficient_balance: [409, "insufficient_balance"],
  invalid_payment: [422, "invalid_payment"],
  invalid_sale: [422, "invalid_sale"],
  duplicate: [409, "duplicate"],
  device_not_verified: [403, "device_not_verified"],
  invalid_license: [422, "invalid_license"],
  device_limit: [409, "device_limit"],
  shift_not_open: [409, "shift_not_open"],
  held_orders_open: [409, "held_orders_open"],
  shift_not_allowed: [403, "shift_not_allowed"],
  device_shift_open: [409, "device_shift_open"],
  invalid_code: [422, "invalid_code"],
  authenticator_not_set: [409, "authenticator_not_set"],
  handover_waiting: [409, "handover_waiting"],
  handover_changed: [409, "handover_changed"],
  handover_amount: [409, "handover_amount"],
  handover_unconfirmed: [409, "handover_unconfirmed"],
  sale_not_found: [404, "sale_not_found"],
  return_too_much: [409, "return_too_much"],
  return_changed: [409, "return_changed"],
  purchase_invalid: [422, "purchase_invalid"],
  purchase_changed: [409, "purchase_changed"],
  cash_box: [409, "cash_box"],
  attachment_invalid: [422, "attachment_invalid"],
};

/** Turns the website's server refusals into answers the phone can explain; anything else stays a server error. */
export async function answered<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const answer = error instanceof Error ? ANSWERS[error.message] : undefined;
    if (answer) throw apiError(answer[0], answer[1]);
    throw error;
  }
}

function rows<T>(result: { data: T[] | null; error: { message: string } | null }): T[] {
  if (result.error || !result.data) throw new Error(result.error?.message ?? "No data");
  return result.data;
}

/** Signed links for stored pictures; web addresses and website paths pass through unchanged. */
async function pictureUrls(caller: Caller, bucket: string, values: (string | null)[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  for (const value of values) if (value && !isStoredImage(value)) urls.set(value, value);
  const stored = [...new Set(values.filter(isStoredImage))];
  if (stored.length > 0) {
    const { data, error } = await caller.storage.from(bucket).createSignedUrls(stored, SIGNED_SECONDS);
    if (error) throw new Error(error.message);
    for (const item of data) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

export async function phoneSession(caller: Caller, userId: string) {
  const db = pos(caller);
  const { isSystemAdmin } = await import("./supabase-system.server");
  const [profile, memberships, systemAdmin] = await Promise.all([
    db.from("profiles").select("username, full_name, active").eq("id", userId).maybeSingle(),
    db
      .from("user_companies")
      .select("role, active, companies!inner(id, name, logo_url, active, vat_registration_number, vat_registration_name, business_type)")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    isSystemAdmin(caller, userId),
  ]);
  if (profile.error || memberships.error) throw new Error("Profile could not be loaded");
  if (!profile.data) throw apiError(403, "disabled");
  const mine = memberships.data;
  if (!profile.data.active || (mine.length > 0 && !mine.some((row) => row.active))) throw apiError(403, "disabled");
  const open = mine.flatMap((row) => {
    const company = Array.isArray(row.companies) ? row.companies[0] : row.companies;
    return row.active && company?.active ? [
          {
            id: company.id,
            name: company.name,
            role: row.role,
            logo: company.logo_url,
            vatRegistrationNumber: company.vat_registration_number?.trim() ?? "",
            vatRegistrationName: company.vat_registration_name?.trim() ?? "",
            businessType: company.business_type?.trim() ?? "",
          },
        ] : [];
  });
  const logos = await pictureUrls(caller, "company-logos", open.map((company) => company.logo));
  return {
    user: { id: userId, username: profile.data.username, displayName: profile.data.full_name?.trim() || profile.data.username, systemAdmin },
    companies: open.map((company) => ({ ...company, logo: company.logo ? (logos.get(company.logo) ?? null) : null })),
  };
}

export async function phoneBranches(caller: Caller, userId: string, companyId: string) {
  const db = pos(caller);
  const membership = await db.from("user_companies").select("id").eq("user_id", userId).eq("company_id", companyId).eq("active", true).maybeSingle();
  if (membership.error) throw new Error(membership.error.message);
  if (!membership.data) return [];
  const list = rows(await db.from("branches").select("id, company_id, name").eq("company_id", companyId).eq("active", true).order("name"));
  return list.map((branch) => ({ id: branch.id, companyId: branch.company_id, name: branch.name }));
}

async function requireBranch(caller: Caller, companyId: string, branchId: string) {
  const { data, error } = await pos(caller).from("branches").select("id").eq("id", branchId).eq("company_id", companyId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw apiError(403, "forbidden");
}

export function phoneSettings(settings: SystemSettings) {
  return {
    sellNegativeStock: settings.sellNegativeStock,
    menuView: settings.menuView,
    currency: settings.currency,
    taxPercent: settings.taxPercent,
    taxIncludedInPrices: settings.taxIncludedInPrices,
    enabledPaymentMethods: [...settings.enabledPaymentMethods],
    cashNoteButtons: settings.cashNoteButtons === true,
    printing: {
      pos: phoneTemplate(settings.printing?.pos ?? DEFAULT_PRINTING.pos),
      kitchen: phoneTemplate(settings.printing?.kitchen ?? DEFAULT_PRINTING.kitchen),
      delivery: phoneTemplate(settings.printing?.delivery ?? DEFAULT_PRINTING.delivery),
    },
    cardsPerRow: settings.cardsPerRow,
    displayLayout: settings.displayLayout,
    checkoutPrintMode: settings.checkoutPrintMode === "direct" ? ("direct" as const) : ("slip" as const),
    adsUrl: settings.adsUrl ?? "",
    adsSize: settings.adsSize ?? ("full" as const),
    adsRun: settings.adsRun ?? ("idle" as const),
    adsSide: settings.adsSide ?? ("left" as const),
    adsOff: settings.adsOff === true,
    adsWaitSeconds: settings.adsWaitSeconds ?? 0,
    thankYou: settings.thankYou === true,
  };
}

/** The part of a print template the phone prints with; the printer and paper are the device's own choice. */
function phoneTemplate(profile: PrintProfile) {
  return {
    heading: profile.heading,
    footer: profile.footer,
    showLogo: profile.showLogo,
    printQrCode: profile.printQrCode === true,
    printPreview: profile.printPreview === true,
    printArabic: profile.printArabic === true,
    enabled: profile.enabled !== false,
    qrCodePlace: profile.qrCodePlace === "top" ? ("top" as const) : ("bottom" as const),
  };
}

export async function branchSettings(caller: Caller, branchId: string): Promise<SystemSettings> {
  const { data, error } = await pos(caller).from("branch_settings").select("settings").eq("branch_id", branchId).maybeSingle();
  if (error) throw new Error(error.message);
  return normalizeSettings(data?.settings);
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const amount = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** A held order as the phone reads it. A saved order of an unexpected shape still lists, with what can be read. */
export function phoneHeldOrder(order: HeldOrder) {
  const customer = (order.customer ?? {}) as Partial<HeldOrder["customer"]>;
  const discount = order.discount;
  return {
    id: order.id,
    reference: order.reference,
    total: order.total,
    heldAt: new Date(order.heldAt).toISOString(),
    customer: {
      mobile: text(customer.mobile),
      name: text(customer.name),
      ...(typeof customer.table === "string" && customer.table ? { table: customer.table } : {}),
      ...(customer.takeaway === true ? { takeaway: true } : {}),
      ...(typeof customer.discountPercent === "number" ? { discountPercent: customer.discountPercent } : {}),
      ...(customer.card && typeof customer.card === "object" ? { card: customer.card } : {}),
    },
    lines: (Array.isArray(order.lines) ? order.lines : []).map((line) => ({
      id: text(line.id),
      name: text(line.name),
      quantity: amount(line.quantity),
      unitPrice: amount(line.unitPrice),
      ...(typeof line.taxIncluded === "boolean" ? { taxIncluded: line.taxIncluded } : {}),
      ...(cleanPacks(line.packs, amount(line.quantity)).length > 0 ? { packs: cleanPacks(line.packs, amount(line.quantity)) } : {}),
    })),
    ...(discount && (discount.type === "percent" || discount.type === "amount")
      ? { discount: { id: text(discount.id), name: text(discount.name), type: discount.type, value: amount(discount.value) } }
      : {}),
    ...(order.customerDiscountApplied === true ? { customerDiscountApplied: true } : {}),
  };
}

export async function phoneTill(caller: Caller, companyId: string, branchId: string) {
  await requireBranch(caller, companyId, branchId);
  const db = pos(caller);
  const [prices, settings, productRows, groupRows, stockRows, promotionRows, discountRows, tableRows, heldRows] = await Promise.all([
    primaryPrices(db, branchId),
    branchSettings(caller, branchId),
    allRows((from, to) => db.from("products").select("*").eq("company_id", companyId).eq("active", true).order("id").range(from, to)),
    db.from("product_groups").select("*").eq("company_id", companyId),
    allRows((from, to) => db.from("product_stock").select("product_id, quantity").eq("branch_id", branchId).order("product_id").range(from, to)),
    db.from("promotions").select("*").eq("company_id", companyId).eq("active", true).order("name"),
    db.from("discount_options").select("*").eq("company_id", companyId).eq("active", true).order("sort_order").order("name"),
    db.from("dining_tables").select("*").eq("branch_id", branchId).eq("active", true).order("sort_order").order("name"),
    db.from("held_orders").select("*").eq("branch_id", branchId).order("held_at", { ascending: false }),
  ]);
  const groups = rows<ProductGroupRow>(groupRows);
  const groupById = new Map(groups.filter((group) => group.active).map((group) => [group.id, group]));
  const groupName = (id: string) => groups.find((group) => group.id === id)?.name;
  const stock = new Map(rows(stockRows).map((row) => [row.product_id, row.quantity]));
  const menu = sortMenu(
    rows<ProductRow>(productRows).flatMap((row): ProductWithGroup[] => {
      const group = groupById.get(row.group_id);
      return group ? [{ ...row, group }] : [];
    }),
  );
  const photos = await pictureUrls(caller, "product-images", menu.map((row) => row.image_url));
  return {
    settings: phoneSettings(settings),
    products: menu.map((row) => ({
      id: row.id,
      name: row.name,
      nameAr: row.name_ar?.trim() ?? "",
      categoryAr: row.group.name_ar?.trim() ?? "",
      category: row.group.name,
      price: branchPrice(Number(row.price), prices.get(row.id)),
      isIncludeVat: row.is_include_vat,
      photo: row.image_url ? (photos.get(row.image_url) ?? null) : null,
      description: row.description ?? "",
      ingredients: [...row.ingredients],
      stock: row.track_stock ? Number(stock.get(row.id) ?? 0) : null,
      stockUnit: row.stock_unit,
      stockPerUnit: Number(row.stock_per_unit),
      code: row.code?.trim() ?? "",
      barcode: row.barcode?.trim() ?? "",
      internationalCode: row.international_code?.trim() ?? "",
      qrCode: row.qr_code?.trim() ?? "",
      variantItem: row.variant_name?.trim() ? (row.variant_item?.trim() ?? "") : "",
      variantItemAr: row.variant_item_ar?.trim() ?? "",
      variantName: row.variant_item?.trim() ? (row.variant_name?.trim() ?? "") : "",
    })),
    promotions: rows(promotionRows).flatMap((row) => {
      const rule = promotionFromRow(row, groupName)?.rule;
      if (!rule) return [];
      const scope = rule.kind === "amount_off_order" ? null : rule.scope;
      return [
        {
          id: row.id,
          name: row.name,
          kind: rule.kind,
          percent: rule.kind === "percent_off" ? rule.percent : null,
          buy: rule.kind === "buy_x_get_y" ? rule.buy : null,
          free: rule.kind === "buy_x_get_y" ? rule.free : null,
          percentOff: rule.kind === "buy_x_get_y" ? (rule.percentOff ?? null) : null,
          amount: rule.kind === "amount_off_order" ? rule.amount : null,
          minOrder: rule.kind === "amount_off_order" ? rule.minOrder : null,
          scope: scope?.type ?? null,
          scopeCategory: scope?.type === "category" ? scope.category : null,
          scopeProductId: scope?.type === "product" ? scope.productId : null,
        },
      ];
    }),
    discounts: rows(discountRows).map((row) => ({ id: row.id, name: row.name, type: row.type, value: Number(row.value) })),
    tables: rows(tableRows).map((row) => ({ id: row.id, name: row.name })),
    heldOrders: rows(heldRows).map((row) =>
      phoneHeldOrder({ ...(row.draft as HeldOrder), id: row.id, reference: row.reference, total: Number(row.total), heldAt: row.held_at }),
    ),
  };
}

const iso = (value: string) => new Date(value).toISOString();

export function phoneSale(sale: Sale) {
  return {
    id: sale.id,
    invoiceNumber: sale.invoiceNumber,
    soldAt: iso(sale.soldAt),
    cashierName: sale.cashierName,
    currency: sale.currency,
    customerName: sale.customer.name,
    customerMobile: sale.customer.mobile,
    service: sale.customer.takeaway ? "Takeaway" : (sale.customer.table ?? ""),
    lines: sale.lines.map((line) => ({ id: line.id, name: line.name, quantity: line.quantity, unitPrice: line.unitPrice, discount: line.discount, total: line.total })),
    itemCount: sale.itemCount,
    subtotal: sale.subtotal,
    discounts: sale.discounts.map((item) => ({ name: item.name, amount: item.amount, ...(item.offer ? { offer: true } : {}) })),
    tax: sale.tax,
    taxPercent: sale.taxPercent,
    total: sale.total,
    payments: sale.payment
      ? [
          {
            method: sale.payment.method,
            platform: sale.payment.platform ?? "",
            amount: sale.payment.amount,
            tendered: sale.payment.tendered,
            change: sale.payment.change,
            reference: sale.payment.reference ?? "",
          },
        ]
      : [],
  };
}

/** Sales and stock history for the report: every branch of the company for its admin, the open branch otherwise. */
export async function phoneReport(
  caller: Caller,
  userId: string,
  companyId: string,
  branchId: string,
  filter: { from: string; to: string; onlyBranchId?: string | undefined; fromDay?: string | undefined; toDay?: string | undefined },
) {
  const db = pos(caller);
  const membership = await db.from("user_companies").select("role").eq("user_id", userId).eq("company_id", companyId).eq("active", true).maybeSingle();
  if (membership.error) throw new Error(membership.error.message);
  if (!membership.data) throw apiError(403, "forbidden");
  const admin = membership.data.role === "admin";
  const branchRows = rows(await db.from("branches").select("id, name").eq("company_id", companyId).order("name"));
  const visible = branchRows.filter((branch) => admin || branch.id === branchId);
  if (!visible.some((branch) => branch.id === branchId)) throw apiError(403, "forbidden");
  if (filter.onlyBranchId && !visible.some((branch) => branch.id === filter.onlyBranchId)) throw apiError(403, "forbidden");
  if (filter.from >= filter.to && Date.parse(filter.from) >= Date.parse(filter.to)) throw apiError(400, "Invalid date range");
  const ids = visible.filter((branch) => !filter.onlyBranchId || branch.id === filter.onlyBranchId).map((branch) => branch.id);

  const sales = [];
  for (let offset = 0; ; offset += 500) {
    const page = rows(
      await db.from("retails").select("*").eq("company_id", companyId).in("branch_id", ids).neq("status", "voided")
        .gte("sold_at", filter.from).lt("sold_at", filter.to)
        .order("sold_at", { ascending: false }).order("id").range(offset, offset + 499),
    );
    sales.push(...page);
    if (page.length < 500) break;
  }
  const items: PosDatabase["pos"]["Tables"]["retail_items"]["Row"][] = [];
  const payments: PosDatabase["pos"]["Tables"]["retail_payments"]["Row"][] = [];
  for (let start = 0; start < sales.length; start += 100) {
    const saleIds = sales.slice(start, start + 100).map((sale) => sale.id);
    for (let offset = 0; ; offset += 500) {
      const page = rows(await db.from("retail_items").select("*").eq("company_id", companyId).in("retail_id", saleIds).order("id").range(offset, offset + 499));
      items.push(...page);
      if (page.length < 500) break;
    }
    for (let offset = 0; ; offset += 500) {
      const page = rows(await db.from("retail_payments").select("*").eq("company_id", companyId).in("retail_id", saleIds).order("id").range(offset, offset + 499));
      payments.push(...page);
      if (page.length < 500) break;
    }
  }
  const stock = [];
  for (let offset = 0; ; offset += 500) {
    const page = rows(
      await db.from("stock_transactions").select("*").eq("company_id", companyId).in("branch_id", ids)
        .gte("created_at", filter.from).lt("created_at", filter.to)
        .order("created_at", { ascending: false }).order("id").range(offset, offset + 499),
    );
    stock.push(...page);
    if (page.length < 500) break;
  }
  const { returnsInBranches } = await import("./supabase-returns.server");
  const { purchasesInBranches } = await import("./supabase-purchases.server");
  const [returns, purchases] = await Promise.all([
    returnsInBranches(companyId, ids, filter.from, filter.to),
    filter.fromDay && filter.toDay && filter.fromDay <= filter.toDay ? purchasesInBranches(caller, userId, companyId, ids, filter.fromDay, filter.toDay) : null,
  ]);
  return {
    branches: visible,
    returns: returns.map((row) => ({
      id: row.id,
      branchId: row.branchId,
      returnNumber: row.returnNumber,
      returnedAt: row.returnedAt,
      invoiceNumber: row.invoiceNumber,
      cashierName: row.cashierName,
      reason: row.reason,
      total: row.total,
      refunds: row.refunds,
    })),
    purchases,
    sales: sales.map((sale) => {
      const lines = items.filter((item) => item.retail_id === sale.id);
      return {
        id: sale.id,
        branchId: sale.branch_id,
        invoiceNumber: sale.invoice_number,
        soldAt: iso(sale.sold_at),
        cashierName: sale.cashier_name,
        currency: sale.currency,
        // Whoever may see an invoice sees its customer, as on the website.
        customerName: sale.customer_name ?? "",
        customerMobile: sale.customer_mobile ?? "",
        service: sale.order_type === "takeaway" ? "Takeaway" : (sale.table_name ?? ""),
        lines: lines.map((item) => ({
          id: item.id,
          name: item.product_name,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unit_price),
          discount: Number(item.discount_amount),
          total: Number(item.line_total),
        })),
        itemCount: lines.reduce((sum, item) => sum + Number(item.quantity), 0),
        subtotal: Number(sale.subtotal),
        // The saved invoice keeps one discount total; the names are on the receipt printed at the sale.
        discounts: Number(sale.discount_total) > 0 ? [{ name: "Discounts", amount: Number(sale.discount_total) }] : [],
        tax: Number(sale.vat_total),
        taxPercent: Number(sale.vat_percent),
        total: Number(sale.total),
        payments: payments
          .filter((payment) => payment.retail_id === sale.id)
          .map((payment) => ({
            method: payment.method,
            platform: payment.platform ?? "",
            amount: Number(payment.amount),
            tendered: Number(payment.tendered),
            change: Number(payment.change_given),
            reference: payment.reference ?? "",
          })),
      };
    }),
    stock: stock.map((row) => {
      const move = stockTransactionFromRow(row);
      return {
        id: row.id,
        branchId: row.branch_id,
        type: row.type,
        productName: row.product_name,
        quantity: Number(row.quantity),
        unit: row.unit,
        stockChange: move.stockChange,
        reason: [move.reason, move.note].filter(Boolean).join(", "),
        at: iso(row.created_at),
        by: row.created_by_name,
      };
    }),
  };
}
