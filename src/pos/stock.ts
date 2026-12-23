import type { StockInRule, StockTransactionType, UserRole } from "@/integrations/beanz/types";

/** Why stock is being removed. "Other" needs a note that says what happened. */
export const STOCK_OUT_REASONS = ["Wastage", "Expired", "Damaged", "Staff meal", "Other"] as const;

export const STOCK_TYPE_LABELS: Record<StockTransactionType, string> = {
  stock_in: "Stock In",
  stock_out: "Stock Out",
};

/** Only the company's admin may open Stock or change stock. */
export function canManageStock(role: UserRole | null | undefined): boolean {
  return role === "admin";
}

/** A typed quantity as a number above zero, or null when it is not one. */
export function parseQuantity(text: string, options: { whole?: boolean } = {}): number | null {
  const trimmed = text.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!(value > 0)) return null;
  if (options.whole && !Number.isInteger(value)) return null;
  return value;
}

/** Units a stock-in adds: the amount made times the matrix value, in whole units. */
export function stockInIncrease(rule: StockInRule | undefined, quantity: number): number {
  if (!rule || !(quantity > 0)) return 0;
  return Math.floor(quantity * rule.stockPerUnit + 1e-9);
}

/** What is wrong with a stock-out, or null when it can be sent. */
export function stockOutProblem(input: {
  quantity: number | null;
  reason: string;
  note: string;
  stock: number | undefined;
}): string | null {
  if (input.quantity === null) return "Enter how many to remove, as a whole number above zero.";
  if (input.stock !== undefined && input.quantity > input.stock) {
    return input.stock > 0
      ? `Only ${input.stock} in stock. You can't remove more than that.`
      : "This item has no stock to remove.";
  }
  if (!input.reason.trim()) return "Choose a reason.";
  if (input.reason === "Other" && !input.note.trim()) return "Write the reason in the note.";
  return null;
}
