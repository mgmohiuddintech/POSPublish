/** Menu, stock, held orders, tables and customers from the pos schema. Reads follow the user's access rules. */
import { allRows } from "./all-rows";
import { primaryPrices } from "./price-list-prices";
import { withBranchPrices } from "@/pos/price-lists";
import {
  checkoutFn,
  syncOfflineSaleFn,
  findCustomerByCardFn,
  holdOrderFn,
  resumeHeldOrderFn,
  saveCatalogRecordFn,
  saveItemFn,
  stockChangeFn,
  uploadItemPhotoFn,
} from "@/lib/beanz-catalog.functions";
import {
  closeShiftFn,
  collectionCodeFn,
  confirmCollectionCodeFn,
  forceCloseShiftFn,
  forceShiftPeopleFn,
  getShiftFn,
  listShiftsFn,
  openShiftsFn,
  openShiftFn,
  startCollectionCodeFn,
} from "@/lib/beanz-shifts.functions";

import {
  catalogItemFromRow,
  customerFromRow,
  discountFromRow,
  groupFromRow,
  heldOrderFromRow,
  isStoredImage,
  platformFromRow,
  productFromRow,
  promotionFromRow,
  sortMenu,
  stockTransactionFromRow,
  tableFromRow,
  type ProductWithGroup,
} from "./catalog-mapping";
import type { PosDatabase, ProductGroupRow, ProductRow } from "./pos-database";
import { addRawMaterialFn, attachPurchaseFileFn, removePurchaseAttachmentFn, listPurchasesFn, listRawMaterialsFn, payPurchaseFn, purchaseCashBoxesFn, recordPurchaseFn } from "@/lib/beanz-purchases.functions";
import { findReturnableSaleFn, listReturnsFn, recordReturnFn } from "@/lib/beanz-returns.functions";
import { getSupabaseBrowser } from "./supabase-browser";
import { ApiError, type ApiErrorKind, type Branch, type PosApi } from "./types";

type Result<T> = { ok: true; data: T } | { ok: false; error: ApiErrorKind };
type SupabaseCatalogApi = Pick<
  PosApi,
  | "getSalesReport"
  | "listProducts"
  | "listDiscountOptions"
  | "listPromotions"
  | "listTables"
  | "findCustomerByCard"
  | "listStockInRules"
  | "stockIn"
  | "stockOut"
  | "listStockTransactions"
  | "holdOrder"
  | "checkout"
  | "syncOfflineSale"
  | "getShift"
  | "openShift"
  | "closeShift"
  | "listShifts"
  | "openShifts"
  | "collectionCode"
  | "shiftPeople"
  | "forceCloseShift"
  | "startCollectionCode"
  | "confirmCollectionCode"
  | "listPaymentPlatforms"
  | "listHeldOrders"
  | "resumeHeldOrder"
  | "listCatalog"
  | "saveCatalogRecord"
  | "saveItem"
  | "uploadItemPhoto"
  | "findSaleForReturn"
  | "returnSale"
  | "listReturns"
  | "listPurchases"
  | "purchaseCashBoxes"
  | "recordPurchase"
  | "listRawMaterials"
  | "payPurchase"
  | "addRawMaterial"
  | "attachPurchaseFile"
  | "removePurchaseAttachment"
>;

async function request<T>(call: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await call;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const kind: ApiErrorKind = /unauthorized|invalid token|authorization|session/i.test(message)
      ? "session_expired"
      : /fetch|network/i.test(message)
        ? "network"
        : "server";
    throw new ApiError(kind, kind);
  }
  if (!result.ok) throw new ApiError(result.error, result.error);
  return result.data;
}

const db = () => getSupabaseBrowser().schema("pos");

/** Throws the query's error, so a failed read is never shown as an empty list. */
function rows<T>(result: { data: T[] | null; error: { message: string } | null }): T[] {
  if (result.error || !result.data) throw new ApiError("server", result.error?.message ?? "No data");
  return result.data;
}

const SIGNED_SECONDS = 60 * 60 * 24 * 7;

/** Signed links for stored photos; other addresses pass through unchanged. */
async function imageUrls(values: (string | null)[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const stored = [...new Set(values.filter(isStoredImage))];
  for (const value of values) if (value && !isStoredImage(value)) urls.set(value, value);
  if (stored.length > 0) {
    const { data, error } = await getSupabaseBrowser()
      .storage.from("product-images")
      .createSignedUrls(stored, SIGNED_SECONDS);
    if (error) throw new ApiError("server", error.message);
    for (const item of data) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

async function canOpen(branch: Branch): Promise<boolean> {
  const { data, error } = await db().from("branches").select("id").eq("id", branch.id).maybeSingle();
  if (error) throw new ApiError("server", error.message);
  return data !== null;
}

async function requireOpen(branch: Branch) {
  if (!(await canOpen(branch))) throw new ApiError("forbidden", "You don't have access to that branch.");
}

async function groupNames(companyId: string) {
  const groups = rows(await db().from("product_groups").select("*").eq("company_id", companyId));
  return { groups, nameOf: (id: string) => groups.find((group) => group.id === id)?.name };
}

export function createSupabaseCatalogApi(): SupabaseCatalogApi {
  return {
    async getSalesReport(_session, company, branch, filter) {
      const { data: auth, error: authError } = await getSupabaseBrowser().auth.getUser();
      if (authError || !auth.user) throw new ApiError("session_expired", "Sign in again.");
      const membership = await db().from("user_companies").select("role").eq("user_id", auth.user.id)
        .eq("company_id", company.id).eq("active", true).maybeSingle();
      if (membership.error) throw new ApiError("server", membership.error.message);
      if (!membership.data) throw new ApiError("forbidden", "Company access denied.");
      const admin = membership.data.role === "admin";
      const branchRows = rows(await db().from("branches").select("*").eq("company_id", company.id).order("name"));
      const visible = branchRows.filter((b) => admin || b.id === branch.id);
      if (!visible.some((b) => b.id === branch.id)) throw new ApiError("forbidden", "Branch access denied.");
      if (filter.branchId && !visible.some((b) => b.id === filter.branchId)) throw new ApiError("forbidden", "Branch access denied.");
      const ids = visible.filter((b) => !filter.branchId || b.id === filter.branchId).map((b) => b.id);
      if (!Number.isFinite(Date.parse(filter.from)) || !Number.isFinite(Date.parse(filter.to)) || filter.from >= filter.to)
        throw new ApiError("server", "Invalid date range.");
      const sales = [];
      for (let offset = 0; ; offset += 500) {
        const page = rows(await db().from("retails").select("*").eq("company_id", company.id)
          .in("branch_id", ids).neq("status", "voided").gte("sold_at", filter.from).lt("sold_at", filter.to)
          .order("sold_at", { ascending: false }).order("id").range(offset, offset + 499));
        sales.push(...page);
        if (page.length < 500) break;
      }
      const items: PosDatabase["pos"]["Tables"]["retail_items"]["Row"][] = [];
      const payments: PosDatabase["pos"]["Tables"]["retail_payments"]["Row"][] = [];
      for (let start = 0; start < sales.length; start += 100) {
        const saleIds = sales.slice(start, start + 100).map((sale) => sale.id);
        for (let offset = 0; ; offset += 500) {
          const page = rows(await db().from("retail_items").select("*").eq("company_id", company.id)
            .in("retail_id", saleIds).order("id").range(offset, offset + 499));
          items.push(...page);
          if (page.length < 500) break;
        }
        for (let offset = 0; ; offset += 500) {
          const page = rows(await db().from("retail_payments").select("*").eq("company_id", company.id)
            .in("retail_id", saleIds).order("id").range(offset, offset + 499));
          payments.push(...page);
          if (page.length < 500) break;
        }
      }
      const stock = [];
      for (let offset = 0; ; offset += 500) {
        const page = rows(await db().from("stock_transactions").select("*").eq("company_id", company.id)
          .in("branch_id", ids).gte("created_at", filter.from).lt("created_at", filter.to)
          .order("created_at", { ascending: false }).order("id").range(offset, offset + 499));
        stock.push(...page.map((row) => ({ ...stockTransactionFromRow(row), branchId: row.branch_id })));
        if (page.length < 500) break;
      }
      return {
        stock,
        branches: visible.map((b) => ({ id: b.id, companyId: b.company_id, name: b.name })),
        sales: sales.map((sale) => ({
          id: sale.id, branchId: sale.branch_id, invoiceNumber: sale.invoice_number, soldAt: sale.sold_at,
          cashierName: sale.cashier_name, currency: sale.currency === "USD" ? "USD" : sale.currency === "INR" ? "INR" : "SAR",
          subtotal: Number(sale.subtotal), discount: Number(sale.discount_total), tax: Number(sale.vat_total),
          total: Number(sale.total), returned: Number(sale.returned_total),
          // Whoever may see an invoice sees its customer: admins across the company, others in their own branch.
          customerName: sale.customer_name ?? "", customerMobile: sale.customer_mobile ?? "", orderType: sale.order_type,
          tableName: sale.table_name ?? "", note: sale.note ?? "", taxPercent: Number(sale.vat_percent),
          items: items.filter((item) => item.retail_id === sale.id).map((item) => ({ productId: item.product_id ?? item.product_name, name: item.product_name, quantity: Number(item.quantity), total: Number(item.line_total),
            unitPrice: Number(item.unit_price), discount: Number(item.discount_amount), tax: Number(item.vat_amount),
            code: item.product_code ?? "", group: item.group_name ?? "", note: item.note ?? "" })),
          payments: payments.filter((p) => p.retail_id === sale.id).map((p) => ({ name: p.platform || p.method, amount: Number(p.amount), reference: p.reference ?? "", tendered: Number(p.tendered), change: Number(p.change_given) })),
        })),
      };
    },

    async listProducts(_session, company, branch) {
      if (!(await canOpen(branch))) return [];
      const [prices, productRows, groups, stockRows] = await Promise.all([
        // The branch's Primary Price List; a failed read is an error, never a silent Default price.
        primaryPrices(db(), branch.id).catch(() => {
          throw new ApiError("server", "The branch's prices could not be read.");
        }),
        allRows((from, to) => db().from("products").select("*").eq("company_id", company.id).eq("active", true).order("id").range(from, to)),
        db().from("product_groups").select("*").eq("company_id", company.id).eq("active", true),
        allRows((from, to) => db().from("product_stock").select("product_id, quantity").eq("branch_id", branch.id).order("product_id").range(from, to)),
      ]);
      const groupById = new Map(rows<ProductGroupRow>(groups).map((group) => [group.id, group]));
      const stock = new Map(rows(stockRows).map((row) => [row.product_id, row.quantity]));
      const menu = sortMenu(
        rows<ProductRow>(productRows).flatMap((row): ProductWithGroup[] => {
          const group = groupById.get(row.group_id);
          return group ? [{ ...row, group }] : [];
        }),
      );
      const urls = await imageUrls(menu.map((row) => row.image_url));
      return withBranchPrices(
        menu.map((row) => productFromRow(row, stock.get(row.id), row.image_url ? urls.get(row.image_url) : undefined)),
        prices,
      );
    },

    async listDiscountOptions(_session, company) {
      const list = rows(
        await db()
          .from("discount_options")
          .select("*")
          .eq("company_id", company.id)
          .eq("active", true)
          .order("sort_order")
          .order("name"),
      );
      return list.map(discountFromRow).map(({ active: _active, ...option }) => option);
    },

    async listPromotions(_session, company) {
      const [{ nameOf }, list] = await Promise.all([
        groupNames(company.id),
        db().from("promotions").select("*").eq("company_id", company.id).eq("active", true).order("name"),
      ]);
      return rows(list).flatMap((row) => promotionFromRow(row, nameOf) ?? []);
    },

    async listTables(_session, _company, branch) {
      await requireOpen(branch);
      const list = rows(
        await db()
          .from("dining_tables")
          .select("*")
          .eq("branch_id", branch.id)
          .eq("active", true)
          .order("sort_order")
          .order("name"),
      );
      return list.map((row) => ({ id: row.id, name: row.name }));
    },

    async findCustomerByCard(_session, company, cardNumber) {
      return request(findCustomerByCardFn({ data: { companyId: company.id, cardNumber } }));
    },

    async listStockInRules(_session, company, branch) {
      await requireOpen(branch);
      const list = rows(
        await db()
          .from("products")
          .select("id, stock_unit, stock_per_unit")
          .eq("company_id", company.id)
          .eq("active", true),
      );
      return list.map((row) => ({
        productId: row.id,
        unit: row.stock_unit,
        stockPerUnit: Number(row.stock_per_unit),
      }));
    },

    async stockIn(_session, company, branch, input) {
      return request(
        stockChangeFn({
          data: {
            companyId: company.id,
            branchId: branch.id,
            type: "stock_in",
            productId: input.productId,
            quantity: input.quantity,
            reason: "",
            note: "",
          },
        }),
      );
    },

    async stockOut(_session, company, branch, input) {
      return request(
        stockChangeFn({
          data: {
            companyId: company.id,
            branchId: branch.id,
            type: "stock_out",
            productId: input.productId,
            quantity: input.quantity,
            reason: input.reason,
            note: input.note,
          },
        }),
      );
    },

    async listStockTransactions(_session, _company, branch) {
      await requireOpen(branch);
      const list = rows(
        await db()
          .from("stock_transactions")
          .select("*")
          .eq("branch_id", branch.id)
          .order("created_at", { ascending: false })
          .limit(200),
      );
      return list.map(stockTransactionFromRow);
    },

    async holdOrder(_session, company, branch, draft) {
      return request(
        holdOrderFn({ data: { companyId: company.id, branchId: branch.id, draft: { ...draft } } }),
      );
    },

    async checkout(_session, company, branch, input) {
      return request(
        checkoutFn({
          data: {
            companyId: company.id,
            branchId: branch.id,
            requestId: input.requestId,
            expectedTotal: input.expectedTotal,
            payment: { ...input.payment },
            draft: { ...input.draft },
          },
        }),
      );
    },

    async syncOfflineSale(_session, companyId, branchId, sale) {
      return request(syncOfflineSaleFn({ data: { companyId, branchId, sale } }));
    },

    async getShift(_session, company, branch) {
      return request(getShiftFn({ data: { companyId: company.id, branchId: branch.id } }));
    },

    async openShift(_session, company, branch, openingCash) {
      return request(openShiftFn({ data: { companyId: company.id, branchId: branch.id, openingCash } }));
    },

    async closeShift(_session, company, branch, input) {
      return request(closeShiftFn({ data: { companyId: company.id, branchId: branch.id, ...input } }));
    },

    async shiftPeople(_session, company, shift) {
      return request(forceShiftPeopleFn({ data: { companyId: company.id, branchId: shift.branchId, shiftId: shift.id } }));
    },

    async forceCloseShift(_session, company, shift, input) {
      return request(
        forceCloseShiftFn({ data: { companyId: company.id, branchId: shift.branchId, shiftId: shift.id, ...input } }),
      );
    },

    async collectionCode(_session, company) {
      return request(collectionCodeFn({ data: { companyId: company.id } }));
    },

    async startCollectionCode(_session, company, userId) {
      return request(startCollectionCodeFn({ data: { companyId: company.id, userId } }));
    },

    async confirmCollectionCode(_session, company, userId, code) {
      await request(confirmCollectionCodeFn({ data: { companyId: company.id, userId, code } }));
    },

    async listShifts(_session, company, branch, filter) {
      return request(
        listShiftsFn({
          data: { companyId: company.id, branchId: branch.id, from: filter.from, to: filter.to, ...(filter.branchId ? { onlyBranchId: filter.branchId } : {}) },
        }),
      );
    },

    async openShifts(_session, company) {
      return request(openShiftsFn({ data: { companyId: company.id } }));
    },

    async listPaymentPlatforms(_session, company) {
      const list = rows(
        await db()
          .from("payment_platforms")
          .select("*")
          .eq("company_id", company.id)
          .eq("active", true)
          .order("sort_order")
          .order("name"),
      );
      const urls = await imageUrls(list.map((row) => row.logo_url));
      return list.map((row) => {
        const { sortOrder: _order, active: _active, ...platform } = platformFromRow(
          row,
          row.logo_url ? urls.get(row.logo_url) : undefined,
        );
        return platform;
      });
    },

    async listHeldOrders(_session, _company, branch) {
      await requireOpen(branch);
      const list = rows(
        await db()
          .from("held_orders")
          .select("*")
          .eq("branch_id", branch.id)
          .order("held_at", { ascending: false }),
      );
      return list.map(heldOrderFromRow);
    },

    async resumeHeldOrder(_session, company, branch, orderId) {
      return request(
        resumeHeldOrderFn({ data: { companyId: company.id, branchId: branch.id, orderId } }),
      );
    },

    async listCatalog(_session, company, branch) {
      const [{ groups, nameOf }, items, discounts, offers, tables, customers, platforms, stockRows] = await Promise.all([
        groupNames(company.id),
        allRows((from, to) => db().from("products").select("*").eq("company_id", company.id).order("sort_order").order("name").order("id").range(from, to)),
        db().from("discount_options").select("*").eq("company_id", company.id).order("sort_order").order("name"),
        db().from("promotions").select("*").eq("company_id", company.id).order("name"),
        db().from("dining_tables").select("*").eq("branch_id", branch.id).order("sort_order").order("name"),
        db().from("customers").select("*").eq("company_id", company.id).order("name"),
        db().from("payment_platforms").select("*").eq("company_id", company.id).order("sort_order").order("name"),
        // The open branch's counts, shown beside each variant.
        allRows((from, to) => db().from("product_stock").select("product_id, quantity").eq("branch_id", branch.id).order("product_id").range(from, to)),
      ]);
      const itemRows = rows(items);
      const stock = new Map(rows(stockRows).map((row) => [row.product_id, Number(row.quantity)]));
      const platformRows = rows(platforms);
      const urls = await imageUrls([
        ...itemRows.map((row) => row.image_url),
        ...platformRows.map((row) => row.logo_url),
      ]);
      return {
        groups: [...groups]
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
          .map(groupFromRow),
        items: itemRows.map((row) =>
          catalogItemFromRow(row, row.image_url ? urls.get(row.image_url) : undefined, stock.get(row.id)),
        ),
        discounts: rows(discounts).map(discountFromRow),
        offers: rows(offers).flatMap((row) => promotionFromRow(row, nameOf) ?? []),
        tables: rows(tables).map(tableFromRow),
        customers: rows(customers).map(customerFromRow),
        platforms: platformRows.map((row) => platformFromRow(row, row.logo_url ? urls.get(row.logo_url) : undefined)),
      };
    },

    async saveCatalogRecord(_session, company, branch, record) {
      await request(
        saveCatalogRecordFn({ data: { companyId: company.id, branchId: branch.id, record } }),
      );
    },

    async saveItem(_session, company, branch, input) {
      await request(saveItemFn({ data: { companyId: company.id, branchId: branch.id, input } }));
    },

    async findSaleForReturn(_session, company, branch, invoiceNumber) {
      return request(findReturnableSaleFn({ data: { companyId: company.id, branchId: branch.id, invoiceNumber } }));
    },

    async returnSale(_session, company, branch, input) {
      return request(recordReturnFn({ data: { companyId: company.id, branchId: branch.id, input } }));
    },

    async listReturns(_session, company, branch, filter) {
      return request(
        listReturnsFn({ data: { companyId: company.id, branchId: branch.id, from: filter.from, to: filter.to, ...(filter.branchId ? { filterBranchId: filter.branchId } : {}) } }),
      );
    },

    async listPurchases(_session, company, branch, filter) {
      return request(listPurchasesFn({ data: { companyId: company.id, branchId: branch.id, from: filter.from, to: filter.to } }));
    },

    async purchaseCashBoxes(_session, company, branch) {
      return request(purchaseCashBoxesFn({ data: { companyId: company.id, branchId: branch.id } }));
    },

    async payPurchase(_session, company, purchaseId, input) {
      return request(payPurchaseFn({ data: { companyId: company.id, purchaseId, ...input } }));
    },

    async attachPurchaseFile(_session, company, purchaseId, file) {
      const body = new FormData();
      body.set("companyId", company.id);
      body.set("purchaseId", purchaseId);
      body.set("file", file);
      return request(attachPurchaseFileFn({ data: body }));
    },

    async removePurchaseAttachment(_session, company, purchaseId, attachmentId) {
      return request(removePurchaseAttachmentFn({ data: { companyId: company.id, purchaseId, attachmentId } }));
    },

    async listRawMaterials(_session, company, branch) {
      return request(listRawMaterialsFn({ data: { companyId: company.id, branchId: branch.id } }));
    },

    async addRawMaterial(_session, company, branch, input) {
      return request(addRawMaterialFn({ data: { companyId: company.id, branchId: branch.id, name: input.name, unit: input.unit } }));
    },

    async recordPurchase(_session, company, branch, input) {
      return request(recordPurchaseFn({ data: { companyId: company.id, branchId: branch.id, input } }));
    },

    async uploadItemPhoto(_session, company, itemId, photo, target = "item") {
      const body = new FormData();
      body.set("companyId", company.id);
      body.set("itemId", itemId);
      body.set("photo", photo);
      body.set("target", target);
      await request(uploadItemPhotoFn({ data: body }));
    },
  };
}
