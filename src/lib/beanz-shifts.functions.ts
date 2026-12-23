import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SHIFT_CASH_MAX, SHIFT_NOTE_MAX } from "@/pos/shifts";

const KINDS = ["forbidden", "shift_not_open", "held_orders_open", "shift_not_allowed", "invalid_code", "authenticator_not_set", "handover_waiting", "handover_unconfirmed", "web_sale_off"] as const;
function failureKind(error: unknown): (typeof KINDS)[number] | "server" {
  const message = error instanceof Error ? error.message : "";
  return KINDS.find((kind) => kind === message) ?? "server";
}

const scope = { companyId: z.string().uuid(), branchId: z.string().uuid() };
const cash = z.number().min(0).max(SHIFT_CASH_MAX);

export const getShiftFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object(scope).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { currentShift } = await import("@/integrations/beanz/supabase-shifts.server");
      return {
        ok: true as const,
        data: await currentShift(context.supabase, context.userId, data.companyId, data.branchId),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const openShiftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...scope, openingCash: cash }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { requireWebSale } = await import("@/integrations/beanz/supabase-system.server");
      await requireWebSale();
      const { openShift } = await import("@/integrations/beanz/supabase-shifts.server");
      return {
        ok: true as const,
        data: await openShift(
          context.supabase,
          context.userId,
          data.companyId,
          data.branchId,
          data.openingCash,
        ),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const closeShiftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ ...scope, countedCash: cash, note: z.string().max(SHIFT_NOTE_MAX) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const { closeShift } = await import("@/integrations/beanz/supabase-shifts.server");
      const shift = await closeShift(
        context.supabase,
        context.userId,
        data.companyId,
        data.branchId,
        { countedCash: data.countedCash, note: data.note },
      );
      return { ok: true as const, data: shift };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listShiftsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        ...scope,
        from: z.string().datetime({ offset: true }),
        to: z.string().datetime({ offset: true }),
        onlyBranchId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const { listShifts } = await import("@/integrations/beanz/supabase-shifts.server");
      return {
        ok: true as const,
        data: await listShifts(
          context.supabase,
          context.userId,
          data.companyId,
          data.branchId,
          data,
        ),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

/** Whether the signed-in user may collect shift cash in the company, and whether their code is set up. */
export const collectionCodeFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { authenticatorState } = await import("@/integrations/beanz/supabase-shifts.server");
      return { ok: true as const, data: await authenticatorState(context.supabase, context.userId, data.companyId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

const codeTarget = { companyId: z.string().uuid(), userId: z.string().uuid() };

/** A new cash collection key for an admin or manager: their own, or as the company's admin anyone's. */
export const startCollectionCodeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object(codeTarget).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { startAuthenticator } = await import("@/integrations/beanz/supabase-shifts.server");
      return {
        ok: true as const,
        data: await startAuthenticator(context.supabase, context.userId, data.companyId, data.userId),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const confirmCollectionCodeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...codeTarget, code: z.string().trim().regex(/^\d{6}$/) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { confirmAuthenticator } = await import("@/integrations/beanz/supabase-shifts.server");
      await confirmAuthenticator(context.supabase, context.userId, data.companyId, data.userId, data.code);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

/** For an admin or manager: the branches they may see that have a shift open right now. */
export const openShiftsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { openShifts } = await import("@/integrations/beanz/supabase-shifts.server");
      return { ok: true as const, data: await openShifts(context.supabase, context.userId, data.companyId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

const forceTarget = { ...scope, shiftId: z.string().uuid() };

/** For an admin or manager: who the cash of another cashier's open shift may go to. */
export const forceShiftPeopleFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object(forceTarget).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { shiftPeople } = await import("@/integrations/beanz/supabase-shifts.server");
      return {
        ok: true as const,
        data: await shiftPeople(context.supabase, context.userId, data.companyId, data.branchId, data.shiftId),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

/** An admin or manager closes a shift its cashier left open. */
export const forceCloseShiftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        ...forceTarget,
        countedCash: cash,
        note: z.string().max(SHIFT_NOTE_MAX),
        handover: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("collected"), userId: z.string().uuid(), code: z.string().trim().regex(/^\d{6}$/) }),
          z.object({ kind: z.literal("transferred"), userId: z.string().uuid() }),
        ]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const { forceCloseShift } = await import("@/integrations/beanz/supabase-shifts.server");
      return {
        ok: true as const,
        data: await forceCloseShift(context.supabase, context.userId, data.companyId, data.branchId, data.shiftId, {
          countedCash: data.countedCash,
          note: data.note,
          handover: data.handover,
        }),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });
