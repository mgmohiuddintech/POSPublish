import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SYSTEM_LOGO_MAX_CHARS, SYSTEM_NAME_MAX } from "@/pos/branding";

const brandingSchema = z.object({
  name: z.string().trim().min(1).max(SYSTEM_NAME_MAX),
  theme: z.enum(["light", "dark"]),
  primaryColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable(),
  logo: z.string().max(SYSTEM_LOGO_MAX_CHARS).nullable().optional(),
});
const dangerSchema = z.object({ companyId: z.string().uuid(), confirmName: z.string().min(1).max(200) });
const newCompanySchema = z.object({
  name: z.string().trim().min(1).max(200),
  businessType: z.string().trim().min(1).max(100),
  phone: z.string().max(40),
  address: z.string().max(500),
  city: z.string().max(100),
  country: z.string().max(100),
  branchName: z.string().trim().min(1).max(120),
  licenseKey: z.string().trim().min(1).max(100),
});
const resetSchema = dangerSchema.extend({ deleteSales: z.boolean() });

function failureKind(error: unknown): "forbidden" | "invalid_license" | "sales_exist" | "no_company" | "user_shift_open" | "server" {
  const message = error instanceof Error ? error.message : "";
  if (message === "forbidden") return "forbidden";
  if (message === "sales_exist") return "sales_exist";
  if (message === "invalid_license") return "invalid_license";
  if (message === "no_company" || message === "user_shift_open") return message;
  return "server";
}

/** Public on purpose: only the system name, logo, theme and colour, shown on the sign-in screen. */
export const getBrandingFn = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { loadBranding } = await import("@/integrations/beanz/supabase-system.server");
    return { ok: true as const, data: await loadBranding() };
  } catch (error) {
    return { ok: false as const, error: failureKind(error) };
  }
});

export const saveBrandingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => brandingSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { saveBranding } = await import("@/integrations/beanz/supabase-system.server");
      const { logo, ...rest } = data;
      const saved = await saveBranding(context.supabase, context.userId, {
        ...rest,
        ...(logo === undefined ? {} : { logo }),
      });
      return { ok: true as const, data: saved };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const saveWebSaleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ enabled: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { saveWebSale } = await import("@/integrations/beanz/supabase-system.server");
      return { ok: true as const, data: await saveWebSale(context.supabase, context.userId, data.enabled) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listSystemCompaniesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { listSystemCompanies } = await import("@/integrations/beanz/supabase-system.server");
      return { ok: true as const, data: await listSystemCompanies(context.supabase, context.userId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listCompanyAdminsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { listCompanyAdmins } = await import("@/integrations/beanz/supabase-system.server");
      return { ok: true as const, data: await listCompanyAdmins(context.supabase, context.userId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const setAdminCompaniesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ userId: z.string().uuid(), companyIds: z.array(z.string().uuid()).min(1).max(500) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { setAdminCompanies } = await import("@/integrations/beanz/supabase-system.server");
      return { ok: true as const, data: await setAdminCompanies(context.supabase, context.userId, data.userId, data.companyIds) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const addCompanyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => newCompanySchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { addCompany } = await import("@/integrations/beanz/supabase-system.server");
      return { ok: true as const, data: await addCompany(context.supabase, context.userId, data) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const deleteMasterDataFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => dangerSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { deleteMasterData } = await import("@/integrations/beanz/supabase-system.server");
      const deleted = await deleteMasterData(context.supabase, context.userId, data.companyId, data.confirmName);
      return { ok: true as const, data: deleted };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const resetInvoiceNumbersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => resetSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { resetInvoiceNumbers } = await import("@/integrations/beanz/supabase-system.server");
      const result = await resetInvoiceNumbers(
        context.supabase,
        context.userId,
        data.companyId,
        data.confirmName,
        data.deleteSales,
      );
      return { ok: true as const, data: result };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });
