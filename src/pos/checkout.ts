import type {
  ConfigurablePaymentMethod,
  CurrencyCode,
  OrderCustomer,
  OrderDraft,
  PaymentInput,
  PaymentMethod,
  Sale,
  SaleLine,
  SalePayment,
} from "@/integrations/beanz/types";
import { orderTotals, type OrderPricing } from "@/pos/order";

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  // Kept so receipts for older sales still say Card; new sales choose VISA or MasterCard.
  { value: "card", label: "Card" },
  { value: "visa", label: "VISA Card" },
  { value: "mastercard", label: "MasterCard" },
  // Stored as `bank_transfer`, the code the database and installed phone builds already use; staff see Mada.
  { value: "bank_transfer", label: "Mada" },
  { value: "prepaid_balance", label: "Customer balance" },
  { value: "platform", label: "Delivery platform" },
];

export const BRANCH_PAYMENT_METHODS = PAYMENT_METHODS.filter(
  (item): item is { value: ConfigurablePaymentMethod; label: string } =>
    item.value !== "card" && item.value !== "platform",
);

/** How a payment is named on the screen and the receipt: the platform's own name when it has one. */
export function paymentLabel(payment: { method: PaymentMethod; platform?: string }): string {
  if (payment.method === "platform" && payment.platform) return payment.platform;
  return PAYMENT_METHODS.find((item) => item.value === payment.method)?.label ?? payment.method;
}

/** Whether the branch allows this method. Older generic card sales follow either card switch. */
export function paymentMethodEnabled(
  method: PaymentMethod,
  enabled: readonly ConfigurablePaymentMethod[],
): boolean {
  if (method === "platform") return true;
  if (method === "card") return enabled.includes("visa") || enabled.includes("mastercard");
  return enabled.includes(method);
}

const toCents = (value: number) => Math.round(value * 100);

export const CASH_NOTE_VALUES: Record<CurrencyCode, readonly number[]> = {
  SAR: [1, 5, 10, 50, 100, 200, 500],
  USD: [1, 2, 5, 10, 20, 50, 100],
  INR: [10, 20, 50, 100, 200, 500],
};

/** Note taps accumulate from zero when the field is empty, never from the sale total. */
export function addCashNote(given: string, note: number): string {
  const current = Number(given);
  return ((toCents(Number.isFinite(current) && current >= 0 ? current : 0) + toCents(note)) / 100).toFixed(2);
}

/** Splits an amount over parts in proportion to their size, to the cent, with nothing lost to rounding. */
export function shareByWeight(amount: number, weights: readonly number[]): number[] {
  const totalWeight = weights.reduce((sum, weight) => sum + toCents(weight), 0);
  let left = toCents(amount);
  let weightLeft = totalWeight;
  return weights.map((weight) => {
    const cents = toCents(weight);
    const share = weightLeft > 0 ? Math.round((left * cents) / weightLeft) : 0;
    left -= share;
    weightLeft -= cents;
    return share / 100;
  });
}

/**
 * Why a payment can't be taken, or null. Cash must cover the total, the customer's balance must
 * cover it, and a platform must be chosen; nothing is checked when nothing is due.
 */
export function paymentProblem(
  total: number,
  payment: PaymentInput,
  /** The customer's prepaid balance; left out when the order has no such customer. */
  prepaidBalance?: number,
): string | null {
  if (!PAYMENT_METHODS.some((item) => item.value === payment.method)) return "Choose how the customer pays.";
  if (toCents(total) <= 0) return null;
  switch (payment.method) {
    case "cash":
      if (!Number.isFinite(payment.tendered) || payment.tendered < 0) return "Enter the amount the customer gave.";
      return toCents(payment.tendered) < toCents(total) ? "The amount given is less than the total." : null;
    case "prepaid_balance":
      if (prepaidBalance === undefined) return "This order has no customer with a prepaid balance. Tap the customer's card first.";
      return toCents(prepaidBalance) < toCents(total) ? "The customer's balance is less than the total." : null;
    case "platform":
      return payment.platformId ? null : "Choose the delivery platform.";
    default:
      return null;
  }
}

/** The payment as saved: cash gives change, every other way pays the exact total. Null when nothing is due. */
export function settlePayment(total: number, payment: PaymentInput, platformName?: string): SalePayment | null {
  if (toCents(total) <= 0) return null;
  const tendered = payment.method === "cash" ? payment.tendered : total;
  const reference = payment.reference?.trim();
  return {
    method: payment.method,
    amount: total,
    tendered,
    change: Math.max(0, toCents(tendered) - toCents(total)) / 100,
    ...(reference && payment.method !== "cash" ? { reference } : {}),
    ...(payment.method === "platform" && platformName ? { platform: platformName } : {}),
  };
}

/** Amounts a customer is likely to hand over: the exact total, then the next round notes above it. */
export function quickCashAmounts(total: number): number[] {
  const cents = toCents(total);
  if (cents <= 0) return [];
  const amounts = [cents];
  for (const step of [500, 1000, 5000, 10000]) {
    const next = Math.ceil(cents / step) * step;
    if (!amounts.includes(next)) amounts.push(next);
  }
  return amounts.slice(0, 4).map((value) => value / 100);
}

/** One discount on a sale as it is saved: where it came from and, for an item offer, which item. */
export interface PricedDiscount {
  source: "offer" | "order_discount" | "customer_discount";
  name: string;
  amount: number;
  lineId?: string;
  promotionId?: string;
  discountOptionId?: string;
  type?: "percent" | "amount";
  value?: number;
}

/** An order priced for sale: each item with its offer, every discount, and the totals. */
export function priceSale(draft: OrderDraft, pricing: OrderPricing) {
  const totals = orderTotals(draft.lines, pricing);
  const offerOn = new Map(totals.lineOffers.map((offer) => [offer.lineId, offer]));
  const lines: SaleLine[] = draft.lines.map((line) => {
    const subtotalCents = toCents(line.unitPrice) * line.quantity;
    const discountCents = toCents(offerOn.get(line.id)?.amount ?? 0);
    return { ...line, discount: discountCents / 100, total: (subtotalCents - discountCents) / 100 };
  });
  const discounts: PricedDiscount[] = totals.lineOffers.map((offer) => ({
    source: "offer",
    name: offer.name,
    amount: offer.amount,
    lineId: offer.lineId,
    promotionId: offer.id,
  }));
  if (totals.orderOffer) {
    const offer = totals.orderOffer;
    discounts.push({ source: "offer", name: offer.name, amount: offer.amount, promotionId: offer.id });
  }
  if (draft.discount && totals.manualDiscount > 0) {
    discounts.push({
      source: "order_discount",
      name: draft.discount.name,
      amount: totals.manualDiscount,
      discountOptionId: draft.discount.id,
      type: draft.discount.type,
      value: draft.discount.value,
    });
  }
  if (totals.discount > 0) {
    discounts.push({
      source: "customer_discount",
      name: "Customer discount",
      amount: totals.discount,
      type: "percent",
      value: totals.discountPercent,
    });
  }
  const discountTotal = (toCents(totals.subtotal) - toCents(totals.discountedTotal)) / 100;
  return { lines, discounts, totals, discountTotal };
}

/** The sale handed back to the till and printed on the receipt. */
export function buildSale(
  saved: { id: string; invoiceNumber: string; soldAt: string; cashierName: string },
  customer: OrderCustomer,
  priced: ReturnType<typeof priceSale>,
  payment: SalePayment | null,
  currency: CurrencyCode,
): Sale {
  const { totals } = priced;
  const shown = [
    ...totals.offers.map((offer) => ({ name: offer.name, amount: offer.amount, offer: true })),
    ...priced.discounts
      .filter((discount) => discount.source !== "offer")
      .map((discount) => ({ name: discount.name, amount: discount.amount })),
  ];
  return {
    ...saved,
    customer,
    lines: priced.lines,
    itemCount: totals.itemCount,
    subtotal: totals.subtotal,
    discounts: shown,
    discountTotal: priced.discountTotal,
    tax: totals.tax,
    taxPercent: totals.taxPercent,
    total: totals.total,
    payment,
    currency,
  };
}

/** Whether the total the cashier was shown is still the total the order costs. */
export function sameTotal(a: number, b: number): boolean {
  return toCents(a) === toCents(b);
}
