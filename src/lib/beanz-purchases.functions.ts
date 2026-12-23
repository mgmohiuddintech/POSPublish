import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PURCHASE_AMOUNT_MAX, PURCHASE_ATTACHMENT_MAX_BYTES, PURCHASE_LINES_MAX, PURCHASE_METHODS, PURCHASE_UNITS } from "@/pos/purchases";

const KINDS = ["forbidden", "purchase_invalid", "purchase_changed", "cash_box", "attachment_invalid"] as const;

function failureKind(error: unknown): (typeof KINDS)[number] | "server" {
  const message = error instanceof Error ? error.message : "";
  return KINDS.find((kind) => kind === message) ?? "server";
}

const id = z.string().uuid();
const scope = { companyId: id, branchId: id };
const amount = z.number().min(0).max(PURCHASE_AMOUNT_MAX);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const purchaseSchema = z.object({
  supplierName: z.string().trim().min(1).max(120),
  purchaseDate: day,
  discount: amount,
  taxPercent: z.number().min(0).max(100),
  /** Sent by a page loaded before each line had its own choice; a line without one takes it. */
  pricesIncludeTax: z.boolean().optional(),
  lines: z.array(z.object({ materialId: id, unit: z.enum(PURCHASE_UNITS), quantity: z.number().positive().max(1_000_000), amount: z.number().positive().max(PURCHASE_AMOUNT_MAX), taxIncluded: z.boolean().optional() })).min(1).max(PURCHASE_LINES_MAX),
  payments: z
    .array(z.object({ method: z.enum(PURCHASE_METHODS), amount: z.number().positive().max(PURCHASE_AMOUNT_MAX), reference: z.string().max(60), shiftId: id.optional() }))
    .max(20),
  expectedTotal: amount,
  requestId: id,
});

/** Zod's optional keys carry `undefined`; the rules take a payment with the key left out. */
function cleanInput({ pricesIncludeTax, ...input }: z.infer<typeof purchaseSchema>) {
  return { ...input, lines: input.lines.map((line) => ({ ...line, taxIncluded: line.taxIncluded ?? pricesIncludeTax ?? false })), payments: input.payments.map(({ shiftId, ...payment }) => ({ ...payment, ...(shiftId ? { shiftId } : {}) })) };
}

export const listPurchasesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...scope, from: day, to: day }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { listPurchases } = await import("@/integrations/beanz/supabase-purchases.server");
      return { ok: true as const, data: await listPurchases(context.supabase, context.userId, data.companyId, data.branchId, { from: data.from, to: data.to }) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const purchaseCashBoxesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object(scope).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { purchaseCashBoxes } = await import("@/integrations/beanz/supabase-purchases.server");
      return { ok: true as const, data: await purchaseCashBoxes(context.supabase, context.userId, data.companyId, data.branchId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const recordPurchaseFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...scope, input: purchaseSchema }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { recordPurchase } = await import("@/integrations/beanz/supabase-purchases.server");
      return { ok: true as const, data: await recordPurchase(context.supabase, context.userId, data.companyId, data.branchId, cleanInput(data.input)) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listRawMaterialsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object(scope).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { listRawMaterials } = await import("@/integrations/beanz/supabase-purchases.server");
      return { ok: true as const, data: await listRawMaterials(context.supabase, context.userId, data.companyId, data.branchId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const addRawMaterialFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...scope, name: z.string().trim().min(1).max(120), unit: z.enum(PURCHASE_UNITS) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { addRawMaterial } = await import("@/integrations/beanz/supabase-purchases.server");
      return { ok: true as const, data: await addRawMaterial(context.supabase, context.userId, data.companyId, data.branchId, { name: data.name, unit: data.unit }) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const payPurchaseFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        companyId: id,
        purchaseId: id,
        method: z.enum(PURCHASE_METHODS),
        amount: z.number().positive().max(PURCHASE_AMOUNT_MAX),
        reference: z.string().max(60),
        shiftId: id.optional(),
        requestId: id,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const { payPurchase } = await import("@/integrations/beanz/supabase-purchases.server");
      const { companyId, purchaseId, shiftId, ...payment } = data;
      return { ok: true as const, data: await payPurchase(context.supabase, context.userId, companyId, purchaseId, { ...payment, ...(shiftId ? { shiftId } : {}) }) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const attachPurchaseFileFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    if (!(input instanceof FormData)) throw new Error("Form data required");
    const file = input.get("file");
    if (!(file instanceof File)) throw new Error("File required");
    return { ...z.object({ companyId: id, purchaseId: id }).parse({ companyId: input.get("companyId"), purchaseId: input.get("purchaseId") }), file };
  })
  .handler(async ({ data, context }) => {
    try {
      // Checked before the file is read into memory.
      if (data.file.size > PURCHASE_ATTACHMENT_MAX_BYTES) throw new Error("attachment_invalid");
      const { attachPurchaseFile } = await import("@/integrations/beanz/supabase-purchases.server");
      const file = { name: data.file.name, type: data.file.type, bytes: new Uint8Array(await data.file.arrayBuffer()) };
      return { ok: true as const, data: await attachPurchaseFile(context.supabase, context.userId, data.companyId, data.purchaseId, file) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const removePurchaseAttachmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, purchaseId: id, attachmentId: id }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { removePurchaseAttachment } = await import("@/integrations/beanz/supabase-purchases.server");
      return { ok: true as const, data: await removePurchaseAttachment(context.supabase, context.userId, data.companyId, data.purchaseId, data.attachmentId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });
