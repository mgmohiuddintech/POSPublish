import type { CurrencyCode, OfflineSale, PaymentMethod, Sale } from "@/integrations/beanz/types";
import type { PricedDiscount } from "@/pos/checkout";

/** Ways to pay that need nothing from the server. Customer balance and delivery platforms do. */
export const OFFLINE_PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "visa", "mastercard", "bank_transfer"];
export const OFFLINE_INVOICE_PATTERN = /^OFF-[A-Z0-9]{4}-\d{6}$/;
/** No 0/O or 1/I, so a code read off a receipt is never mistyped. */
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_FUTURE_MS = 5 * 60 * 1000;

const toCents = (value: number) => Math.round(value * 100);

export const canPayOffline = (method: PaymentMethod) => OFFLINE_PAYMENT_METHODS.includes(method);
export const isOfflineInvoice = (invoiceNumber: string) => OFFLINE_INVOICE_PATTERN.test(invoiceNumber);

/** A device's own four-character code, so two tills selling offline in one branch never share a number. */
export function newDeviceCode(random: () => number = Math.random): string {
  return Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)] ?? "A").join("");
}

/** The number printed on a sale made without internet: the device's code and its own count. */
export function offlineInvoiceNumber(deviceCode: string, count: number): string {
  return `OFF-${deviceCode}-${String(count).padStart(6, "0")}`;
}

/** The sale as it is kept on the device and later sent, from the receipt the cashier printed. */
export function toOfflineSale(requestId: string, sale: Sale, discounts: readonly PricedDiscount[]): OfflineSale {
  const { mobile, name, table, takeaway } = sale.customer;
  const payment = sale.payment;
  return {
    requestId,
    invoiceNumber: sale.invoiceNumber,
    soldAt: sale.soldAt,
    currency: sale.currency,
    customer: { mobile, name, ...(takeaway ? { takeaway: true } : table ? { table } : {}) },
    lines: sale.lines.map((line) => ({
      id: line.id,
      name: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discount: line.discount,
      total: line.total,
    })),
    discounts: discounts.map((discount) => ({ ...discount })),
    itemCount: sale.itemCount,
    subtotal: sale.subtotal,
    discountTotal: sale.discountTotal,
    tax: sale.tax,
    taxPercent: sale.taxPercent,
    total: sale.total,
    payment: payment
      ? {
          method: payment.method,
          amount: payment.amount,
          tendered: payment.tendered,
          change: payment.change,
          ...(payment.reference ? { reference: payment.reference } : {}),
        }
      : null,
  };
}

/** The receipt of a sale made without internet, for the screen and the printer. */
export function saleFromOffline(offline: OfflineSale, cashierName: string): Sale {
  // Offers and discounts are kept apart, so the slip can total each on its own line.
  const shown = new Map<string, { name: string; cents: number; offer: boolean }>();
  for (const discount of offline.discounts) {
    const offer = discount.source === "offer";
    const key = `${offer ? "o" : "d"}:${discount.name}`;
    shown.set(key, { name: discount.name, offer, cents: (shown.get(key)?.cents ?? 0) + toCents(discount.amount) });
  }
  return {
    id: offline.requestId,
    invoiceNumber: offline.invoiceNumber,
    soldAt: offline.soldAt,
    cashierName,
    customer: offline.customer,
    lines: offline.lines,
    itemCount: offline.itemCount,
    subtotal: offline.subtotal,
    discounts: [...shown.values()].map((item) => ({ name: item.name, amount: item.cents / 100, ...(item.offer ? { offer: true } : {}) })),
    discountTotal: offline.discountTotal,
    tax: offline.tax,
    taxPercent: offline.taxPercent,
    total: offline.total,
    payment: offline.payment,
    currency: offline.currency as CurrencyCode,
  };
}

/**
 * Why the server won't save a sale sent later, or null. The till's prices are accepted as sold, but the
 * figures must add up, the number must be an offline one and the payment must cover the total.
 */
export function offlineSaleProblem(sale: OfflineSale, now: Date = new Date()): string | null {
  if (!isOfflineInvoice(sale.invoiceNumber)) return "The invoice number is not an offline number.";
  const soldAt = Date.parse(sale.soldAt);
  if (!Number.isFinite(soldAt) || soldAt > now.getTime() + MAX_FUTURE_MS) return "The sale time is not valid.";
  if (sale.lines.length === 0) return "The sale has no items.";
  let subtotal = 0;
  let count = 0;
  for (const line of sale.lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0 || line.unitPrice < 0) return "An item's quantity or price is not valid.";
    const full = toCents(line.unitPrice) * line.quantity;
    const off = toCents(line.discount);
    if (off < 0 || off > full || toCents(line.total) !== full - off) return "An item's total does not add up.";
    subtotal += full;
    count += line.quantity;
  }
  if (toCents(sale.subtotal) !== subtotal || sale.itemCount !== count) return "The sale's total does not add up.";
  const discount = toCents(sale.discountTotal);
  const tax = toCents(sale.tax);
  const total = toCents(sale.total);
  if (discount < 0 || discount > subtotal || tax < 0) return "The sale's discount or tax is not valid.";
  if (sale.discounts.some((item) => item.amount < 0)) return "The sale's discount or tax is not valid.";
  if (sale.discounts.reduce((sum, item) => sum + toCents(item.amount), 0) !== discount) return "The sale's discounts do not add up.";
  // Tax inside the price leaves the total at the discounted price; tax on top adds at most the whole tax.
  if (total < subtotal - discount || total > subtotal - discount + tax) return "The sale's total does not add up.";
  const payment = sale.payment;
  if (total <= 0) return payment ? "A sale with nothing due has no payment." : null;
  if (!payment || !canPayOffline(payment.method)) return "This payment can't be taken without internet.";
  if (toCents(payment.amount) !== total || toCents(payment.tendered) < total) return "The payment does not cover the total.";
  if (toCents(payment.change) !== toCents(payment.tendered) - total) return "The change does not add up.";
  if (payment.method !== "cash" && toCents(payment.tendered) !== total) return "Only cash can be more than the total.";
  return null;
}
