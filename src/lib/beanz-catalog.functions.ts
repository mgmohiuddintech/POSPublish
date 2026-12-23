import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { CatalogRecord, CheckoutInput, OfflineSale, OrderDraft } from "@/integrations/beanz/types";
import { PosOfflineSaleInput } from "@/lib/api-schemas/pos";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Packs scanned onto a line: the batch and expiry read from each pack's QR code. */
const packs = z.array(z.object({ batch: z.string().max(40), expiry: z.string().max(10) })).max(200).optional();
const KINDS = [
  "forbidden",
  "invalid_logo",
  "insufficient_stock",
  "not_found",
  "unknown_card",
  "duplicate",
  "price_changed",
  "invalid_payment",
  "insufficient_balance",
  "invalid_sale",
  "shift_not_open",
  "web_sale_off",
] as const;

function failureKind(error: unknown): (typeof KINDS)[number] | "server" {
  const message = error instanceof Error ? error.message : "";
  return KINDS.find((kind) => kind === message) ?? "server";
}

const id = z.string().uuid();
const name = z.string().trim().min(1).max(200);
const text = (max: number) => z.string().max(max);
const money = z.number().min(0).max(1_000_000_000);
const order = z.number().int().min(-100000).max(100000);
const branchScope = { companyId: id, branchId: id };

const scopeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("all") }),
  z.object({ type: z.literal("category"), category: name }),
  z.object({ type: z.literal("product"), productId: id }),
]);
const ruleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("percent_off"), percent: z.number().positive().max(100), scope: scopeSchema }),
  z.object({
    kind: z.literal("buy_x_get_y"),
    buy: z.number().int().min(1).max(1000),
    free: z.number().int().min(1).max(1000),
    percentOff: z.number().positive().max(100).optional(),
    scope: scopeSchema,
  }),
  z.object({ kind: z.literal("amount_off_order"), amount: money, minOrder: money }),
]);
const recordId = id.nullable();
const recordSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("group"), id: recordId, name, nameAr: text(200).optional(), sortOrder: order, active: z.boolean() }),
  z.object({
    kind: z.literal("item"),
    id: recordId,
    name,
    nameAr: text(200).optional(),
    groupId: id,
    code: text(60),
    price: money,
    isIncludeVat: z.boolean(),
    description: text(2000),
    ingredients: z.array(text(120)).max(50),
    trackStock: z.boolean(),
    stockUnit: text(40),
    stockPerUnit: z.number().positive().max(100000),
    sortOrder: order,
    active: z.boolean(),
    variantItem: text(200).optional(),
    variantItemAr: text(200).optional(),
    variantName: text(60).optional(),
  }),
  z.object({
    kind: z.literal("discount"),
    id: recordId,
    name,
    type: z.enum(["percent", "amount"]),
    value: money,
    active: z.boolean(),
  }),
  z.object({ kind: z.literal("offer"), id: recordId, name, rule: ruleSchema, active: z.boolean() }),
  z.object({ kind: z.literal("table"), id: recordId, name, sortOrder: order, active: z.boolean() }),
  z.object({ kind: z.literal("platform"), id: recordId, name, sortOrder: order, active: z.boolean() }),
  z.object({
    kind: z.literal("customer"),
    id: recordId,
    name,
    mobile: text(40),
    cardNumber: text(80),
    discountPercent: z.number().min(0).max(100),
    membershipLevel: text(60),
    loyaltyPoints: z.number().int().min(0).max(1_000_000_000),
    prepaidBalance: money,
    active: z.boolean(),
  }),
]);

const stockSchema = z.object({
  ...branchScope,
  type: z.enum(["stock_in", "stock_out"]),
  productId: id,
  quantity: z.number().positive().max(1_000_000),
  reason: text(100),
  note: text(500),
});

// The cart is saved whole; only the parts a total is worked out from are checked closely.
const draftSchema = z
  .object({
    customer: z.object({ mobile: text(40), name: text(200) }).passthrough(),
    lines: z
      .array(
        z.object({
          id: text(100),
          name: text(300),
          quantity: z.number().positive().max(100000),
          unitPrice: money,
          taxIncluded: z.boolean().optional(),
          packs,
        }),
      )
      .min(1)
      .max(500),
  })
  .passthrough();

export const stockChangeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => stockSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { applyStockChange } = await import("@/integrations/beanz/supabase-catalog.server");
      const transaction = await applyStockChange(
        context.supabase,
        context.userId,
        data.companyId,
        data.branchId,
        data,
      );
      return { ok: true as const, data: transaction };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const holdOrderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...branchScope, draft: draftSchema }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { holdOrder } = await import("@/integrations/beanz/supabase-catalog.server");
      const held = await holdOrder(
        context.supabase,
        context.userId,
        data.companyId,
        data.branchId,
        data.draft as unknown as OrderDraft,
      );
      return { ok: true as const, data: held };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

// At Checkout every item must be a menu item, in whole pieces; its name and price are read on the server.
const checkoutSchema = z.object({
  ...branchScope,
  requestId: id,
  expectedTotal: money,
  payment: z.object({
    method: z.enum(["cash", "card", "visa", "mastercard", "bank_transfer", "prepaid_balance", "platform"]),
    tendered: money,
    reference: text(100).optional(),
    platformId: id.optional(),
  }),
  draft: z
    .object({
      customer: z.object({ mobile: text(40), name: text(200) }).passthrough(),
      lines: z
        .array(z.object({ id, name: text(300), quantity: z.number().int().positive().max(100000), unitPrice: money, taxIncluded: z.boolean().optional(), packs }))
        .min(1)
        .max(500)
        .refine((lines) => new Set(lines.map((line) => line.id)).size === lines.length),
      discount: z.object({ id }).passthrough().optional(),
      customerDiscountApplied: z.boolean().optional(),
    })
    .passthrough(),
});

export const checkoutFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => checkoutSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { requireWebSale } = await import("@/integrations/beanz/supabase-system.server");
      await requireWebSale();
      const { checkout } = await import("@/integrations/beanz/supabase-catalog.server");
      const sale = await checkout(context.supabase, context.userId, data.companyId, data.branchId, {
        requestId: data.requestId,
        expectedTotal: data.expectedTotal,
        payment: data.payment,
        draft: data.draft,
      } as unknown as CheckoutInput);
      return { ok: true as const, data: sale };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const syncOfflineSaleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => PosOfflineSaleInput.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { recordOfflineSale } = await import("@/integrations/beanz/supabase-catalog.server");
      const saved = await recordOfflineSale(context.supabase, context.userId, data.companyId, data.branchId, data.sale as OfflineSale);
      return { ok: true as const, data: saved };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const resumeHeldOrderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...branchScope, orderId: id }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { resumeHeldOrder } = await import("@/integrations/beanz/supabase-catalog.server");
      const held = await resumeHeldOrder(context.supabase, data.companyId, data.branchId, data.orderId);
      return { ok: true as const, data: held };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const findCustomerByCardFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ companyId: id, cardNumber: z.string().min(1).max(200) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { findCustomerByCard } = await import("@/integrations/beanz/supabase-catalog.server");
      const customer = await findCustomerByCard(
        context.supabase,
        context.userId,
        data.companyId,
        data.cardNumber,
      );
      return { ok: true as const, data: customer };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

const itemSaveSchema = z.object({
  item: z.object({
    name,
    nameAr: text(200),
    groupId: id,
    isIncludeVat: z.boolean(),
    description: text(2000),
    ingredients: z.array(text(120)).max(50),
    stockUnit: text(40),
    stockPerUnit: z.number().positive().max(100000),
    sortOrder: order,
    active: z.boolean(),
  }),
  variants: z
    .array(z.object({ id: recordId, name: z.string().trim().min(1).max(60), code: text(60), price: money, stock: z.number().int().min(0).max(1_000_000).nullable() }))
    .min(1)
    .max(20),
  removed: z.array(id).max(50),
});

export const saveItemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...branchScope, input: itemSaveSchema }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { saveItem } = await import("@/integrations/beanz/supabase-catalog.server");
      await saveItem(context.supabase, context.userId, data.companyId, data.branchId, data.input);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const saveCatalogRecordFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ ...branchScope, record: recordSchema }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { saveCatalogRecord } = await import("@/integrations/beanz/supabase-catalog.server");
      await saveCatalogRecord(
        context.supabase,
        context.userId,
        data.companyId,
        data.branchId,
        data.record as unknown as CatalogRecord,
      );
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const uploadItemPhotoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    if (!(input instanceof FormData)) throw new Error("Form data required");
    const companyId = input.get("companyId");
    const itemId = input.get("itemId");
    const photo = input.get("photo");
    const target = input.get("target") === "platform" ? ("platform" as const) : ("item" as const);
    if (typeof companyId !== "string" || typeof itemId !== "string" || !(photo instanceof File)) {
      throw new Error("Photo required");
    }
    return { companyId: id.parse(companyId), itemId: id.parse(itemId), photo, target };
  })
  .handler(async ({ data, context }) => {
    try {
      const { uploadItemPhoto } = await import("@/integrations/beanz/supabase-catalog.server");
      await uploadItemPhoto(context.supabase, context.userId, data.companyId, data.itemId, data.photo, data.target);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });
