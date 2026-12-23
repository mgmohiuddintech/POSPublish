import type { Pack } from "./lookup";
import type { OrderDiscount, OrderLine, Product, Promotion, PromotionRule, PromotionScope } from "@/integrations/beanz/types";

export type { OrderLine };

const toCents = (value: number) => Math.round(value * 100);

export function lineAmount(line: OrderLine): number {
  return (toCents(line.unitPrice) * line.quantity) / 100;
}

/** Adds one of the product: a new line, or one more on its existing line. */
export function addProduct(lines: readonly OrderLine[], product: Product, pack?: Pack | null): OrderLine[] {
  const added: OrderLine[] = lines.some((line) => line.id === product.id)
    ? changeQuantity(lines, product.id, 1)
    : [
        ...lines,
        {
          id: product.id,
          name: product.name,
          quantity: 1,
          unitPrice: product.price,
          ...(product.isIncludeVat === undefined ? {} : { taxIncluded: product.isIncludeVat }),
        },
      ];
  // A scanned pack's batch and expiry stay on the line it was added to.
  return pack ? added.map((line) => (line.id === product.id ? { ...line, packs: [...(line.packs ?? []), pack] } : line)) : added;
}

/** A line at a new quantity; it never keeps more scanned packs than pieces. */
export function withQuantity(line: OrderLine, quantity: number): OrderLine {
  const { packs, ...rest } = line;
  const kept = (packs ?? []).slice(0, Math.max(0, Math.floor(quantity)));
  return { ...rest, quantity, ...(kept.length > 0 ? { packs: kept } : {}) };
}

/** Changes a line's quantity by `delta`; a line that reaches zero is removed. */
export function changeQuantity(lines: readonly OrderLine[], id: string, delta: number): OrderLine[] {
  return lines
    .map((line) => (line.id === id ? withQuantity(line, line.quantity + delta) : line))
    .filter((line) => line.quantity > 0);
}

/** Everything besides the items that changes what an order costs. */
export interface OrderPricing {
  /** The customer's discount in use on the order, as a percentage. */
  cardPercent?: number;
  /** The discount the cashier put on the order. */
  discount?: OrderDiscount | undefined;
  /** The company's offers; only active ones apply. */
  promotions?: readonly Promotion[];
  /** The group an item belongs to, for offers on a group. */
  categoryOf?: (productId: string) => string | undefined;
  /** The branch's tax rate. Left out or 0 means no tax is charged. */
  taxPercent?: number;
  /** Fallback for older products without their own VAT-inclusive choice. */
  taxIncluded?: boolean;
  /** The product's own Include VAT choice; it overrides the branch fallback. */
  taxIncludedOf?: (productId: string) => boolean | undefined;
}

/** Whether an offer's scope covers an item, by its id and group. */
export function offerCovers(scope: PromotionScope, productId: string, category: string | undefined): boolean {
  if (scope.type === "all") return true;
  if (scope.type === "category") return category !== undefined && scope.category === category;
  return scope.productId === productId;
}

/** What one offer takes off one line, in cents. */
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

/** Tax added on top of the amount left after all offers and discounts. */
export function addedTax(discountedTotal: number, percent: number): number {
  if (!(percent > 0)) return 0;
  return Math.round((toCents(discountedTotal) * percent) / 100) / 100;
}

/** The tax already inside a price that includes it: the part of the amount the rate accounts for. */
export function containedTax(discountedTotal: number, percent: number): number {
  if (!(percent > 0)) return 0;
  return Math.round((toCents(discountedTotal) * percent) / (100 + percent)) / 100;
}

/**
 * Totals of an order. Offers come off first: each item gets the one offer that saves most on it,
 * then the best amount-off-the-order offer the subtotal has reached. The cashier's discount and
 * the customer's card discount are then both worked out on what is left. Tax comes last: each
 * product's Include VAT choice decides whether VAT is contained in its price or added on top.
 * The amount before tax never goes below zero.
 */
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
  const lineOffers: { lineId: string; id: string; name: string; cents: number }[] = [];
  for (const line of lines) {
    const category = pricing.categoryOf?.(line.id);
    let best: { promotion: Promotion; cents: number } | null = null;
    for (const promotion of active) {
      const cents = lineSavingCents(promotion.rule, line, category);
      if (cents > (best?.cents ?? 0)) best = { promotion, cents };
    }
    if (best) {
      save(best.promotion, best.cents);
      lineOffers.push({ lineId: line.id, id: best.promotion.id, name: best.promotion.name, cents: best.cents });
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

  // Split the amount left after discounts between VAT-inclusive and VAT-on-top products. Item
  // offers are already reflected in each line's weight; order discounts follow those weights.
  const included = lines.map(
    (line) => pricing.taxIncludedOf?.(line.id) ?? line.taxIncluded ?? pricing.taxIncluded ?? false,
  );
  const allIncluded = included.every(Boolean);
  const someIncluded = included.some(Boolean);
  let includedCents = allIncluded ? discountedCents : 0;
  if (someIncluded && !allIncluded) {
    const itemOffers = new Map(lineOffers.map((offer) => [offer.lineId, offer.cents]));
    const weights = lines.map(
      (line) => toCents(line.unitPrice) * line.quantity - (itemOffers.get(line.id) ?? 0),
    );
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const includedWeight = weights.reduce((sum, weight, index) => sum + (included[index] ? weight : 0), 0);
    includedCents = totalWeight > 0 ? Math.round((discountedCents * includedWeight) / totalWeight) : 0;
  }
  const excludedCents = discountedCents - includedCents;
  const containedTaxCents = Math.round((includedCents * taxPercent) / (100 + taxPercent));
  const addedTaxCents = Math.round((excludedCents * taxPercent) / 100);
  const taxCents = containedTaxCents + addedTaxCents;
  const totalCents = discountedCents + addedTaxCents;
  const offers = [...saved.values()].map((entry) => ({ id: entry.id, name: entry.name, amount: entry.cents / 100 }));
  return {
    subtotal: subtotalCents / 100,
    /** What each offer took off, by offer. */
    offers,
    /** The offer that came off each item, for items that got one. */
    lineOffers: lineOffers.map(({ cents, ...offer }) => ({ ...offer, amount: cents / 100 })),
    /** The amount-off-the-order offer in use, if any. */
    orderOffer: orderOffer
      ? { id: orderOffer.promotion.id, name: orderOffer.promotion.name, amount: orderOffer.cents / 100 }
      : null,
    /** The cashier's discount, as an amount. */
    manualDiscount: manualCents / 100,
    /** The customer's card discount. */
    discountPercent: cardPercent,
    discount: cardCents / 100,
    /** The amount left after every offer and discount: before tax is added, or the net total
     *  itself when the branch's prices already contain the tax. */
    discountedTotal: discountedCents / 100,
    /** The branch's tax: added on top of the discounted amount, or the part of it when the
     *  branch's prices already contain the tax. */
    taxPercent,
    tax: taxCents / 100,
    total: totalCents / 100,
    itemCount,
  };
}

/**
 * Units of a product still free to add: its stock minus what is already on the order. Null when
 * stock is not tracked. Goes below zero only when selling negative stock is allowed.
 */
export function stockLeft(product: Product, inOrder: number, allowNegative = false): number | null {
  if (product.stock === undefined) return null;
  const left = product.stock - inOrder;
  return allowNegative ? left : Math.max(0, left);
}

/**
 * A product can be added while some of its stock is left, or always when selling negative stock
 * is allowed; untracked stock never blocks.
 */
export function canAddProduct(product: Product, inOrder: number, allowNegative = false): boolean {
  return allowNegative || stockLeft(product, inOrder) !== 0;
}
