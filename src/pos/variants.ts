// Items sold as one button with choices (variants), such as English Tea in M and L.
// Copied in expo/lib/pos/variants.ts; change both together.
//
// Every choice is an item of its own with its own price, code and stock. Choices of one group that name the
// same shared item ("variant of") are shown on the till as one button; tapping it lists the choices.

export const VARIANT_NAME_MAX = 60;
export const VARIANT_ITEM_MAX = 200;

export interface Choice {
  id: string;
  name: string;
  nameAr?: string;
  category: string;
  price: number;
  /** The shared item this is one choice of; empty or left out for an item sold on its own. */
  variantItem?: string;
  variantItemAr?: string;
  /** What the choice is called, such as L or Hot. */
  variantName?: string;
}

/** One button of the till's menu. */
export interface MenuTile<T> {
  key: string;
  name: string;
  nameAr: string;
  /** In menu order; one entry for an item sold on its own. */
  choices: T[];
}

const shared = (item: Choice) => item.variantItem?.trim() ?? "";

/**
 * The menu's buttons, in menu order: the choices of one shared item in one group become one button at the place
 * of the first of them. A shared item with a single choice is shown as that item itself.
 * An item with no variant fields whose name is the shared item's name joins as a choice too.
 */
export function menuTiles<T extends Choice>(items: readonly T[]): MenuTile<T>[] {
  const tiles: MenuTile<T>[] = [];
  const byKey = new Map<string, MenuTile<T>>();
  const keyOf = (category: string, name: string) => `variant:${category}\n${name.trim().toLowerCase()}`;
  const sharedKeys = new Set(items.filter(shared).map((item) => keyOf(item.category, shared(item))));
  for (const item of items) {
    // An item sold on its own that carries the shared item's very name is one more choice of it.
    const name = shared(item) || (sharedKeys.has(keyOf(item.category, item.name)) ? item.name.trim() : "");
    const key = name ? keyOf(item.category, name) : item.id;
    const tile = byKey.get(key);
    if (tile) tile.choices.push(item);
    else {
      const made = { key, name: name || item.name, nameAr: (name ? item.variantItemAr : item.nameAr)?.trim() ?? "", choices: [item] };
      byKey.set(key, made);
      tiles.push(made);
    }
  }
  return tiles.map((tile) => {
    const only = tile.choices[0];
    return tile.choices.length === 1 && only ? { ...tile, key: only.id, name: only.name, nameAr: only.nameAr?.trim() ?? "" } : tile;
  });
}

/** True when tapping the button asks which choice. */
export function hasChoices<T>(tile: MenuTile<T>): boolean {
  return tile.choices.length > 1;
}

/** The lowest price among the button's choices, shown as "From". */
export function fromPrice(tile: MenuTile<{ price: number }>): number {
  return tile.choices.reduce((lowest, item) => Math.min(lowest, item.price), Number.POSITIVE_INFINITY);
}

/** What a choice is called in the list of choices: its variant name, or its own name when it has none. */
export function choiceLabel(item: Choice): string {
  return item.variantName?.trim() || item.name;
}

/** True when every typed word is in the button's name or in one of its choices' names. */
export function tileMatches(tile: MenuTile<Choice & { code?: string }>, search: string): boolean {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const all = [tile.name, tile.nameAr, ...tile.choices.flatMap((item) => [item.name, item.nameAr ?? "", item.code ?? ""])].join(" ").toLowerCase();
  return words.every((word) => all.includes(word));
}

/** What stops an item's variant fields from being saved; null when they can be. Both are filled in, or neither. */
export function variantProblem(variantItem: string | undefined, variantName: string | undefined): string | null {
  const item = variantItem?.trim() ?? "";
  const name = variantName?.trim() ?? "";
  if (!item && !name) return null;
  if (!item) return "Enter the item this is a variant of, such as English Tea.";
  if (!name) return "Enter the variant's name, such as L or Hot.";
  if (item.length > VARIANT_ITEM_MAX) return "Use a shorter name for the item this is a variant of.";
  if (name.length > VARIANT_NAME_MAX) return "Use a shorter variant name.";
  return null;
}

/** What every item's first variant is called until the admin renames it. */
export const REGULAR_VARIANT = "Regular";
export const VARIANTS_MAX = 20;

/** The item an entry belongs to: its shared item, or the entry itself when it is sold on its own. */
export function sharedItemName(item: { name: string; variantItem?: string }): string {
  return item.variantItem?.trim() || item.name.trim();
}

/** What an entry's variant is called; an entry with none is the item's Regular variant. */
export function variantLabel(item: { variantName?: string }): string {
  return item.variantName?.trim() || REGULAR_VARIANT;
}

/** The name a variant is sold and printed by: the item alone for a lone Regular, otherwise the item with the variant. */
export function variantFullName(item: string, variant: string, count: number): string {
  const name = variant.trim();
  return count === 1 && name.toLowerCase() === REGULAR_VARIANT.toLowerCase() ? item.trim() : `${item.trim()} ${name}`;
}

export interface VariantEntry {
  name: string;
  price: number;
  /** The open branch's count; null for a variant whose stock is not counted. */
  stock: number | null;
}

/** What stops an item's list of variants from being saved; null when it can be. An item has at least one. */
export function variantsProblem(variants: readonly VariantEntry[]): string | null {
  if (variants.length === 0) return "An item needs at least one variant.";
  if (variants.length > VARIANTS_MAX) return `An item can have up to ${VARIANTS_MAX} variants.`;
  const seen = new Set<string>();
  for (const variant of variants) {
    const name = variant.name.trim();
    if (!name) return "Enter a name for every variant, such as Regular or Large.";
    if (name.length > VARIANT_NAME_MAX) return "Use a shorter variant name.";
    if (seen.has(name.toLowerCase())) return `Two variants are called ${name}. Give each its own name.`;
    seen.add(name.toLowerCase());
    if (!Number.isFinite(variant.price) || variant.price < 0) return `Enter the price of ${name} as a number from 0.`;
    if (variant.stock !== null && (!Number.isInteger(variant.stock) || variant.stock < 0)) {
      return `Enter the stock of ${name} as a whole number from 0, or leave it empty when it is not counted.`;
    }
  }
  return null;
}
