import { allRows } from "./all-rows";
import type { posAdmin } from "./supabase-admin.server";

type PosClient = ReturnType<typeof posAdmin>;

/**
 * The prices of a branch's Primary Price List, by item. Empty when the branch has none, so every
 * item is then sold at its Default price. `productIds` narrows the read to one order's items.
 */
export async function primaryPrices(db: PosClient, branchId: string, productIds?: string[]): Promise<Map<string, number>> {
  const chosen = await db.from("branch_price_lists").select("price_list_id").eq("branch_id", branchId).maybeSingle();
  if (chosen.error) throw new Error("server");
  if (!chosen.data) return new Map();
  const listId = chosen.data.price_list_id;
  const found = productIds
    ? await db.from("price_list_items").select("product_id, price").eq("price_list_id", listId).in("product_id", productIds)
    : await allRows((from, to) => db.from("price_list_items").select("product_id, price").eq("price_list_id", listId).order("product_id").range(from, to));
  if (found.error || !found.data) throw new Error("server");
  return new Map(found.data.map((row) => [row.product_id, Number(row.price)]));
}
