import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { PRICE_LIST_PAGE, priceListNameProblem, priceProblem, type PriceListChoice } from "@/pos/price-lists";

import { posAdmin, requireScreen } from "./supabase-admin.server";
import type { PriceList, PriceListOverview, PriceListPage } from "./types";

type CallerClient = SupabaseClient<Database>;

/** Every call here is the Price Lists screen's: the caller must be allowed to open it in this company. */
const allowed = (caller: CallerClient, userId: string, companyId: string) => requireScreen(caller, userId, companyId, "priceLists");

async function companyLists(companyId: string): Promise<PriceList[]> {
  const db = posAdmin();
  const [lists, counts] = await Promise.all([
    db.from("price_lists").select("id, name, is_default").eq("company_id", companyId).order("is_default", { ascending: false }).order("name"),
    db.rpc("price_list_counts", { p_company_id: companyId }),
  ]);
  if (lists.error || counts.error) throw new Error("server");
  const items = new Map(counts.data.map((row) => [row.price_list_id, Number(row.items)]));
  return lists.data.map((row) => ({ id: row.id, name: row.name, isDefault: row.is_default, items: items.get(row.id) ?? 0 }));
}

async function ownList(companyId: string, listId: string) {
  const { data, error } = await posAdmin().from("price_lists").select("id, name, is_default").eq("id", listId).eq("company_id", companyId).maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
  return data;
}

export async function priceListOverview(caller: CallerClient, userId: string, companyId: string): Promise<PriceListOverview> {
  await allowed(caller, userId, companyId);
  const db = posAdmin();
  const [lists, branches, chosen, groups] = await Promise.all([
    companyLists(companyId),
    db.from("branches").select("id, name").eq("company_id", companyId).eq("active", true).order("name"),
    db.from("branch_price_lists").select("branch_id, price_list_id").eq("company_id", companyId),
    db.from("product_groups").select("id, name").eq("company_id", companyId).eq("active", true).order("sort_order").order("name"),
  ]);
  if (branches.error || chosen.error || groups.error) throw new Error("server");
  const primary = new Map(chosen.data.map((row) => [row.branch_id, row.price_list_id]));
  return {
    lists,
    branches: branches.data.map((row) => ({ branchId: row.id, branchName: row.name, priceListId: primary.get(row.id) ?? null })),
    groups: groups.data.map((row) => ({ id: row.id, name: row.name })),
  };
}

export async function savePriceList(caller: CallerClient, userId: string, companyId: string, input: { id?: string | undefined; name: string }): Promise<PriceList> {
  await allowed(caller, userId, companyId);
  const lists = await companyLists(companyId);
  if (priceListNameProblem(input.name, lists, input.id)) throw new Error("duplicate");
  const name = input.name.trim();
  const db = posAdmin();
  if (input.id) {
    const list = await ownList(companyId, input.id);
    if (list.is_default) throw new Error("forbidden");
  }
  const { data, error } = input.id
    ? await db.from("price_lists").update({ name }).eq("id", input.id).eq("company_id", companyId).select("id, name, is_default").maybeSingle()
    : await db.from("price_lists").insert({ company_id: companyId, name, is_default: false }).select("id, name, is_default").maybeSingle();
  if (error?.code === "23505") throw new Error("duplicate");
  if (error || !data) throw new Error("server");
  return { id: data.id, name: data.name, isDefault: data.is_default, items: lists.find((list) => list.id === data.id)?.items ?? 0 };
}

export async function deletePriceList(caller: CallerClient, userId: string, companyId: string, listId: string): Promise<void> {
  await allowed(caller, userId, companyId);
  const list = await ownList(companyId, listId);
  if (list.is_default) throw new Error("forbidden");
  const { error } = await posAdmin().from("price_lists").delete().eq("id", listId).eq("company_id", companyId);
  if (error) throw new Error("server");
}

export async function priceListItems(
  caller: CallerClient,
  userId: string,
  companyId: string,
  listId: string,
  filter: { search: string; groupId?: string | undefined },
): Promise<PriceListPage> {
  await allowed(caller, userId, companyId);
  const { data, error } = await posAdmin().rpc("price_list_page", {
    p_company_id: companyId,
    p_list_id: listId,
    // % and _ are wildcards in the search; a typed one is looked for as itself.
    p_search: filter.search.trim().replace(/[\\%_]/g, (mark) => `\\${mark}`),
    p_group_id: filter.groupId ?? null,
    p_limit: PRICE_LIST_PAGE,
  });
  if (error) throw new Error("server");
  return {
    total: Number(data[0]?.total ?? 0),
    items: data.map((row) => ({
      productId: row.product_id,
      name: row.name,
      code: row.code ?? "",
      group: row.group_name,
      defaultPrice: Number(row.default_price),
      price: Number(row.price),
    })),
  };
}

export async function addPriceListItems(caller: CallerClient, userId: string, companyId: string, listId: string, choice: PriceListChoice): Promise<number> {
  await allowed(caller, userId, companyId);
  const { data, error } = await posAdmin().rpc("price_list_add_items", {
    p_company_id: companyId,
    p_list_id: listId,
    p_group_id: choice.kind === "group" ? choice.groupId : null,
    p_product_id: choice.kind === "item" ? choice.productId : null,
  });
  if (error) throw new Error(error.message.includes("forbidden") ? "forbidden" : "server");
  return Number(data);
}

export async function setPriceListPrice(caller: CallerClient, userId: string, companyId: string, listId: string, productId: string, price: number): Promise<void> {
  await allowed(caller, userId, companyId);
  if (priceProblem(price)) throw new Error("server");
  const list = await ownList(companyId, listId);
  const db = posAdmin();
  // The Default price is the item's own price; the database copies it into the Default Price List.
  const { data, error } = list.is_default
    ? await db.from("products").update({ price }).eq("id", productId).eq("company_id", companyId).select("id").maybeSingle()
    : await db.from("price_list_items").update({ price }).eq("price_list_id", listId).eq("product_id", productId).select("product_id").maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
}

export async function removePriceListItem(caller: CallerClient, userId: string, companyId: string, listId: string, productId: string): Promise<void> {
  await allowed(caller, userId, companyId);
  const list = await ownList(companyId, listId);
  if (list.is_default) throw new Error("forbidden");
  const { error } = await posAdmin().from("price_list_items").delete().eq("price_list_id", listId).eq("product_id", productId);
  if (error) throw new Error("server");
}

export async function setBranchPriceList(caller: CallerClient, userId: string, companyId: string, branchId: string, listId: string | null): Promise<void> {
  await allowed(caller, userId, companyId);
  const db = posAdmin();
  const branch = await db.from("branches").select("id").eq("id", branchId).eq("company_id", companyId).maybeSingle();
  if (branch.error) throw new Error("server");
  if (!branch.data) throw new Error("forbidden");
  if (listId === null) {
    const { error } = await db.from("branch_price_lists").delete().eq("branch_id", branchId).eq("company_id", companyId);
    if (error) throw new Error("server");
    return;
  }
  const list = await ownList(companyId, listId);
  if (list.is_default) throw new Error("forbidden");
  const { error } = await db.from("branch_price_lists").upsert({ branch_id: branchId, company_id: companyId, price_list_id: listId }, { onConflict: "branch_id" });
  if (error) throw new Error("server");
}
