// A sale made while the phone has no internet: priced by the till as the cashier saw it, kept on the phone
// and sent later. The website's server checks these figures add up (src/pos/offline.ts); keep both in step.
import type { SyncPosOfflineSaleInput } from "@/lib/api.gen";

import type { orderTotals } from "./money";
import type { OrderCustomer, OrderLine, PaymentMethod, Sale } from "./types";

export type OfflineSalePayload = SyncPosOfflineSaleInput["sale"];

/** No 0/O or 1/I, so a code read off a receipt is never mistyped. */
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const toCents = (value: number) => Math.round(value * 100);

/** A phone's own four-character code, so two tills selling offline in one branch never share a number. */
export function newDeviceCode(random: () => number = Math.random): string {
  return Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)] ?? "A").join("");
}

/** The number shown on a sale made without internet: the phone's code and its own count. */
export function offlineInvoiceNumber(deviceCode: string, count: number): string {
  return `OFF-${deviceCode}-${String(count).padStart(6, "0")}`;
}

/** The sale for the screen, and the same sale as it is sent to the server later. */
export function offlineSale(input: {
  requestId: string;
  invoiceNumber: string;
  soldAt: Date;
  branchId: string;
  cashierName: string;
  currency: "SAR" | "USD" | "INR";
  customer: OrderCustomer;
  lines: readonly OrderLine[];
  totals: ReturnType<typeof orderTotals>;
  /** The picked discount's name, when one was used. */
  discountName: string;
  payment: { method: PaymentMethod; tendered: number; change: number; reference: string };
}): { sale: Sale; payload: OfflineSalePayload } {
  const { totals, customer, payment } = input;
  const offerOn = new Map(totals.lineOffers.map((offer) => [offer.lineId, offer.amount]));
  const lines = input.lines.map((line) => {
    const fullCents = toCents(line.unitPrice) * line.quantity;
    const offCents = toCents(offerOn.get(line.id) ?? 0);
    return { id: line.id, name: line.name, quantity: line.quantity, unitPrice: line.unitPrice, discount: offCents / 100, total: (fullCents - offCents) / 100 };
  });
  const discounts: OfflineSalePayload["discounts"] = totals.offers.map((offer) => ({ source: "offer", name: offer.name, amount: offer.amount }));
  if (totals.manualDiscount > 0) discounts.push({ source: "order_discount", name: input.discountName || "Discount", amount: totals.manualDiscount });
  if (totals.customerDiscount > 0) discounts.push({ source: "customer_discount", name: "Customer discount", amount: totals.customerDiscount });
  const discountTotal = discounts.reduce((sum, item) => sum + toCents(item.amount), 0) / 100;
  const due = totals.total > 0;
  const reference = payment.reference.trim();
  const service = customer.takeaway ? "Takeaway" : (customer.table ?? "");

  const sale: Sale = {
    id: input.requestId,
    branchId: input.branchId,
    invoiceNumber: input.invoiceNumber,
    soldAt: input.soldAt,
    cashierName: input.cashierName,
    currency: input.currency,
    customerName: customer.name,
    customerMobile: customer.mobile,
    service,
    lines,
    itemCount: totals.itemCount,
    subtotal: totals.subtotal,
    discounts: discounts.map((item) => ({ name: item.name, amount: item.amount, ...(item.source === "offer" ? { offer: true } : {}) })),
    tax: totals.tax,
    taxPercent: totals.taxPercent,
    total: totals.total,
    payments: due ? [{ method: payment.method, platform: "", amount: totals.total, tendered: payment.tendered, change: payment.change, reference }] : [],
    pending: true,
  };
  const payload: OfflineSalePayload = {
    requestId: input.requestId,
    invoiceNumber: input.invoiceNumber,
    soldAt: input.soldAt.toISOString(),
    currency: input.currency,
    customer: { mobile: customer.mobile, name: customer.name, ...(customer.takeaway ? { takeaway: true } : customer.table ? { table: customer.table } : {}) },
    // The packs scanned onto each line go with the sale, so their batch and expiry are saved with it.
    lines: lines.map((line, index) => {
      const packs = input.lines[index]?.packs;
      return packs && packs.length > 0 ? { ...line, packs } : line;
    }),
    discounts,
    itemCount: totals.itemCount,
    subtotal: totals.subtotal,
    discountTotal,
    tax: totals.tax,
    taxPercent: totals.taxPercent,
    total: totals.total,
    payment: due
      ? { method: payment.method, amount: totals.total, tendered: payment.tendered, change: payment.change, ...(reference && payment.method !== "cash" ? { reference } : {}) }
      : null,
  };
  return { sale, payload };
}
