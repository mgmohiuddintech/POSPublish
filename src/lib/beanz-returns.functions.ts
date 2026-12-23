import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const KINDS = ["forbidden", "shift_not_open", "shift_not_allowed", "sale_not_found", "return_too_much", "return_changed"] as const;

function failureKind(error: unknown): (typeof KINDS)[number] | "server" {
  const message = error instanceof Error ? error.message : "";
  return KINDS.find((kind) => kind === message) ?? "server";
}

const id = z.string().uuid();
const scope = { companyId: id, branchId: id };
const returnSchema = z.object({
  saleId: id,
  lines: z.array(z.object({ lineId: id, quantity: z.number().positive().max(1_000_000) })).min(1).max(500),
  reason: z.string().trim().min(1).max(100),
  note: z.string().max(300),
  expectedTotal: z.number().min(0).max(1_000_000_000),
  requestId: id,
});

export const findReturnableSaleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...scope, invoiceNumber: z.string().trim().min(1).max(40) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { findReturnableSale } = await import("@/integrations/beanz/supabase-returns.server");
      return { ok: true as const, data: await findReturnableSale(context.supabase, context.userId, data.companyId, data.branchId, data.invoiceNumber) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const recordReturnFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...scope, input: returnSchema }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { recordReturn } = await import("@/integrations/beanz/supabase-returns.server");
      return { ok: true as const, data: await recordReturn(context.supabase, context.userId, data.companyId, data.branchId, data.input) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listReturnsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...scope, from: z.string().max(40), to: z.string().max(40), filterBranchId: id.optional() }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { listReturns } = await import("@/integrations/beanz/supabase-returns.server");
      const filter = { from: data.from, to: data.to, ...(data.filterBranchId ? { branchId: data.filterBranchId } : {}) };
      return { ok: true as const, data: await listReturns(context.supabase, context.userId, data.companyId, data.branchId, filter) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });
