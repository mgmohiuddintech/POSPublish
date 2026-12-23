import type {
  CurrencyCode,
  CustomerCardInfo,
  HeldOrder,
  OrderCustomer,
  OrderDraft,
  Product,
  Promotion,
  SystemSettings,
} from "@/integrations/beanz/types";
import type { OrderPricing } from "@/pos/order";
import { formatMoney } from "@/pos/settings";

/** The active cart. Held orders carry the whole of it, so anything added here is held too. */
export type Cart = OrderDraft;

export const WALK_IN_LABEL = "Walk-in Customer";
export const NO_CUSTOMER: OrderCustomer = { mobile: "", name: "" };

/** The customer's card discount as a percentage from 0 to 100; 0 when there is none. */
export function discountPercentOf(customer: OrderCustomer): number {
  const percent = customer.discountPercent ?? 0;
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
}

export function cleanCustomer(customer: OrderCustomer): OrderCustomer {
  const discountPercent = discountPercentOf(customer);
  return {
    mobile: customer.mobile.trim(),
    name: customer.name.trim(),
    ...(discountPercent > 0 ? { discountPercent } : {}),
    ...(customer.card ? { card: customer.card } : {}),
    ...(customer.takeaway ? { takeaway: true } : customer.table?.trim() ? { table: customer.table.trim() } : {}),
  };
}

/** The card's account details as short lines: level, points, balance. Only what the card has. */
export function cardSummary(card: CustomerCardInfo | undefined, currency: CurrencyCode): string[] {
  if (!card) return [];
  const lines: string[] = [];
  if (card.membershipLevel?.trim()) lines.push(`${card.membershipLevel.trim()} member`);
  if (card.loyaltyPoints !== undefined) lines.push(`${card.loyaltyPoints.toLocaleString("en-US")} points`);
  if (card.prepaidBalance !== undefined) lines.push(`Balance ${formatMoney(card.prepaidBalance, currency)}`);
  return lines;
}

export function emptyCart(customer: OrderCustomer = NO_CUSTOMER): Cart {
  return { customer: cleanCustomer(customer), lines: [] };
}

/** What prices a cart: its customer discount (when pressed), the cashier's discount and the company's offers. */
export function cartPricing(
  cart: OrderDraft,
  promotions: readonly Promotion[] = [],
  products: readonly Product[] = [],
): OrderPricing {
  const categories = new Map(products.map((product) => [product.id, product.category]));
  return {
    // The customer's discount comes off only once the cashier has pressed Customer Discount.
    cardPercent: cart.customerDiscountApplied ? discountPercentOf(cart.customer) : 0,
    discount: cart.discount,
    promotions,
    categoryOf: (productId) => categories.get(productId),
  };
}

/** The pricing a branch sells an order at: its offers, its discounts and its own tax rule. */
export function branchPricing(
  cart: OrderDraft,
  promotions: readonly Promotion[],
  products: readonly Product[],
  settings: SystemSettings,
): OrderPricing {
  const includedByProduct = new Map(products.map((product) => [product.id, product.isIncludeVat]));
  return {
    ...cartPricing(cart, promotions, products),
    taxPercent: settings.taxPercent,
    taxIncluded: settings.taxIncludedInPrices,
    taxIncludedOf: (productId) => includedByProduct.get(productId),
  };
}

/** The name shown on an order: the customer's name, or Walk-in Customer when none was given. */
export function customerLabel(customer: OrderCustomer): string {
  return customer.name.trim() || WALK_IN_LABEL;
}

/** Hold Order needs at least one item; the same test decides whether a cart must be dealt with first. */
export function hasItems(cart: Cart): boolean {
  return cart.lines.length > 0;
}

/**
 * Adding the first item asks for customer details when the order is empty, has no mobile number
 * and the cashier has not already been asked for this order. Once an item is on it, never.
 */
export function shouldAskCustomer(cart: Cart, alreadyAsked: boolean): boolean {
  return !alreadyAsked && cart.lines.length === 0 && cart.customer.mobile.trim() === "";
}

const digits = (value: string) => value.replace(/\D/g, "");

/** Matches the order reference, the customer name (or Walk-in Customer) and the mobile number. */
export function searchHeldOrders(orders: readonly HeldOrder[], query: string): HeldOrder[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...orders];
  const qDigits = digits(q);
  return orders.filter(
    (order) =>
      order.reference.toLowerCase().includes(q) ||
      customerLabel(order.customer).toLowerCase().includes(q) ||
      order.customer.mobile.toLowerCase().includes(q) ||
      (qDigits.length > 0 && digits(order.customer.mobile).includes(qDigits)),
  );
}
