import type { Session as SupabaseSession } from "@supabase/supabase-js";

import {
  createBranchFn,
  createCompanyUserFn,
  getCompanyDetailsFn,
  listCompanyUsersFn,
  listManagedBranchesFn,
  registerCompanyFn,
  saveBranchSettingsFn,
  setCompanyUserActiveFn,
  setCompanyUserScreensFn,
  moveCompanyUserFn,
  setBranchUsersFn,
  listBranchDevicesFn,
  decideBranchDeviceFn,
  setCompanyUserPasswordFn,
  staffCardSignInFn,
  updateBranchFn,
  updateCompanyDetailsFn,
  uploadCompanyLogoFn,
  verifyIssuedLicenseFn,
} from "@/lib/beanz-auth.functions";

import { normalizeSettings } from "@/pos/settings";

import {
  getSupabaseBrowser,
  normalizeAuthUsername,
  signInEmail,
  usernameAuthEmail,
} from "./supabase-browser";
import {
  ApiError,
  type ApiErrorKind,
  type Branch,
  type Company,
  type PosApi,
  type Session,
} from "./types";

type Result<T> = { ok: true; data: T } | { ok: false; error: ApiErrorKind };
type SupabaseAuthApi = Pick<
  PosApi,
  | "login"
  | "loginWithCard"
  | "listCompanies"
  | "getCompanyDetails"
  | "updateCompanyDetails"
  | "uploadCompanyLogo"
  | "listBranches"
  | "listManagedBranches"
  | "createBranch"
  | "updateBranch"
  | "setBranchUsers"
  | "listBranchDevices"
  | "decideBranchDevice"
  | "applyContext"
  | "getSettings"
  | "saveSettings"
  | "verifyLicense"
  | "register"
  | "listUsers"
  | "createUser"
  | "setUserActive"
  | "setUserScreens"
  | "moveUser"
  | "setUserPassword"
  | "logout"
>;

interface PreviewLinks {
  companies(session: Session, companies: Company[]): void;
  branches(session: Session, company: Company, branches: Branch[]): void;
}

function requestKind(error: unknown): ApiErrorKind {
  const message = error instanceof Error ? error.message : "";
  if (/unauthorized|invalid token|authorization|session/i.test(message)) return "session_expired";
  if (/fetch|network/i.test(message)) return "network";
  return "server";
}

export async function request<T>(call: Promise<Result<T>>): Promise<T> {
  try {
    const result = await call;
    if (!result.ok) throw new ApiError(result.error, result.error);
    return result.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const kind = requestKind(error);
    throw new ApiError(kind, kind);
  }
}

function authKind(error: unknown): ApiErrorKind {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("invalid login") || message.includes("invalid credentials"))
    return "invalid_credentials";
  if (message.includes("fetch") || message.includes("network")) return "network";
  return "server";
}

async function sessionFromAuth(authSession: SupabaseSession): Promise<Session> {
  const supabase = getSupabaseBrowser();
  const userId = authSession.user.id;
  const [{ data: profile, error: profileError }, { data: memberships, error: membershipError }] =
    await Promise.all([
      supabase
        .schema("pos")
        .from("profiles")
        .select("username, full_name, active")
        .eq("id", userId)
        .maybeSingle(),
      supabase.schema("pos").from("user_companies").select("id, active").eq("user_id", userId),
    ]);
  if (profileError || membershipError) throw new ApiError("server", "Profile could not be loaded.");
  if (!profile) throw new ApiError("server", "Profile is missing.");

  const disabled =
    !profile.active || (memberships.length > 0 && !memberships.some((row) => row.active));
  if (disabled) {
    await supabase.auth.signOut({ scope: "local" });
    throw new ApiError("invalid_credentials", "This user is disabled.");
  }
  // Only shows or hides the Danger Zone link; the server checks the role again on every action.
  const { data: roles } = await supabase
    .schema("pos")
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin");
  return {
    user: {
      id: userId,
      username: profile.username,
      displayName: profile.full_name?.trim() || profile.username,
      ...(roles && roles.length > 0 ? { systemAdmin: true } : {}),
    },
    credential: null,
  };
}

async function resolveCompanyLogo(company: Company): Promise<Company> {
  const path = company.logoUrl;
  if (!path || path.startsWith("/") || /^https?:\/\//i.test(path)) return company;
  const { data, error } = await getSupabaseBrowser()
    .storage.from("company-logos")
    .createSignedUrl(path, 60 * 60 * 24 * 7);
  if (error) throw new ApiError("server", error.message);
  return { ...company, logoUrl: data.signedUrl };
}

export function createSupabaseAuthApi(links?: PreviewLinks): SupabaseAuthApi {
  return {
    async login(username, password) {
      const supabase = getSupabaseBrowser();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: signInEmail(username),
        password,
      });
      if (error || !data.session) throw new ApiError(authKind(error), "Sign-in failed.");
      return sessionFromAuth(data.session);
    },

    async loginWithCard(cardNumber) {
      const { tokenHash } = await request(staffCardSignInFn({ data: { cardNumber } }));
      const supabase = getSupabaseBrowser();
      const { data, error } = await supabase.auth.verifyOtp({
        type: "email",
        token_hash: tokenHash,
      });
      if (error || !data.session) throw new ApiError("unknown_staff_card", "Card sign-in failed.");
      return sessionFromAuth(data.session);
    },

    async listCompanies(session) {
      const supabase = getSupabaseBrowser();
      const { data, error } = await supabase
        .schema("pos")
        .from("user_companies")
        .select("role, hidden_screens, extra_screens, companies!inner(id, name, code, logo_url, vat_registration_number, vat_registration_name, business_type)")
        .eq("user_id", session.user.id)
        .eq("active", true)
        .eq("companies.active", true)
        .order("created_at", { ascending: true });
      if (error) throw new ApiError("server", error.message);
      const companies = await Promise.all(
        data
          .flatMap((row) => {
            const company = Array.isArray(row.companies) ? row.companies[0] : row.companies;
            return company
              ? [
                  {
                    id: company.id,
                    name: company.name,
                    role: row.role,
                    ...(row.hidden_screens?.length ? { hiddenScreens: row.hidden_screens } : {}),
                    ...(row.extra_screens?.length ? { extraScreens: row.extra_screens } : {}),
                    ...(company.code ? { code: company.code } : {}),
                    ...(company.logo_url ? { logoUrl: company.logo_url } : {}),
                    // Decides the selling screen: a pharmacy sells by code.
                    ...(company.business_type?.trim() ? { businessType: company.business_type.trim() } : {}),
                    // Printed on every receipt, so every user of the company carries it.
                    ...(company.vat_registration_number
                      ? { vatRegistrationNumber: company.vat_registration_number }
                      : {}),
                    // The tax QR's seller name; without it the receipt refuses to print.
                    ...(company.vat_registration_name?.trim()
                      ? { vatRegistrationName: company.vat_registration_name.trim() }
                      : {}),
                  },
                ]
              : [];
          })
          .map(resolveCompanyLogo),
      );
      links?.companies(session, companies);
      return companies;
    },

    async getCompanyDetails(_session, company) {
      return request(getCompanyDetailsFn({ data: { companyId: company.id } }));
    },

    async updateCompanyDetails(_session, company, input) {
      return request(updateCompanyDetailsFn({ data: { companyId: company.id, input } }));
    },

    async uploadCompanyLogo(_session, company, logo) {
      const body = new FormData();
      body.set("companyId", company.id);
      body.set("logo", logo);
      return request(uploadCompanyLogoFn({ data: body }));
    },

    async listBranches(session, companyId) {
      const supabase = getSupabaseBrowser();
      const { data: membership, error: membershipError } = await supabase
        .schema("pos")
        .from("user_companies")
        .select("id")
        .eq("user_id", session.user.id)
        .eq("company_id", companyId)
        .eq("active", true)
        .maybeSingle();
      if (membershipError) throw new ApiError("server", membershipError.message);
      if (!membership) return [];

      const { data, error } = await supabase
        .schema("pos")
        .from("branches")
        .select("id, company_id, name, code, address")
        .eq("company_id", companyId)
        .eq("active", true)
        .order("name", { ascending: true });
      if (error) throw new ApiError("server", error.message);
      const branches = data.map((branch) => ({
        id: branch.id,
        companyId: branch.company_id,
        name: branch.name,
        ...(branch.code ? { code: branch.code } : {}),
        ...(branch.address ? { address: branch.address } : {}),
      }));
      const company: Company = { id: companyId, name: "" };
      links?.branches(session, company, branches);
      return branches;
    },

    async listManagedBranches(_session, company) {
      return request(listManagedBranchesFn({ data: { companyId: company.id } }));
    },

    async createBranch(_session, company, input, licenseKey) {
      return request(createBranchFn({ data: { companyId: company.id, input, licenseKey } }));
    },

    async updateBranch(_session, company, branchId, input) {
      return request(updateBranchFn({ data: { companyId: company.id, branchId, input } }));
    },

    async setBranchUsers(_session, company, branchId, userIds) {
      return request(setBranchUsersFn({ data: { companyId: company.id, branchId, userIds } }));
    },

    async listBranchDevices(_session, company) {
      return request(listBranchDevicesFn({ data: { companyId: company.id } }));
    },

    async decideBranchDevice(_session, company, deviceId, decision) {
      await request(decideBranchDeviceFn({ data: { companyId: company.id, deviceId, decision } }));
    },

    async applyContext(session, company, branch) {
      const branches = await this.listBranches(session, company.id);
      if (!branches.some((item) => item.id === branch.id)) {
        throw new ApiError("forbidden", "You don't have access to that branch.");
      }
    },

    async getSettings(session, company, branch) {
      // Access rules return a row only for a branch this user may open.
      const allowed = await this.listBranches(session, company.id);
      if (!allowed.some((item) => item.id === branch.id)) {
        throw new ApiError("forbidden", "You don't have access to that branch.");
      }
      const { data, error } = await getSupabaseBrowser()
        .schema("pos")
        .from("branch_settings")
        .select("settings")
        .eq("branch_id", branch.id)
        .maybeSingle();
      if (error) throw new ApiError("server", error.message);
      return normalizeSettings(data?.settings);
    },

    async saveSettings(_session, company, branch, settings) {
      return request(
        saveBranchSettingsFn({
          data: { companyId: company.id, branchId: branch.id, settings: { ...settings } },
        }),
      );
    },

    async verifyLicense(key) {
      return request(verifyIssuedLicenseFn({ data: { key } }));
    },

    async register(input) {
      await request(registerCompanyFn({ data: input }));
      return this.login(input.admin.username, input.admin.password);
    },

    async listUsers(_session, company) {
      return request(listCompanyUsersFn({ data: { companyId: company.id } }));
    },

    async createUser(_session, company, input) {
      return request(createCompanyUserFn({ data: { companyId: company.id, input } }));
    },

    async setUserActive(_session, company, userId, active) {
      return request(setCompanyUserActiveFn({ data: { companyId: company.id, userId, active } }));
    },

    async setUserScreens(_session, company, userId, screens) {
      return request(setCompanyUserScreensFn({ data: { companyId: company.id, userId, screens } }));
    },

    async moveUser(_session, company, userId, targetCompanyId, branchIds) {
      await request(moveCompanyUserFn({ data: { companyId: company.id, userId, targetCompanyId, branchIds } }));
    },

    async setUserPassword(_session, company, userId, password) {
      await request(
        setCompanyUserPasswordFn({ data: { companyId: company.id, userId, password } }),
      );
    },

    async logout() {
      const { error } = await getSupabaseBrowser().auth.signOut({ scope: "local" });
      if (error) throw new ApiError("server", error.message);
    },
  };
}

export { normalizeAuthUsername, usernameAuthEmail };
