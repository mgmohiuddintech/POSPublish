// The till's sums. `orderTotals` is the website's rule (src/pos/order.ts) line for line: offers first (the best one
// per item, then the best amount off the order), then the picked discount, then tax, inside the price or on top.
import type { CurrencyCode, DiscountOption, OrderLine, PaymentMethod, Product, Promotion, PromotionRule, PromotionScope } from "./types";

export const PAYMENT_METHODS: { value: PaymentMethod; label: string; short: string }[] = [
  { value: "cash", label: "Cash", short: "Cash" },
  { value: "visa", label: "VISA Card", short: "VISA" },
  { value: "mastercard", label: "MasterCard", short: "MasterCard" },
  // Stored as `bank_transfer`, the code the server already uses; staff see Mada.
  { value: "bank_transfer", label: "Mada", short: "Mada" },
];

export const CURRENCIES: { value: CurrencyCode; label: string }[] = [
  { value: "SAR", label: "SAR" },
  { value: "USD", label: "USD" },
  { value: "INR", label: "INR" },
];

export const CASH_NOTE_VALUES: Record<CurrencyCode, readonly number[]> = {
  SAR: [1, 5, 10, 50, 100, 200, 500],
  USD: [1, 2, 5, 10, 20, 50, 100],
  INR: [10, 20, 50, 100, 200, 500],
};

const toCents = (value: number) => Math.round(value * 100);

/** An amount with its currency, such as "SAR 12.50". The number itself is never converted. */
export function formatMoney(value: number, currency: string): string {
  return `${currency} ${value.toFixed(2)}`;
}

export interface OrderPricing {
  /** The customer's own discount in use on the order, as a percentage. */
  cardPercent?: number;
  discount?: DiscountOption | undefined;
  promotions?: readonly Promotion[];
  categoryOf?: (productId: string) => string | undefined;
  taxPercent?: number;
  /** Whether the branch's prices already contain the tax. */
  taxIncluded?: boolean;
}

export function offerCovers(scope: PromotionScope, productId: string, category: string | undefined): boolean {
  if (scope.type === "all") return true;
  if (scope.type === "category") return category !== undefined && scope.category === category;
  return scope.productId === productId;
}

function lineSavingCents(rule: PromotionRule, line: OrderLine, category: string | undefined): number {
  if (rule.kind === "amount_off_order" || !offerCovers(rule.scope, line.id, category)) return 0;
  const unitCents = toCents(line.unitPrice);
  if (rule.kind === "percent_off") {
    return Math.round((unitCents * line.quantity * Math.min(100, Math.max(0, rule.percent))) / 100);
  }
  if (!(rule.buy >= 1) || !(rule.free >= 1)) return 0;
  const percentOff = Math.min(100, Math.max(0, rule.percentOff ?? 100));
  const discounted = Math.floor(line.quantity / (rule.buy + rule.free)) * rule.free;
  return Math.round((discounted * unitCents * percentOff) / 100);
}

export function orderTotals(lines: readonly OrderLine[], pricing: OrderPricing = {}) {
  const subtotalCents = lines.reduce((sum, line) => sum + toCents(line.unitPrice) * line.quantity, 0);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const active = (pricing.promotions ?? []).filter((promotion) => promotion.active);

  const saved = new Map<string, { id: string; name: string; cents: number }>();
  const save = (promotion: Promotion, cents: number) => {
    const entry = saved.get(promotion.id) ?? { id: promotion.id, name: promotion.name, cents: 0 };
    entry.cents += cents;
    saved.set(promotion.id, entry);
  };
  const lineOffers: { lineId: string; name: string; cents: number }[] = [];
  for (const line of lines) {
    const category = pricing.categoryOf?.(line.id);
    let best: { promotion: Promotion; cents: number } | null = null;
    for (const promotion of active) {
      const cents = lineSavingCents(promotion.rule, line, category);
      if (cents > (best?.cents ?? 0)) best = { promotion, cents };
    }
    if (best) {
      save(best.promotion, best.cents);
      lineOffers.push({ lineId: line.id, name: best.promotion.name, cents: best.cents });
    }
  }
  let leftCents = subtotalCents - [...saved.values()].reduce((sum, entry) => sum + entry.cents, 0);

  let orderOffer: { promotion: Promotion; cents: number } | null = null;
  for (const promotion of active) {
    const rule = promotion.rule;
    if (rule.kind !== "amount_off_order" || subtotalCents < toCents(rule.minOrder)) continue;
    const cents = Math.min(Math.max(0, toCents(rule.amount)), leftCents);
    if (cents > (orderOffer?.cents ?? 0)) orderOffer = { promotion, cents };
  }
  if (orderOffer) {
    save(orderOffer.promotion, orderOffer.cents);
    leftCents -= orderOffer.cents;
  }

  const manual = pricing.discount;
  const manualCents = !manual
    ? 0
    : manual.type === "percent"
      ? Math.round((leftCents * Math.min(100, Math.max(0, manual.value))) / 100)
      : Math.min(Math.max(0, toCents(manual.value)), leftCents);

  const cardPercent = Math.min(100, Math.max(0, pricing.cardPercent ?? 0));
  const cardCents = Math.min(Math.round((leftCents * cardPercent) / 100), leftCents - manualCents);

  const discountedCents = leftCents - manualCents - cardCents;
  const taxPercent = Math.min(100, Math.max(0, pricing.taxPercent ?? 0));
  const included = lines.map((line) => line.taxIncluded ?? pricing.taxIncluded ?? false);
  const allIncluded = included.every(Boolean);
  let includedCents = allIncluded ? discountedCents : 0;
  if (included.some(Boolean) && !allIncluded) {
    const itemOffers = new Map(lineOffers.map((offer) => [offer.lineId, offer.cents]));
    const weights = lines.map((line) => toCents(line.unitPrice) * line.quantity - (itemOffers.get(line.id) ?? 0));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const includedWeight = weights.reduce((sum, weight, index) => sum + (included[index] ? weight : 0), 0);
    includedCents = totalWeight > 0 ? Math.round((discountedCents * includedWeight) / totalWeight) : 0;
  }
  const excludedCents = discountedCents - includedCents;
  const containedTaxCents = Math.round((includedCents * taxPercent) / (100 + taxPercent));
  const addedTaxCents = Math.round((excludedCents * taxPercent) / 100);
  return {
    itemCount,
    subtotal: subtotalCents / 100,
    /** What each offer took off, by offer. */
    offers: [...saved.values()].map((entry) => ({ name: entry.name, amount: entry.cents / 100 })),
    lineOffers: lineOffers.map((offer) => ({ lineId: offer.lineId, name: offer.name, amount: offer.cents / 100 })),
    /** The cashier's picked discount, as an amount. */
    manualDiscount: manualCents / 100,
    /** The customer's own discount, as an amount. */
    customerDiscount: cardCents / 100,
    taxPercent,
    tax: (containedTaxCents + addedTaxCents) / 100,
    total: (discountedCents + addedTaxCents) / 100,
  };
}

/** A short badge for an item offer: "1 + 1", "2nd 50% off", "10% off". Null for order offers. */
export function offerBadge(rule: PromotionRule): string | null {
  if (rule.kind === "percent_off") return `${rule.percent}% off`;
  if (rule.kind !== "buy_x_get_y") return null;
  const percentOff = rule.percentOff ?? 100;
  if (percentOff >= 100) return `${rule.buy} + ${rule.free}`;
  if (rule.buy === 1 && rule.free === 1) return `2nd ${percentOff}% off`;
  return `Buy ${rule.buy}, ${rule.free} more ${percentOff}% off`;
}

export function offerBadgeFor(product: Pick<Product, "id" | "category">, promotions: readonly Promotion[]): string | null {
  for (const promotion of promotions) {
    if (!promotion.active || promotion.rule.kind === "amount_off_order") continue;
    if (!offerCovers(promotion.rule.scope, product.id, product.category)) continue;
    const badge = offerBadge(promotion.rule);
    if (badge) return badge;
  }
  return null;
}

/**
 * The free units a "buy and get free" offer (1 + 1, 2 + 1) adds by itself once the paid ones are on the order.
 * `quantity` is what the order holds after the cashier's own add. Offers that only reduce a price add nothing.
 */
export function freeUnitsDue(product: Pick<Product, "id" | "category">, quantity: number, promotions: readonly Promotion[]): number {
  for (const promotion of promotions) {
    const rule = promotion.rule;
    if (!promotion.active || rule.kind !== "buy_x_get_y" || (rule.percentOff ?? 100) < 100) continue;
    if (!(rule.buy >= 1) || !(rule.free >= 1) || !offerCovers(rule.scope, product.id, product.category)) continue;
    return quantity % (rule.buy + rule.free) === rule.buy ? rule.free : 0;
  }
  return 0;
}

/** What a ready-made discount takes off, such as "20% off" or "SAR 5.00 off". */
export function discountText(option: DiscountOption, currency: string): string {
  return option.type === "percent" ? `${option.value}% off` : `${formatMoney(option.value, currency)} off`;
}

/**
 * Units still free to add: stock minus what is on the order. Below zero only when negative stock may be sold;
 * null for an item whose stock is not counted.
 */
export function stockLeft(stock: number | null, inOrder: number, allowNegative: boolean): number | null {
  if (stock === null) return null;
  const left = stock - inOrder;
  return allowNegative ? left : Math.max(0, left);
}

/** What the cashier typed as an amount, read the way people type it. Null when blank or not an amount. */
export function parseAmount(text: string): number | null {
  const clean = text.replace(/,/g, ".").replace(/[^0-9.]/g, "");
  if (clean === "") return null;
  const value = Number(clean);
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

/** Note taps add up from zero when the field is empty, never from the sale total. */
export function addCashNote(given: string, note: number): string {
  return ((toCents(parseAmount(given) ?? 0) + toCents(note)) / 100).toFixed(2);
}

/** Cash can be more than the total and gives change; every other method pays the exact total. */
export function settlePayment(method: PaymentMethod, total: number, given: number | null) {
  const tendered = method === "cash" && given !== null ? given : total;
  if (toCents(tendered) < toCents(total)) return { ok: false as const, problem: "The amount given is less than the Net Total." };
  return { ok: true as const, tendered, change: (toCents(tendered) - toCents(total)) / 100 };
}

/** A typed tax rate from 0 to 100 with at most two decimals, or null. */
export function parseTaxPercent(text: string): number | null {
  const value = parseAmount(text);
  return value === null || value > 100 ? null : value;
}

/** What is wrong with a stock change, or null when it can be saved. */
export function stockProblem(input: { type: "stock_in" | "stock_out"; quantity: number | null; stock: number; reason: string; note: string }): string | null {
  if (input.quantity === null || !(input.quantity > 0)) return "Enter a quantity above zero.";
  if (input.type === "stock_in") return null;
  if (!Number.isInteger(input.quantity)) return "Enter how many to remove as a whole number.";
  if (input.quantity > input.stock) return input.stock > 0 ? `Only ${input.stock} in stock. You can't remove more than that.` : "This item has no stock to remove.";
  if (!input.reason) return "Choose a reason.";
  if (input.reason === "Other" && !input.note.trim()) return "Write the reason in the note.";
  return null;
}

/** Start and end of the day `daysAgo` days before `now`, in the phone's own time. */
export function dayRange(now: Date, daysAgo: number): { from: Date; to: Date } {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
  return { from, to };
}

/** The name a payment is shown and printed with. */
export function paymentLabel(payment: { method: string; platform: string }): string {
  if (payment.platform) return payment.platform;
  if (payment.method === "prepaid_balance") return "Customer balance";
  if (payment.method === "card") return "Card";
  return PAYMENT_METHODS.find((method) => method.value === payment.method)?.label ?? "Other";
}
