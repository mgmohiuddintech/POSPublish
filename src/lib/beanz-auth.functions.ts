import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const companyIdSchema = z.object({ companyId: z.string().uuid() });
const roleSchema = z.enum(["admin", "manager", "cashier"]);
const registrationSchema = z.object({
  owner: z.object({ fullName: z.string().min(1), email: z.string(), phone: z.string() }),
  company: z.object({
    name: z.string().min(1),
    businessType: z.string().min(1),
    phone: z.string(),
    address: z.string(),
    city: z.string(),
    country: z.string(),
    branchName: z.string().min(1),
  }),
  licenseKey: z.string().min(1),
  admin: z.object({
    username: z
      .string()
      .min(3)
      .regex(/^[a-zA-Z0-9._-]+$/),
    password: z.string().min(8),
  }),
});
const newUserSchema = z.object({
  companyId: z.string().uuid(),
  input: z.object({
    displayName: z.string().min(1),
    username: z
      .string()
      .min(3)
      .regex(/^[a-zA-Z0-9._-]+$/),
    password: z.string().min(8),
    role: roleSchema,
    branchIds: z.array(z.string().uuid()).max(500).default([]),
  }),
});
const branchFields = {
  name: z.string().trim().min(1).max(120),
  code: z.string().max(40),
  address: z.string().max(500),
};
const newBranchSchema = z.object({
  companyId: z.string().uuid(),
  input: z.object(branchFields),
  licenseKey: z.string().trim().min(1).max(100),
});
const updateBranchSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  input: z.object({ ...branchFields, active: z.boolean(), adsUrl: z.string().max(300).optional() }),
});
const branchUsersSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  userIds: z.array(z.string().uuid()).max(2000),
});
const activeSchema = z.object({
  companyId: z.string().uuid(),
  userId: z.string().uuid(),
  active: z.boolean(),
});
const screensSchema = z.object({
  companyId: z.string().uuid(),
  userId: z.string().uuid(),
  screens: z.array(z.string().max(40)).max(40),
});
const passwordSchema = z.object({
  companyId: z.string().uuid(),
  userId: z.string().uuid(),
  password: z.string().min(8),
});
const companyDetailsSchema = z.object({
  companyId: z.string().uuid(),
  input: z.object({
    name: z.string().trim().min(1).max(160),
    businessType: z.string().trim().min(1).max(100),
    registrationNumber: z.string().max(100),
    vatRegistrationNumber: z.string().max(100),
    vatRegistrationName: z.string().max(200),
    email: z.string().max(320),
    phone: z.string().max(50),
    address: z.string().max(500),
    city: z.string().max(100),
    country: z.string().max(100),
  }),
});

function failureKind(
  error: unknown,
):
  | "forbidden"
  | "invalid_license"
  | "invalid_logo"
  | "username_taken"
  | "unknown_staff_card"
  | "already_member"
  | "user_shift_open"
  | "user_held_orders"
  | "server" {
  const message = error instanceof Error ? error.message : "";
  if (message === "forbidden") return "forbidden";
  if (message === "invalid_license") return "invalid_license";
  if (message === "invalid_logo") return "invalid_logo";
  if (message === "username_taken") return "username_taken";
  if (message === "unknown_staff_card") return "unknown_staff_card";
  if (message === "already_member" || message === "user_shift_open" || message === "user_held_orders") return message;
  return "server";
}

export const verifyIssuedLicenseFn = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ key: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      const { verifyIssuedLicense } = await import("@/integrations/beanz/supabase-admin.server");
      return { ok: true as const, data: await verifyIssuedLicense(data.key) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const registerCompanyFn = createServerFn({ method: "POST" })
  .inputValidator((input) => registrationSchema.parse(input))
  .handler(async ({ data }) => {
    try {
      const { registerCompany } = await import("@/integrations/beanz/supabase-admin.server");
      await registerCompany(data);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const staffCardSignInFn = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ cardNumber: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    try {
      const { createStaffCardChallenge } =
        await import("@/integrations/beanz/supabase-admin.server");
      return { ok: true as const, data: await createStaffCardChallenge(data.cardNumber) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listCompanyUsersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => companyIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { listCompanyUsers } = await import("@/integrations/beanz/supabase-admin.server");
      const users = await listCompanyUsers(context.supabase, context.userId, data.companyId);
      return { ok: true as const, data: users };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const createCompanyUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => newUserSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { createCompanyUser } = await import("@/integrations/beanz/supabase-admin.server");
      const user = await createCompanyUser(
        context.supabase,
        context.userId,
        data.companyId,
        data.input,
      );
      return { ok: true as const, data: user };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const setCompanyUserActiveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => activeSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { setCompanyUserActive } = await import("@/integrations/beanz/supabase-admin.server");
      const user = await setCompanyUserActive(
        context.supabase,
        context.userId,
        data.companyId,
        data.userId,
        data.active,
      );
      return { ok: true as const, data: user };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const setCompanyUserScreensFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => screensSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { setCompanyUserScreens } = await import("@/integrations/beanz/supabase-admin.server");
      const user = await setCompanyUserScreens(context.supabase, context.userId, data.companyId, data.userId, data.screens);
      return { ok: true as const, data: user };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const getCompanyDetailsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => companyIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { getCompanyDetails } = await import("@/integrations/beanz/supabase-admin.server");
      return {
        ok: true as const,
        data: await getCompanyDetails(context.supabase, context.userId, data.companyId),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const updateCompanyDetailsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => companyDetailsSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { updateCompanyDetails } = await import("@/integrations/beanz/supabase-admin.server");
      const company = await updateCompanyDetails(
        context.supabase,
        context.userId,
        data.companyId,
        data.input,
      );
      return { ok: true as const, data: company };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const uploadCompanyLogoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    if (!(input instanceof FormData)) throw new Error("Form data required");
    const companyId = input.get("companyId");
    const logo = input.get("logo");
    if (typeof companyId !== "string" || !(logo instanceof File)) throw new Error("Logo required");
    return { companyId: z.string().uuid().parse(companyId), logo };
  })
  .handler(async ({ data, context }) => {
    try {
      const { uploadCompanyLogo } = await import("@/integrations/beanz/supabase-admin.server");
      const company = await uploadCompanyLogo(
        context.supabase,
        context.userId,
        data.companyId,
        data.logo,
      );
      return { ok: true as const, data: company };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const moveCompanyUserFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        companyId: z.string().uuid(),
        userId: z.string().uuid(),
        targetCompanyId: z.string().uuid(),
        branchIds: z.array(z.string().uuid()).min(1).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const { moveCompanyUser } = await import("@/integrations/beanz/supabase-admin.server");
      await moveCompanyUser(context.supabase, context.userId, data.companyId, data.userId, data.targetCompanyId, data.branchIds);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const setCompanyUserPasswordFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => passwordSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { setCompanyUserPassword } = await import("@/integrations/beanz/supabase-admin.server");
      await setCompanyUserPassword(
        context.supabase,
        context.userId,
        data.companyId,
        data.userId,
        data.password,
      );
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listManagedBranchesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => companyIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { listManagedBranches } = await import("@/integrations/beanz/supabase-admin.server");
      return {
        ok: true as const,
        data: await listManagedBranches(context.supabase, context.userId, data.companyId),
      };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const createBranchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => newBranchSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { createBranch } = await import("@/integrations/beanz/supabase-admin.server");
      const branch = await createBranch(
        context.supabase,
        context.userId,
        data.companyId,
        data.input,
        data.licenseKey,
      );
      return { ok: true as const, data: branch };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const updateBranchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => updateBranchSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { updateBranch } = await import("@/integrations/beanz/supabase-admin.server");
      const branch = await updateBranch(
        context.supabase,
        context.userId,
        data.companyId,
        data.branchId,
        {
          name: data.input.name,
          code: data.input.code,
          address: data.input.address,
          active: data.input.active,
          ...(data.input.adsUrl === undefined ? {} : { adsUrl: data.input.adsUrl }),
        },
      );
      return { ok: true as const, data: branch };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const setBranchUsersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => branchUsersSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { setBranchUsers } = await import("@/integrations/beanz/supabase-admin.server");
      const branch = await setBranchUsers(
        context.supabase,
        context.userId,
        data.companyId,
        data.branchId,
        data.userIds,
      );
      return { ok: true as const, data: branch };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

export const listBranchDevicesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => companyIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { listDevices } = await import("@/integrations/beanz/supabase-devices.server");
      return { ok: true as const, data: await listDevices(context.supabase, context.userId, data.companyId) };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

const deviceDecisionSchema = z.object({
  companyId: z.string().uuid(),
  deviceId: z.string().uuid(),
  decision: z.enum(["approve", "remove"]),
});

export const decideBranchDeviceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => deviceDecisionSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { decideDevice } = await import("@/integrations/beanz/supabase-devices.server");
      await decideDevice(context.supabase, context.userId, data.companyId, data.deviceId, data.decision);
      return { ok: true as const, data: null };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });

const branchSettingsSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  // The shape is enforced by normalizeSettings on the server; unknown fields are dropped there.
  settings: z.record(z.string(), z.unknown()),
});

export const saveBranchSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => branchSettingsSchema.parse(input))
  .handler(async ({ data, context }) => {
    try {
      const { saveBranchSettings } = await import("@/integrations/beanz/supabase-admin.server");
      const settings = await saveBranchSettings(
        context.supabase,
        context.userId,
        data.companyId,
        data.branchId,
        data.settings,
      );
      return { ok: true as const, data: settings };
    } catch (error) {
      return { ok: false as const, error: failureKind(error) };
    }
  });
