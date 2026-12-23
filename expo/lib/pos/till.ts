// Turns what the BeanzPOS server sends into the till's own shapes, and its refusals into words for the cashier.
import type { GetPosReportOutput, GetPosTillOutput, HoldPosOrderOutput } from "@/lib/api.gen";
import { ApiError, BackendUnavailableError, UpdateRequiredError } from "@/lib/lovable-api";

import { adsLink, adsWait } from "./customer-screen";
import { PAYMENT_METHODS } from "./money";
import type { CurrencyCode, DiscountOption, DisplayLayout, HeldOrder, PaymentMethod, PrintTemplate, Promotion, PromotionScope, Report, Sale, Settings, Till } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  sellNegativeStock: false,
  menuView: "groups",
  currency: "SAR",
  taxPercent: 15,
  taxIncludedInPrices: true,
  enabledPaymentMethods: ["cash", "visa", "mastercard", "bank_transfer"],
  cashNoteButtons: false,
  cardsPerRow: 4,
  displayLayout: "compact",
  checkoutPrintMode: "slip",
  adsUrl: "",
  adsSize: "full",
  adsRun: "idle",
  adsSide: "left",
  adsOff: false,
  adsWaitSeconds: 0,
  thankYou: false,
  printing: {
    pos: { heading: "POS Receipt", footer: "Thank you for your visit", showLogo: true, printQrCode: false, qrCodePlace: "bottom", printPreview: false, printArabic: false, enabled: true },
    kitchen: { heading: "Kitchen Order", footer: "", showLogo: false, printQrCode: false, qrCodePlace: "bottom", printPreview: false, printArabic: false, enabled: true },
    delivery: { heading: "Delivery Note", footer: "", showLogo: true, printQrCode: false, qrCodePlace: "bottom", printPreview: false, printArabic: false, enabled: true },
  },
};

export const STOCK_OUT_REASONS = ["Wastage", "Expired", "Damaged", "Staff meal", "Other"] as const;

/** Usernames sign in as their own address, as on the website; a typed email address is used as it is. */
export function signInEmail(identifier: string): string {
  const value = identifier.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : `${value}@beanzpos.local`;
}

/** Pictures are web addresses, or paths served by the BeanzPOS website. */
export function pictureUri(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path)) return path;
  const base = process.env.EXPO_PUBLIC_LOVABLE_API_URL;
  return base ? `${base.replace(/\/+$/, "")}${path}` : undefined;
}

const PROBLEMS: Record<string, string> = {
  forbidden: "You don't have permission to do that.",
  disabled: "This user is switched off. Ask your admin.",
  not_found: "That order is no longer on hold.",
  price_changed: "A price, offer or discount on this order has changed. Check the order and try again.",
  insufficient_stock: "There isn't enough stock for that.",
  insufficient_balance: "The customer's balance doesn't cover this order.",
  invalid_payment: "The payment couldn't be completed. Check the payment method and amount, then try again.",
  device_not_verified: "This device is not verified to sell yet.",
  shift_not_open: "Open your shift before selling.",
  shift_not_allowed: "Managers cannot open a shift or sell.",
  device_shift_open: "Another cashier's shift is still open on this device. It must be closed first.",
  held_orders_open: "You still have orders on hold. Complete or clear them before closing the shift.",
  invalid_code: "That code is not right. Ask for the code showing now and try again.",
  authenticator_not_set: "That person's code is not set up yet. It is set up on the website.",
  handover_waiting: "That user still has cash to confirm from another shift. Pick someone else.",
  handover_changed: "The cash handed to you has changed. Check again.",
  handover_amount: "Your shift opens with exactly the cash handed over. If the cash box holds a different amount, ask a manager to correct it.",
  handover_unconfirmed: "The cash you handed over is not confirmed yet. Take it back to continue your shift, or wait until it is confirmed.",
  sale_not_found: "That invoice was not found in this branch.",
  return_too_much: "Some of those items were already returned. Find the invoice again.",
  return_changed: "The invoice changed since you looked it up. Find it again.",
  purchase_invalid: "The purchase is not complete. Check the supplier, items and payments.",
  purchase_changed: "The totals changed since you looked. Check the purchase and save again.",
  attachment_invalid: "That picture can't be attached. Choose another; a purchase keeps up to 5.",
  cash_box: "That cash box is closed or holds less than the cash entered. Choose another or change the amount.",
  invalid_license: "That licence key is not this branch's key. Check it and try again.",
  device_limit: "Another device is already registered under this licence key. Ask the admin to remove it first.",
};

export function problemCode(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body === "object") {
    const code = (error.body as { error?: unknown }).error;
    if (typeof code === "string") return code;
  }
  return "";
}

/** True when the request never got an answer: no internet, or the server could not be reached. */
export function isNoConnection(error: unknown): boolean {
  return !(error instanceof ApiError) && !(error instanceof BackendUnavailableError) && !(error instanceof UpdateRequiredError);
}

/** What went wrong, in the cashier's words; never a status code or a server message. */
export function problemText(error: unknown): string {
  if (error instanceof BackendUnavailableError) return "BeanzPOS can't reach its server from this preview.";
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your session has ended. Sign out and sign in again.";
    return PROBLEMS[problemCode(error)] ?? "The server couldn't complete the request. Try again.";
  }
  return "Can't reach the server. Check your connection and try again.";
}

/** The customer screen's column choices, with the same names as on the website. */
export const DISPLAY_LAYOUTS: { value: DisplayLayout; label: string; columns: string }[] = [
  { value: "item_qty_price", label: "Quantity in the middle", columns: "Item | Qty | Price" },
  { value: "item_unit_qty_price", label: "With unit price", columns: "Item | Unit Price | Qty | Price" },
  { value: "compact", label: "Quantity under the item", columns: "Item, Qty x Unit Price | Price" },
];
export const CARDS_PER_ROW = [2, 3, 4, 5, 6] as const;
/** A whole number of cards from 2 to 6; anything else is the usual 4. */
export function clampCardsPerRow(value: number | undefined): number {
  return typeof value === "number" && Number.isInteger(value) ? Math.min(6, Math.max(2, value)) : 4;
}

const CURRENCY_CODES: readonly string[] = ["SAR", "USD", "INR"];
const METHODS = PAYMENT_METHODS.map((method) => method.value);

export function toSettings(settings: GetPosTillOutput["settings"]): Settings {
  const printing = settings.printing as GetPosTillOutput["settings"]["printing"] | undefined;
  return {
    sellNegativeStock: settings.sellNegativeStock,
    menuView: settings.menuView === "items" ? "items" : "groups",
    currency: CURRENCY_CODES.includes(settings.currency) ? (settings.currency as CurrencyCode) : "SAR",
    taxPercent: settings.taxPercent,
    taxIncludedInPrices: settings.taxIncludedInPrices,
    enabledPaymentMethods: METHODS.filter((method) => settings.enabledPaymentMethods.includes(method)) as PaymentMethod[],
    cashNoteButtons: settings.cashNoteButtons,
    // A server that has not been updated yet sends none of these three; the usual ones are used until it does.
    cardsPerRow: clampCardsPerRow(settings.cardsPerRow as number | undefined),
    displayLayout: DISPLAY_LAYOUTS.find((layout) => layout.value === settings.displayLayout)?.value ?? DEFAULT_SETTINGS.displayLayout,
    checkoutPrintMode: settings.checkoutPrintMode === "direct" ? "direct" : "slip",
    // A server that has not been updated yet sends no ads link.
    adsUrl: adsLink(settings.adsUrl as string | undefined),
    // Anything but a known other choice is the usual one: full screen, only while idle, on the left.
    adsSize: settings.adsSize === "half" ? "half" : "full",
    adsRun: settings.adsRun === "always" ? "always" : "idle",
    adsSide: settings.adsSide === "right" ? "right" : "left",
    adsOff: (settings.adsOff as boolean | undefined) === true,
    adsWaitSeconds: adsWait(settings.adsWaitSeconds as number | undefined),
    thankYou: (settings.thankYou as boolean | undefined) === true,
    printing: {
      pos: toTemplate(printing?.pos, DEFAULT_SETTINGS.printing.pos),
      kitchen: toTemplate(printing?.kitchen, DEFAULT_SETTINGS.printing.kitchen),
      delivery: toTemplate(printing?.delivery, DEFAULT_SETTINGS.printing.delivery),
    },
  };
}

/** A server that has not been updated yet sends no templates; the usual ones are used until it does. */
function toTemplate(template: GetPosTillOutput["settings"]["printing"]["pos"] | undefined, usual: PrintTemplate): PrintTemplate {
  return template ? { ...template, qrCodePlace: template.qrCodePlace === "top" ? "top" : "bottom", printPreview: (template.printPreview as boolean | undefined) === true, printArabic: (template.printArabic as boolean | undefined) === true, enabled: (template.enabled as boolean | undefined) !== false } : usual;
}

/** An offer of a kind this build doesn't know is left out here; the server still prices the sale. */
function toPromotion(row: GetPosTillOutput["promotions"][number]): Promotion | null {
  if (row.kind === "amount_off_order") {
    return { id: row.id, name: row.name, active: true, rule: { kind: "amount_off_order", amount: row.amount ?? 0, minOrder: row.minOrder ?? 0 } };
  }
  let scope: PromotionScope;
  if (row.scope === "all") scope = { type: "all" };
  else if (row.scope === "category" && row.scopeCategory) scope = { type: "category", category: row.scopeCategory };
  else if (row.scope === "product" && row.scopeProductId) scope = { type: "product", productId: row.scopeProductId };
  else return null;
  if (row.kind === "percent_off") return { id: row.id, name: row.name, active: true, rule: { kind: "percent_off", percent: row.percent ?? 0, scope } };
  if (row.kind !== "buy_x_get_y") return null;
  return {
    id: row.id,
    name: row.name,
    active: true,
    rule: { kind: "buy_x_get_y", buy: row.buy ?? 1, free: row.free ?? 1, ...(row.percentOff !== null ? { percentOff: row.percentOff } : {}), scope },
  };
}

function toDiscount(row: { id: string; name: string; type: string; value: number }): DiscountOption | null {
  return row.type === "percent" || row.type === "amount" ? { id: row.id, name: row.name, type: row.type, value: row.value } : null;
}

export function toHeldOrder(row: HoldPosOrderOutput): HeldOrder {
  const discount = row.discount ? toDiscount(row.discount) : null;
  return {
    id: row.id,
    reference: row.reference,
    total: row.total,
    heldAt: new Date(row.heldAt),
    customer: row.customer,
    lines: row.lines,
    ...(discount ? { discount } : {}),
    ...(row.customerDiscountApplied ? { customerDiscountApplied: true } : {}),
  };
}

export function toTill(till: GetPosTillOutput): Till {
  return {
    settings: toSettings(till.settings),
    products: till.products.map((row) => ({
      id: row.id,
      name: row.name,
      // A server that has not been updated yet sends no Arabic names.
      nameAr: (row.nameAr as string | undefined) ?? "",
      categoryAr: (row.categoryAr as string | undefined) ?? "",
      category: row.category,
      price: row.price,
      isIncludeVat: row.isIncludeVat,
      stock: row.stock,
      photo: row.photo,
      description: row.description,
      ingredients: row.ingredients,
      stockIn: { unit: row.stockUnit || "Piece", stockPerUnit: row.stockPerUnit > 0 ? row.stockPerUnit : 1 },
      // A server that has not been updated yet sends no codes.
      code: (row.code as string | undefined) ?? "",
      barcode: (row.barcode as string | undefined) ?? "",
      internationalCode: (row.internationalCode as string | undefined) ?? "",
      qrCode: (row.qrCode as string | undefined) ?? "",
      // A server that has not been updated yet sends no variants: every item is sold on its own.
      variantItem: (row.variantItem as string | undefined) ?? "",
      variantItemAr: (row.variantItemAr as string | undefined) ?? "",
      variantName: (row.variantName as string | undefined) ?? "",
    })),
    promotions: till.promotions.flatMap((row) => toPromotion(row) ?? []),
    discountOptions: till.discounts.flatMap((row) => toDiscount(row) ?? []),
    tables: till.tables.map((table) => table.name),
    heldOrders: till.heldOrders.map(toHeldOrder),
  };
}

type SaleRow = Omit<GetPosReportOutput["sales"][number], "branchId">;
export function toSale(row: SaleRow, branchId: string): Sale {
  return { ...row, branchId, soldAt: new Date(row.soldAt) };
}

export function toReport(report: GetPosReportOutput): Report {
  return {
    branches: report.branches,
    sales: report.sales.map((sale) => toSale(sale, sale.branchId)),
    stock: report.stock.map((move) => ({
      id: move.id,
      branchId: move.branchId,
      type: move.type === "stock_out" ? "stock_out" : "stock_in",
      productName: move.productName,
      change: Math.abs(move.stockChange ?? move.quantity),
      reason: move.reason,
      at: new Date(move.at),
      by: move.by,
    })),
    returns: report.returns.map((item) => ({ ...item, returnedAt: new Date(item.returnedAt) })),
    purchases: report.purchases,
  };
}

/** How a payment is named on a receipt or report: the platform's own name, a method this app knows, or "Other". */
export { paymentLabel } from "./money";
