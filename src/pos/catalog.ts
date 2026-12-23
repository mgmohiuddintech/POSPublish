import type { CatalogRecord, ItemSave } from "@/integrations/beanz/types";
import { promotionProblem } from "@/pos/promotions";
import { variantFullName, variantProblem, variantsProblem } from "@/pos/variants";

export const CATALOG_KIND_LABELS: Record<CatalogRecord["kind"], string> = {
  group: "Group",
  item: "Item",
  discount: "Discount",
  offer: "Offer",
  table: "Table",
  customer: "Customer",
  platform: "Platform",
};

const amount = (value: number) => Number.isFinite(value) && value >= 0;

/** What stops a group, item, discount, offer, table or customer from being saved; null when it can be. */
export function catalogRecordProblem(record: CatalogRecord): string | null {
  if (!record.name.trim()) return "Enter a name.";
  if (record.name.trim().length > 200) return "Use a shorter name.";
  switch (record.kind) {
    case "group":
    case "table":
    case "platform":
      return Number.isInteger(record.sortOrder) ? null : "Enter the order as a whole number.";
    case "item":
      if (!record.groupId) return "Choose the group this item belongs to.";
      if (!amount(record.price)) return "Enter the price as a number from 0.";
      if (!record.stockUnit.trim()) return "Enter the Stock In unit, such as Piece or Litre.";
      if (!(record.stockPerUnit > 0)) return "Enter how many pieces one unit adds, above zero.";
      if (!Number.isInteger(record.sortOrder)) return "Enter the order as a whole number.";
      return variantProblem(record.variantItem, record.variantName);
    case "discount":
      if (!(record.value > 0)) return "Enter the discount as a number above zero.";
      if (record.type === "percent" && record.value > 100) return "A percentage can't be above 100.";
      return null;
    case "offer":
      return promotionProblem({ name: record.name, rule: record.rule });
    case "customer":
      if (!(record.discountPercent >= 0 && record.discountPercent <= 100)) {
        return "Enter the customer's discount from 0 to 100.";
      }
      if (!Number.isInteger(record.loyaltyPoints) || record.loyaltyPoints < 0) {
        return "Enter loyalty points as a whole number from 0.";
      }
      return amount(record.prepaidBalance) ? null : "Enter the prepaid balance as a number from 0.";
  }
}

/** What stops an item with its variants from being saved; null when it can be. */
export function itemSaveProblem(input: ItemSave): string | null {
  const { item, variants } = input;
  const shared = catalogRecordProblem({ kind: "item", id: null, ...item, code: "", price: 0, trackStock: true });
  if (shared) return shared;
  const found = variantsProblem(variants);
  if (found) return found;
  if (variants.some((variant) => variantFullName(item.name, variant.name, variants.length).length > 200)) return "Use a shorter name.";
  if (variants.some((variant) => variant.code.trim().length > 60)) return "Use a shorter code.";
  const kept = variants.flatMap((variant) => (variant.id ? [variant.id] : []));
  return new Set([...kept, ...input.removed]).size === kept.length + input.removed.length ? null : "A variant is listed twice. Close this and try again.";
}

/**
 * What Continue in Customer Details does with a mobile number: a customer who exists is used as saved, a new number
 * with a name is saved as a customer, and a new number without a name asks for the name.
 */
export function customerStep(existingName: string | null, typedName: string): "use" | "save" | "ask" {
  if (existingName !== null) return "use";
  return typedName.trim() ? "save" : "ask";
}

/** True when every typed word is found in one of the texts; an empty search matches everything. */
export function matchesSearch(search: string, ...texts: (string | undefined)[]): boolean {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const all = texts.filter(Boolean).join(" ").toLowerCase();
  return words.every((word) => all.includes(word));
}

export interface GroupSection<T> {
  /** The group's id; empty for items whose group no longer exists. */
  id: string;
  name: string;
  active: boolean;
  rows: T[];
}

/**
 * The Menu screen's items under their groups, in the groups' own order. Items of a removed group come last
 * under "No group". With `hideEmpty` (while searching) a group with no item left is not shown.
 */
export function itemsUnderGroups<T extends { groupId?: string }>(
  groups: readonly { id: string; name: string; active: boolean }[],
  rows: readonly T[],
  hideEmpty = false,
): GroupSection<T>[] {
  const known = new Set(groups.map((group) => group.id));
  const sections: GroupSection<T>[] = groups.map((group) => ({
    id: group.id,
    name: group.name,
    active: group.active,
    rows: rows.filter((row) => row.groupId === group.id),
  }));
  const lost = rows.filter((row) => !row.groupId || !known.has(row.groupId));
  if (lost.length > 0) sections.push({ id: "", name: "No group", active: true, rows: lost });
  return hideEmpty ? sections.filter((section) => section.rows.length > 0) : sections;
}
