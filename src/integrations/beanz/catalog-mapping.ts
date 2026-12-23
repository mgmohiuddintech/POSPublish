/** Database rows of the pos schema turned into the app's types. No network calls here. */
import type {
  CustomerRow,
  DiningTableRow,
  DiscountOptionRow,
  HeldOrderRow,
  PaymentPlatformRow,
  ProductGroupRow,
  ProductRow,
  PromotionRow,
  StockTransactionRow,
} from "./pos-database";
import type {
  CatalogCustomer,
  CatalogDiscount,
  CatalogGroup,
  CatalogItem,
  CatalogPlatform,
  CatalogTable,
  HeldOrder,
  OrderCustomer,
  OrderDraft,
  Product,
  Promotion,
  PromotionRule,
  PromotionScope,
  StockTransaction,
} from "./types";

/** A storage path is signed before use; a web address or app path is shown as it is. */
export function isStoredImage(value: string | null | undefined): value is string {
  return Boolean(value) && !value!.startsWith("/") && !/^https?:\/\//i.test(value!);
}

export type ProductWithGroup = ProductRow & { group: Pick<ProductGroupRow, "name" | "sort_order"> & Partial<Pick<ProductGroupRow, "name_ar">> };

/** Items in menu order: by group order, then item order, then name. */
export function sortMenu<T extends ProductWithGroup>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      a.group.sort_order - b.group.sort_order ||
      a.group.name.localeCompare(b.group.name) ||
      a.sort_order - b.sort_order ||
      (a.variant_sort ?? 0) - (b.variant_sort ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

/** `stock` is the branch's count; an item with stock tracking off carries none and is never blocked. */
export function productFromRow(
  row: ProductWithGroup,
  stock: number | undefined,
  imageUrl: string | undefined,
): Product {
  return {
    id: row.id,
    name: row.name,
    category: row.group.name,
    price: Number(row.price),
    isIncludeVat: row.is_include_vat,
    ...(row.code ? { code: row.code } : {}),
    ...(row.barcode?.trim() ? { barcode: row.barcode.trim() } : {}),
    ...(row.international_code?.trim() ? { internationalCode: row.international_code.trim() } : {}),
    ...(row.qr_code?.trim() ? { qrCode: row.qr_code.trim() } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(row.description ? { description: row.description } : {}),
    ...(row.ingredients.length > 0 ? { ingredients: [...row.ingredients] } : {}),
    ...(row.track_stock ? { stock: stock ?? 0 } : {}),
    ...(row.variant_item?.trim() && row.variant_name?.trim()
      ? { variantItem: row.variant_item.trim(), variantName: row.variant_name.trim() }
      : {}),
  };
}

export function catalogItemFromRow(row: ProductRow, imageUrl: string | undefined, stock?: number): CatalogItem {
  return {
    id: row.id,
    name: row.name,
    nameAr: row.name_ar ?? "",
    groupId: row.group_id,
    code: row.code ?? "",
    price: Number(row.price),
    isIncludeVat: row.is_include_vat,
    ...(imageUrl ? { imageUrl } : {}),
    description: row.description ?? "",
    ingredients: [...row.ingredients],
    trackStock: row.track_stock,
    stockUnit: row.stock_unit,
    stockPerUnit: Number(row.stock_per_unit),
    sortOrder: row.sort_order,
    active: row.active,
    variantItem: row.variant_item ?? "",
    variantItemAr: row.variant_item_ar ?? "",
    variantName: row.variant_name ?? "",
    variantSort: row.variant_sort ?? 0,
    ...(row.track_stock ? { stock: stock ?? 0 } : {}),
  };
}

export const groupFromRow = (row: ProductGroupRow): CatalogGroup => ({
  id: row.id,
  name: row.name,
  nameAr: row.name_ar ?? "",
  sortOrder: row.sort_order,
  active: row.active,
});

export const discountFromRow = (row: DiscountOptionRow): CatalogDiscount => ({
  id: row.id,
  name: row.name,
  type: row.type,
  value: Number(row.value),
  active: row.active,
});

export const platformFromRow = (row: PaymentPlatformRow, logoUrl: string | undefined): CatalogPlatform => ({
  id: row.id,
  name: row.name,
  ...(logoUrl ? { logoUrl } : {}),
  sortOrder: row.sort_order,
  active: row.active,
});

export const tableFromRow = (row: DiningTableRow): CatalogTable => ({
  id: row.id,
  name: row.name,
  sortOrder: row.sort_order,
  active: row.active,
});

export const customerFromRow = (row: CustomerRow): CatalogCustomer => ({
  id: row.id,
  name: row.name,
  mobile: row.mobile ?? "",
  cardNumber: row.card_number ?? "",
  discountPercent: Number(row.discount_percent),
  membershipLevel: row.membership_level ?? "",
  loyaltyPoints: row.loyalty_points,
  prepaidBalance: Number(row.prepaid_balance),
  active: row.active,
});

/** What a tapped card fills into Customer Details. */
export function orderCustomerFromRow(row: CustomerRow): OrderCustomer {
  const discount = Number(row.discount_percent);
  return {
    mobile: row.mobile ?? "",
    name: row.name,
    ...(discount > 0 ? { discountPercent: discount } : {}),
    card: {
      ...(row.membership_level ? { membershipLevel: row.membership_level } : {}),
      loyaltyPoints: row.loyalty_points,
      prepaidBalance: Number(row.prepaid_balance),
    },
  };
}

/** An offer whose group or item no longer resolves is left out rather than widened to everything. */
export function promotionFromRow(
  row: PromotionRow,
  groupName: (id: string) => string | undefined,
): Promotion | null {
  let rule: PromotionRule;
  if (row.kind === "amount_off_order") {
    rule = { kind: "amount_off_order", amount: Number(row.amount), minOrder: Number(row.min_order) };
  } else {
    let scope: PromotionScope;
    if (row.scope_type === "category") {
      const category = row.scope_group_id ? groupName(row.scope_group_id) : undefined;
      if (!category) return null;
      scope = { type: "category", category };
    } else if (row.scope_type === "product") {
      if (!row.scope_product_id) return null;
      scope = { type: "product", productId: row.scope_product_id };
    } else {
      scope = { type: "all" };
    }
    rule =
      row.kind === "percent_off"
        ? { kind: "percent_off", percent: Number(row.percent), scope }
        : {
            kind: "buy_x_get_y",
            buy: row.buy_quantity ?? 1,
            free: row.free_quantity ?? 1,
            ...(row.percent_off !== null ? { percentOff: Number(row.percent_off) } : {}),
            scope,
          };
  }
  return { id: row.id, name: row.name, rule, active: row.active };
}

export function stockTransactionFromRow(row: StockTransactionRow): StockTransaction {
  return {
    id: row.id,
    reference: row.reference,
    type: row.type,
    lines: [{ name: row.product_name, quantity: Number(row.quantity), unit: row.unit }],
    stockChange: row.stock_change,
    stockAfter: row.stock_after,
    ...(row.reason ? { reason: row.reason } : {}),
    ...(row.note ? { note: row.note } : {}),
    createdAt: row.created_at,
    createdBy: row.created_by_name,
  };
}

/** The whole saved draft comes back, so a new order field is held and resumed without a list here. */
export function heldOrderFromRow(row: HeldOrderRow): HeldOrder {
  return {
    ...(row.draft as OrderDraft),
    id: row.id,
    reference: row.reference,
    total: Number(row.total),
    heldAt: row.held_at,
  };
}
