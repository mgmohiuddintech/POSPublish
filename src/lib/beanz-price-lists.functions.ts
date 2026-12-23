import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PRICE_LIST_NAME_MAX, PRICE_MAX } from "@/pos/price-lists";

const id = z.string().uuid();
const KINDS = ["forbidden", "duplicate"] as const;

function failureKind(error: unknown): (typeof KINDS)[number] | "server" {
  const message = error instanceof Error ? error.message : "";
  return KINDS.find((kind) => kind === message) ?? "server";
}

const server = () => import("@/integrations/beanz/supabase-price-lists.server");

export const listPriceListsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { priceListOverview } = await server();
      return { ok: true as const, data: await priceListOverview(context.supabase, context.userId, data.companyId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const savePriceListFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, id: id.optional(), name: z.string().trim().min(1).max(PRICE_LIST_NAME_MAX) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { savePriceList } = await server();
      return { ok: true as const, data: await savePriceList(context.supabase, context.userId, data.companyId, { id: data.id, name: data.name }) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const deletePriceListFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, listId: id }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { deletePriceList } = await server();
      await deletePriceList(context.supabase, context.userId, data.companyId, data.listId);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listPriceListItemsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, listId: id, search: z.string().max(100), groupId: id.optional() }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { priceListItems } = await server();
      return { ok: true as const, data: await priceListItems(context.supabase, context.userId, data.companyId, data.listId, { search: data.search, groupId: data.groupId }) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

const choice = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("group"), groupId: id }),
  z.object({ kind: z.literal("item"), productId: id }),
]);

export const addPriceListItemsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, listId: id, choice }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { addPriceListItems } = await server();
      return { ok: true as const, data: await addPriceListItems(context.supabase, context.userId, data.companyId, data.listId, data.choice) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const setPriceListPriceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, listId: id, productId: id, price: z.number().min(0).max(PRICE_MAX) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { setPriceListPrice } = await server();
      await setPriceListPrice(context.supabase, context.userId, data.companyId, data.listId, data.productId, data.price);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const removePriceListItemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, listId: id, productId: id }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { removePriceListItem } = await server();
      await removePriceListItem(context.supabase, context.userId, data.companyId, data.listId, data.productId);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const setBranchPriceListFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, branchId: id, listId: id.nullable() }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { setBranchPriceList } = await server();
      await setBranchPriceList(context.supabase, context.userId, data.companyId, data.branchId, data.listId);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });
