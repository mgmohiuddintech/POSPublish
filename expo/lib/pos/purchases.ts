// A copy of src/pos/purchases.ts: change both together, so the phone and the website add a purchase up the same way.
/**
 * Purchase rules. A purchase is what the branch bought from a supplier: the supplier's name, the date
 * and the raw materials bought (milk, beans, tissue), each with its UOM, quantity and total amount;
 * the unit price is worked out. Below the lines sit one invoice discount, the tax and the payments.
 * `purchaseTotals` is the only place a purchase is added up: the screen shows it, the server works
 * it out again and refuses a total the user did not see. Cash is paid out of an open shift's cash box.
 */
export const PURCHASE_METHODS = ["cash", "visa", "mastercard", "bank_transfer"] as const;
export type PurchaseMethod = (typeof PURCHASE_METHODS)[number];
/** The units a raw material is bought in. */
export const PURCHASE_UNITS = ["Piece", "Kg", "Gram", "Litre", "ML", "Box", "Carton", "Pack", "Bag", "Bottle", "Roll"] as const;
export const PURCHASE_LINES_MAX = 300;
export const PURCHASE_AMOUNT_MAX = 1_000_000_000;

/** Something the branch buys to work with, such as milk, beans or tissue. Not an item the till sells. */
export interface RawMaterial {
  id: string;
  name: string;
  /** The unit it was last bought in; a new line starts with it. */
  unit: string;
}

export interface PurchaseLineInput {
  materialId: string;
  /** One of `PURCHASE_UNITS`. */
  unit: string;
  quantity: number;
  /** What the whole line cost; the unit price is worked out from it. */
  amount: number;
  /** On: this line's amount already contains the tax. Off: tax is added on top of it. */
  taxIncluded: boolean;
}

export interface PurchasePaymentInput {
  method: PurchaseMethod;
  amount: number;
  reference: string;
  /** Cash only: the open shift whose cash box paid. */
  shiftId?: string;
}

export interface PurchasePricing {
  /** The supplier's discount on the whole invoice, as an amount. */
  discount: number;
  taxPercent: number;
}

export interface PurchaseInput extends PurchasePricing {
  supplierName: string;
  /** The date of the purchase, as yyyy-mm-dd. */
  purchaseDate: string;
  lines: PurchaseLineInput[];
  payments: PurchasePaymentInput[];
  /** The Net Total the user saw when saving. */
  expectedTotal: number;
  requestId: string;
}

export interface PurchaseTotals {
  /** The total amount of every line. */
  subtotal: number;
  /** The invoice discount, never more than the lines. */
  discount: number;
  tax: number;
  /** What the supplier is owed for this invoice. */
  total: number;
}

/** A saved purchase, as the Purchase list and its details show it. */
export interface Purchase {
  id: string;
  branchId: string;
  purchaseNumber: string;
  purchaseDate: string;
  createdAt: string;
  createdByName: string;
  supplierName: string;
  currency: string;
  subtotal: number;
  discount: number;
  taxPercent: number;
  pricesIncludeTax: boolean;
  tax: number;
  total: number;
  paid: number;
  lines: { name: string; quantity: number; unit: string; unitPrice: number; total: number; taxIncluded: boolean }[];
  payments: { method: string; amount: number; reference: string; cashBox: string }[];
  attachments: PurchaseAttachment[];
}

/** A file kept with a purchase: a photo or PDF of the supplier's bill. `url` opens it for a short while. */
export interface PurchaseAttachment {
  id: string;
  name: string;
  /** One of `PURCHASE_ATTACHMENT_TYPES`. */
  type: string;
  url: string;
}
export const PURCHASE_ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const PURCHASE_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const PURCHASE_ATTACHMENTS_MAX = 5;
/** The app sends a picture as text; this keeps it inside what one request may carry. */
export const PURCHASE_PHOTO_MAX_CHARS = 900_000;

/** Why a file can't be attached to a purchase that already has `already` files, or null when it can. */
export function attachmentProblem(file: { type: string; size: number }, already: number): string | null {
  if (already >= PURCHASE_ATTACHMENTS_MAX) return `A purchase keeps up to ${PURCHASE_ATTACHMENTS_MAX} attachments. Remove one first.`;
  if (!(PURCHASE_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return "Choose a picture (JPG, PNG or WebP) or a PDF.";
  if (file.size <= 0) return "That file is empty. Choose another.";
  if (file.size > PURCHASE_ATTACHMENT_MAX_BYTES) return "That file is larger than 5 MB. Choose a smaller one.";
  return null;
}

/** True when the file's first bytes are what its type says, so a renamed file is not kept as a picture or PDF. */
export function attachmentMatches(type: string, bytes: Uint8Array): boolean {
  const starts = (...codes: number[]) => codes.every((code, index) => bytes[index] === code);
  if (type === "image/jpeg") return starts(0xff, 0xd8, 0xff);
  if (type === "image/png") return starts(0x89, 0x50, 0x4e, 0x47);
  if (type === "application/pdf") return starts(0x25, 0x50, 0x44, 0x46);
  if (type === "image/webp") return starts(0x52, 0x49, 0x46, 0x46) && [0x57, 0x45, 0x42, 0x50].every((code, index) => bytes[index + 8] === code);
  return false;
}

/** An open shift a cash purchase can be paid from, with what its cash box should hold now. */
export interface PurchaseCashBox {
  shiftId: string;
  cashierName: string;
  cash: number;
}

const cents = (value: number) => Math.round(value * 100);

/** What one unit cost: the line's total amount over its quantity. Zero until both are entered. */
export function unitPrice(quantity: number, amount: number): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(amount) || quantity <= 0 || amount < 0) return 0;
  return Math.round((amount / quantity) * 10_000) / 10_000;
}

/**
 * Each line says whether its amount already contains the tax. The invoice discount is shared between the two kinds
 * of line by their amounts; tax is added on top of the lines without it and taken out of the lines that contain it.
 */
export function purchaseTotals(lines: readonly Pick<PurchaseLineInput, "amount" | "taxIncluded">[], pricing: PurchasePricing): PurchaseTotals {
  const sum = (included: boolean) => lines.reduce((total, line) => total + (line.taxIncluded === included ? Math.max(0, cents(line.amount)) : 0), 0);
  const onTop = sum(false);
  const inside = sum(true);
  const subtotal = onTop + inside;
  const discount = Math.min(subtotal, Math.max(0, cents(pricing.discount)));
  const onTopDiscount = subtotal > 0 ? Math.round((discount * onTop) / subtotal) : 0;
  const onTopBase = onTop - onTopDiscount;
  const insideBase = inside - (discount - onTopDiscount);
  const rate = Math.max(0, pricing.taxPercent) / 100;
  const added = Math.round(onTopBase * rate);
  const contained = insideBase - Math.round(insideBase / (1 + rate));
  return { subtotal: subtotal / 100, discount: discount / 100, tax: (added + contained) / 100, total: (subtotal - discount + added) / 100 };
}

/** What is still owed to the supplier after the payments entered. */
export function purchaseDue(total: number, payments: readonly Pick<PurchasePaymentInput, "amount">[]): number {
  return (cents(total) - payments.reduce((sum, payment) => sum + cents(payment.amount), 0)) / 100;
}

const money = (value: number) => Number.isFinite(value) && value >= 0 && value <= PURCHASE_AMOUNT_MAX && Math.abs(value * 100 - cents(value)) < 1e-6;

/** Why a raw material can't be added, or null when it can. */
export function materialProblem(name: string, unit: string): string | null {
  if (!name.trim()) return "Enter the raw material's name.";
  if (name.trim().length > 120) return "Keep the name to 120 characters.";
  if (!(PURCHASE_UNITS as readonly string[]).includes(unit)) return "Choose the UOM.";
  return null;
}

/** Why a purchase can't be saved, or null when it can. `cashBoxes` are the branch's open shifts. */
export function purchaseProblem(input: Omit<PurchaseInput, "expectedTotal" | "requestId">, cashBoxes: readonly PurchaseCashBox[]): string | null {
  if (!input.supplierName.trim()) return "Enter the supplier's name.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.purchaseDate) || !Number.isFinite(Date.parse(input.purchaseDate))) return "Choose the purchase date.";
  if (input.lines.length === 0) return "Add at least one raw material.";
  if (input.lines.length > PURCHASE_LINES_MAX) return `A purchase holds up to ${PURCHASE_LINES_MAX} lines.`;
  if (!Number.isFinite(input.taxPercent) || input.taxPercent < 0 || input.taxPercent > 100) return "Enter the tax as a percentage from 0 to 100.";
  for (const line of input.lines) {
    if (!line.materialId) return "Choose the raw material on every line.";
    if (!(PURCHASE_UNITS as readonly string[]).includes(line.unit)) return "Choose the UOM on every line.";
    if (!Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > 1_000_000) return "Enter a quantity above zero on every line.";
    if (!money(line.amount) || cents(line.amount) === 0) return "Enter the total amount on every line, such as 12 or 12.50.";
  }
  if (!money(input.discount)) return "Enter the discount as an amount, or leave it empty.";
  const totals = purchaseTotals(input.lines, input);
  if (cents(input.discount) > cents(totals.subtotal)) return "The discount can't be more than the lines.";
  let cashByBox = new Map<string, number>();
  for (const payment of input.payments) {
    if (!money(payment.amount) || cents(payment.amount) === 0) return "Enter an amount above zero on every payment, or remove it.";
    if (payment.method === "cash") {
      if (!payment.shiftId) return "Choose the cash box that paid the cash.";
      cashByBox = cashByBox.set(payment.shiftId, (cashByBox.get(payment.shiftId) ?? 0) + cents(payment.amount));
    }
  }
  if (purchaseDue(totals.total, input.payments) < 0) return "The payments are more than the Net Total.";
  for (const [shiftId, amount] of cashByBox) {
    const box = cashBoxes.find((item) => item.shiftId === shiftId);
    if (!box) return "That cash box is no longer open. Choose another.";
    if (amount > cents(box.cash)) return `${box.cashierName}'s cash box holds less than that.`;
  }
  return null;
}

/** One more payment for a saved purchase that still has an amount due. */
export interface PurchasePayInput extends PurchasePaymentInput {
  /** One id per attempt, so a retry after a lost reply pays once. */
  requestId: string;
}

/** Why a payment can't be added to a purchase with `due` left, or null when it can. `cashBoxes` are the open shifts of the purchase's branch. */
export function purchasePaymentProblem(due: number, payment: PurchasePaymentInput, cashBoxes: readonly PurchaseCashBox[]): string | null {
  if (cents(due) <= 0) return "This purchase is already paid.";
  if (!money(payment.amount) || cents(payment.amount) === 0) return "Enter an amount above zero.";
  if (cents(payment.amount) > cents(due)) return "The amount is more than what is due.";
  if (payment.method === "cash") {
    if (!payment.shiftId) return "Choose the cash box that paid the cash.";
    const box = cashBoxes.find((item) => item.shiftId === payment.shiftId);
    if (!box) return "That cash box is no longer open. Choose another.";
    if (cents(payment.amount) > cents(box.cash)) return `${box.cashierName}'s cash box holds less than that.`;
  }
  return null;
}

export function paymentMethodLabel(method: string): string {
  return ({ cash: "Cash", visa: "VISA Card", mastercard: "MasterCard", bank_transfer: "Mada" } as Record<string, string>)[method] ?? "Other";
}
