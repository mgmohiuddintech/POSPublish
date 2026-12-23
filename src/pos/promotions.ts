import type {
  CurrencyCode,
  DiscountOption,
  NewPromotion,
  OrderDiscount,
  Product,
  Promotion,
  PromotionRule,
  PromotionScope,
  UserRole,
} from "@/integrations/beanz/types";
import { offerCovers } from "@/pos/order";
import { formatMoney } from "@/pos/settings";

/** Who may pick a discount for an order: every user of the company (the user chose this). */
export function canGiveDiscount(role: UserRole | null | undefined): boolean {
  return role === "admin" || role === "manager" || role === "cashier";
}

/** Existing Offers screen access stays unchanged; the list is read-only. */
export function canViewPromotions(role: UserRole | null | undefined): boolean {
  return role === "admin";
}

/** Offers are supplied by the API, never created or changed in this frontend. */
export function canManagePromotions(_role: UserRole | null | undefined): boolean {
  return false;
}

/** What a ready-made discount takes off, such as "20% off" or "SAR 5.00 off". */
export function discountOptionText(option: DiscountOption, currency: CurrencyCode): string {
  return option.type === "percent" ? `${option.value}% off` : `${formatMoney(option.value, currency)} off`;
}

/** The label of the picked discount on an order, such as "Family and Friends (20%)". */
export function discountLabel(discount: OrderDiscount): string {
  const name = discount.name.trim() || "Discount";
  return discount.type === "percent" ? `${name} (${discount.value}%)` : name;
}

/** Whether the offer is on items (shown on the items it covers), not on the whole order. */
export function isItemOffer(rule: PromotionRule): boolean {
  return rule.kind !== "amount_off_order";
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

/** The badges of the active item offers that cover one item. */
export function offerBadgesFor(product: Pick<Product, "id" | "category">, promotions: readonly Promotion[]): string[] {
  const badges: string[] = [];
  for (const promotion of promotions) {
    if (!promotion.active || promotion.rule.kind === "amount_off_order") continue;
    if (!offerCovers(promotion.rule.scope, product.id, product.category)) continue;
    const badge = offerBadge(promotion.rule);
    if (badge) badges.push(badge);
  }
  return badges;
}

const whole = (value: number) => Number.isInteger(value) && value >= 1;

/** What is wrong with a new offer, or null when it can be saved. */
export function promotionProblem(input: NewPromotion): string | null {
  if (!input.name.trim()) return "Give the offer a name.";
  const rule = input.rule;
  if (rule.kind === "amount_off_order") {
    if (!(rule.amount > 0)) return "Enter the amount off as a number above zero.";
    if (!(rule.minOrder >= 0)) return "Enter the smallest order the offer applies to.";
    if (rule.minOrder < rule.amount) return "The smallest order must be at least the amount off.";
    return null;
  }
  if (rule.kind === "percent_off" && !(rule.percent > 0 && rule.percent <= 100)) {
    return "Enter a percentage from 1 to 100.";
  }
  if (rule.kind === "buy_x_get_y" && !(whole(rule.buy) && whole(rule.free))) {
    return "Buy and free quantities must be whole numbers from 1.";
  }
  if (rule.kind === "buy_x_get_y" && rule.percentOff !== undefined && !(rule.percentOff > 0 && rule.percentOff <= 100)) {
    return "Enter a percentage from 1 to 100.";
  }
  if (rule.scope.type === "category" && !rule.scope.category) return "Choose the group the offer is for.";
  if (rule.scope.type === "product" && !rule.scope.productId) return "Choose the item the offer is for.";
  return null;
}

function scopeText(scope: PromotionScope, productName: (id: string) => string | undefined): string {
  if (scope.type === "all") return "all items";
  if (scope.type === "category") return scope.category;
  return productName(scope.productId) ?? "one item";
}

/** An offer in one line, such as "10% off Chinese" or "Buy 2 get 1 free on Peacock Water 300ml". */
export function promotionSummary(
  rule: PromotionRule,
  currency: CurrencyCode,
  productName: (id: string) => string | undefined = () => undefined,
): string {
  if (rule.kind === "percent_off") return `${rule.percent}% off ${scopeText(rule.scope, productName)}`;
  if (rule.kind === "buy_x_get_y") {
    const get = (rule.percentOff ?? 100) >= 100 ? "free" : `at ${rule.percentOff}% off`;
    return `Buy ${rule.buy} get ${rule.free} ${get} on ${scopeText(rule.scope, productName)}`;
  }
  return `${formatMoney(rule.amount, currency)} off orders of ${formatMoney(rule.minOrder, currency)} or more`;
}
