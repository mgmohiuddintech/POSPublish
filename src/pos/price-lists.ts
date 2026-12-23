/**
 * Price list rules. Every company has one Default Price List holding all its items at their own
 * price; the admin adds lists of their own and gives a branch one of them as its Primary Price
 * List. `branchPrice` is the only place that decides which price a branch charges.
 */
export const DEFAULT_PRICE_LIST_NAME = "Default Price List";
export const PRICE_LIST_NAME_MAX = 80;
export const PRICE_MAX = 9_999_999;
/** How many items of a list the admin screen shows at once; the rest is reached by searching. */
export const PRICE_LIST_PAGE = 100;

/** Which items go into a price list: all of them, one group, or one item. */
export type PriceListChoice = { kind: "all" } | { kind: "group"; groupId: string } | { kind: "item"; productId: string };

/** The branch's Primary Price List wins; an item it does not hold is sold at its Default price. */
export function branchPrice(defaultPrice: number, primaryPrice: number | null | undefined): number {
  return typeof primaryPrice === "number" && Number.isFinite(primaryPrice) && primaryPrice >= 0 ? primaryPrice : defaultPrice;
}

/** The menu as one branch sells it. */
export function withBranchPrices<T extends { id: string; price: number }>(items: readonly T[], primary: ReadonlyMap<string, number>): T[] {
  return items.map((item) => {
    const price = branchPrice(item.price, primary.get(item.id));
    return price === item.price ? item : { ...item, price };
  });
}

export function priceListNameProblem(name: string, lists: readonly { id: string; name: string }[], id?: string): string | null {
  const wanted = name.trim();
  if (!wanted) return "Enter a name for the price list.";
  if (wanted.length > PRICE_LIST_NAME_MAX) return `Use ${PRICE_LIST_NAME_MAX} characters or fewer.`;
  if (lists.some((list) => list.id !== id && list.name.trim().toLowerCase() === wanted.toLowerCase())) {
    return "A price list with that name already exists.";
  }
  return null;
}

export function priceProblem(price: number): string | null {
  if (!Number.isFinite(price) || price < 0) return "Enter a price of 0 or more.";
  if (price > PRICE_MAX) return "That price is too high.";
  return null;
}

/** What the admin typed as a price, to two decimals; null when it is not a usable price. */
export function typedPrice(text: string): number | null {
  const value = text.trim();
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const price = Math.round(Number(value) * 100) / 100;
  return priceProblem(price) ? null : price;
}
