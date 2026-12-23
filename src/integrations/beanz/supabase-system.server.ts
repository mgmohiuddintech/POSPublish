import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import {
  brandingProblems, logoDataProblem,
  dangerConfirmed,
  normalizeBranding,
  normalizeHexColor,
  type SystemBranding,
  type SystemBrandingInput,
} from "@/pos/branding";

import type { PosDatabase, SystemBrandingRow } from "./pos-database";
import { memberChangeKind, posAdmin, systemAdminIds } from "./supabase-admin.server";
import { adminCompaniesProblem } from "@/pos/company-admins";
import { linkAddress, loginImageProblem, normalizeLogin, type LoginTemplate } from "@/pos/login-template";
import { newCompanyProblems } from "@/signup/validation";

import type { Company, CompanyAdmin, NewCompanyInput, SystemCompany } from "./types";

type CallerClient = SupabaseClient<Database>;

/** Asked with the caller's own sign-in, so the service role never decides who is the system admin. */
export async function isSystemAdmin(caller: CallerClient, userId: string): Promise<boolean> {
  const posCaller = caller as unknown as SupabaseClient<PosDatabase>;
  const { data, error } = await posCaller
    .schema("pos")
    .rpc("has_global_role", { _user_id: userId, _role: "admin" });
  return !error && data === true;
}

export async function requireSystemAdmin(caller: CallerClient, userId: string) {
  if (!(await isSystemAdmin(caller, userId))) throw new Error("forbidden");
}

/** The website's own columns: the app's sign-in picture is large and is read only where the app asks for it. */
const WEB_COLUMNS = "id,name,theme,primary_color,logo_data,web_sale_enabled";

function brandingFromRow(row: Pick<SystemBrandingRow, "name" | "theme" | "primary_color" | "logo_data" | "web_sale_enabled"> | null): SystemBranding {
  return normalizeBranding(
    row
      ? {
          name: row.name,
          theme: row.theme,
          primaryColor: row.primary_color,
          logoUrl: row.logo_data,
          webSaleOff: row.web_sale_enabled === false,
        }
      : null,
  );
}

/** Public: the sign-in screen shows the system name, logo and colours before anyone signs in. */
export async function loadBranding(): Promise<SystemBranding> {
  const { data, error } = await posAdmin().from("system_branding").select(WEB_COLUMNS).maybeSingle();
  if (error) throw new Error("server");
  return brandingFromRow(data);
}

async function audit(userId: string, action: string, companyId: string | null, details: Record<string, unknown>) {
  const { error } = await posAdmin()
    .from("system_audit")
    .insert({ user_id: userId, action, company_id: companyId, details });
  if (error) console.error("[system] audit entry was not saved", action);
}

export async function saveBranding(
  caller: CallerClient,
  userId: string,
  input: SystemBrandingInput,
): Promise<SystemBranding> {
  await requireSystemAdmin(caller, userId);
  if (Object.keys(brandingProblems(input)).length > 0) throw new Error("server");
  const { error } = await posAdmin()
    .from("system_branding")
    .update({
      name: input.name.trim(),
      theme: input.theme,
      primary_color: normalizeHexColor(input.primaryColor),
      updated_by: userId,
      ...(input.logo === undefined ? {} : { logo_data: input.logo }),
    })
    .eq("id", true);
  if (error) throw new Error("server");
  await audit(userId, "branding", null, {
    name: input.name.trim(),
    theme: input.theme,
    primary_color: normalizeHexColor(input.primaryColor),
    logo: input.logo === undefined ? "kept" : input.logo === null ? "removed" : "replaced",
  });
  return loadBranding();
}

/** The mobile app's look: the system name and logo it shares with the website, and its own two colours. */
export interface AppTheme {
  name: string;
  /** An embedded picture; null means the built-in logo. */
  logo: string | null;
  /** The light colour logo, for dark backgrounds; null means `logo` is used there too. */
  logoLight: string | null;
  /** "#rrggbb"; null means the app's built-in colour. */
  primaryColor: string | null;
  shadeColor: string | null;
  /** The sign-in screen template and its picture; no picture means the theme's colours fill that half. */
  login: LoginTemplate;
  loginImage: string | null;
}
export interface AppThemeInput {
  name: string;
  primaryColor: string | null;
  shadeColor: string | null;
  /** A new embedded picture, null to go back to the built-in logo, or left out to keep the current one. */
  logo?: string | null;
  /** The light colour logo: a new picture, null for none, or left out to keep the current one. */
  logoLight?: string | null;
}

/** Public: the app's sign-in screen shows the system name, logo and colours before anyone signs in. */
export async function loadAppTheme(): Promise<AppTheme> {
  const { data, error } = await posAdmin().from("system_branding").select("*").maybeSingle();
  if (error) throw new Error("server");
  const shared = brandingFromRow(data);
  return {
    name: shared.name,
    logo: shared.logoUrl ?? null,
    logoLight: typeof data?.app_logo_light === "string" && !logoDataProblem(data.app_logo_light) ? data.app_logo_light : null,
    primaryColor: normalizeHexColor(data?.app_primary_color),
    shadeColor: normalizeHexColor(data?.app_shade_color),
    login: normalizeLogin(data?.app_login),
    loginImage: typeof data?.app_login_image === "string" && !loginImageProblem(data.app_login_image) ? data.app_login_image : null,
  };
}

export interface LoginTemplateInput extends LoginTemplate {
  /** A new embedded picture, null for no picture, or left out to keep the current one. */
  image?: string | null;
}

/** System admin only. The name, logo and colours are left as they are. */
export async function saveLoginTemplate(caller: CallerClient, userId: string, input: LoginTemplateInput): Promise<AppTheme> {
  await requireSystemAdmin(caller, userId);
  // A link that is not a web address is refused, never quietly dropped.
  if (input.links.some((link) => !link.label.trim() || !linkAddress(link.url))) throw new Error("server");
  if (typeof input.image === "string" && loginImageProblem(input.image)) throw new Error("server");
  const { image, ...template } = input;
  const login = normalizeLogin(template);
  const { error } = await posAdmin()
    .from("system_branding")
    .update({ app_login: login, updated_by: userId, ...(image === undefined ? {} : { app_login_image: image }) })
    .eq("id", true);
  if (error) throw new Error("server");
  await audit(userId, "app_login", null, {
    layout: login.layout,
    side: login.side,
    footer: login.footer,
    links: login.links.length,
    image: image === undefined ? "kept" : image === null ? "removed" : "replaced",
  });
  return loadAppTheme();
}

/** System admin only. The website's own theme and colour are left as they are. */
export async function saveAppTheme(caller: CallerClient, userId: string, input: AppThemeInput): Promise<AppTheme> {
  await requireSystemAdmin(caller, userId);
  const problems = brandingProblems({
    name: input.name,
    theme: "light",
    primaryColor: input.primaryColor,
    ...(input.logo === undefined ? {} : { logo: input.logo }),
  });
  if (Object.keys(problems).length > 0) throw new Error("server");
  if (input.shadeColor !== null && !normalizeHexColor(input.shadeColor)) throw new Error("server");
  // The light colour logo keeps the same limits as the other logo.
  if (typeof input.logoLight === "string" && logoDataProblem(input.logoLight)) throw new Error("server");
  const colours = {
    app_primary_color: normalizeHexColor(input.primaryColor),
    app_shade_color: normalizeHexColor(input.shadeColor),
  };
  const { error } = await posAdmin()
    .from("system_branding")
    .update({
      name: input.name.trim(),
      ...colours,
      updated_by: userId,
      ...(input.logo === undefined ? {} : { logo_data: input.logo }),
      ...(input.logoLight === undefined ? {} : { app_logo_light: input.logoLight }),
    })
    .eq("id", true);
  if (error) throw new Error("server");
  await audit(userId, "app_theme", null, {
    name: input.name.trim(),
    ...colours,
    logo: input.logo === undefined ? "kept" : input.logo === null ? "removed" : "replaced",
    logoLight: input.logoLight === undefined ? "kept" : input.logoLight === null ? "removed" : "replaced",
  });
  return loadAppTheme();
}

/** Web Sale is saved on its own, so saving the look never switches selling on or off. */
export async function saveWebSale(caller: CallerClient, userId: string, enabled: boolean): Promise<SystemBranding> {
  await requireSystemAdmin(caller, userId);
  const { error } = await posAdmin()
    .from("system_branding")
    .update({ web_sale_enabled: enabled, updated_by: userId })
    .eq("id", true);
  if (error) throw new Error("server");
  await audit(userId, "web_sale", null, { enabled });
  return loadBranding();
}

/** Called by the website's own selling calls only; the mobile app's routes never ask. */
export async function requireWebSale(): Promise<void> {
  const { data, error } = await posAdmin().from("system_branding").select("web_sale_enabled").maybeSingle();
  if (error) throw new Error("server");
  if (data?.web_sale_enabled === false) throw new Error("web_sale_off");
}

export async function listSystemCompanies(caller: CallerClient, userId: string): Promise<SystemCompany[]> {
  await requireSystemAdmin(caller, userId);
  const { data, error } = await posAdmin().rpc("system_company_overview");
  if (error) throw new Error("server");
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    branches: Number(row.branches),
    items: Number(row.items),
    sales: Number(row.sales),
    ...(row.code ? { code: row.code } : {}),
  }));
}

type AdminProfile = { username: string; full_name: string | null; active: boolean };

async function companyAdmins(): Promise<CompanyAdmin[]> {
  const { data, error } = await posAdmin()
    .from("user_companies")
    .select("user_id, company_id, profiles!inner(username, full_name, active)")
    .eq("role", "admin")
    .order("created_at", { ascending: true });
  if (error) throw new Error("server");
  // The system admin sits above every company and is never one of its admins to manage.
  const above = await systemAdminIds();
  const admins = new Map<string, CompanyAdmin>();
  for (const row of data as unknown as { user_id: string; company_id: string; profiles: AdminProfile | AdminProfile[] }[]) {
    if (above.has(row.user_id)) continue;
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    if (!profile) continue;
    const admin = admins.get(row.user_id) ?? {
      id: row.user_id,
      username: profile.username,
      displayName: profile.full_name?.trim() || profile.username,
      active: profile.active,
      companyIds: [],
    };
    admin.companyIds.push(row.company_id);
    admins.set(row.user_id, admin);
  }
  return [...admins.values()];
}

export async function listCompanyAdmins(caller: CallerClient, userId: string): Promise<CompanyAdmin[]> {
  await requireSystemAdmin(caller, userId);
  return companyAdmins();
}

/** The system admin chooses the companies an admin handles; the database changes them in one step and records it. */
export async function setAdminCompanies(
  caller: CallerClient,
  userId: string,
  adminId: string,
  companyIds: string[],
): Promise<CompanyAdmin> {
  await requireSystemAdmin(caller, userId);
  const wanted = [...new Set(companyIds)];
  if (adminCompaniesProblem(wanted)) throw new Error("no_company");
  const { error } = await posAdmin().rpc("set_admin_companies", {
    p_actor: userId,
    p_user_id: adminId,
    p_company_ids: wanted,
  });
  if (error) {
    const kind = memberChangeKind(error.message);
    if (kind === "server") console.error("[system] could not set the admin's companies", error.code, error.message);
    throw new Error(kind);
  }
  const saved = (await companyAdmins()).find((admin) => admin.id === adminId);
  if (!saved) throw new Error("server");
  return saved;
}

/** The typed name must match the company the server finds, not a name the browser sent along. */
async function requireConfirmedCompany(companyId: string, confirmName: string) {
  const { data, error } = await posAdmin().from("companies").select("name").eq("id", companyId).maybeSingle();
  if (error) throw new Error("server");
  if (!data || !dangerConfirmed(confirmName, data.name)) throw new Error("forbidden");
}

/** Item photos live under the company's folder; without their items they are only leftovers. */
async function removeItemPhotos(companyId: string) {
  const bucket = supabaseAdmin.storage.from("product-images");
  for (let round = 0; round < 20; round += 1) {
    const { data, error } = await bucket.list(companyId, { limit: 100 });
    if (error || !data) return;
    const paths = data.filter((file) => !file.name.startsWith("platform-")).map((file) => `${companyId}/${file.name}`);
    if (paths.length === 0) return;
    const removed = await bucket.remove(paths);
    if (removed.error) return;
  }
}

/** The licence key is claimed and the company created in one database step, so a key is never half-used. */
export async function addCompany(caller: CallerClient, userId: string, input: NewCompanyInput): Promise<Company> {
  await requireSystemAdmin(caller, userId);
  if (Object.keys(newCompanyProblems(input)).length > 0) throw new Error("server");
  const { data, error } = await posAdmin().rpc("add_company_with_license", {
    p_user_id: userId,
    p_license_key: input.licenseKey.trim(),
    p_company_name: input.name,
    p_business_type: input.businessType,
    p_company_phone: input.phone,
    p_address: input.address,
    p_city: input.city,
    p_country: input.country,
    p_branch_name: input.branchName,
  });
  const created = data?.[0];
  if (error || !created) {
    if (error?.message.includes("invalid_or_used_license")) throw new Error("invalid_license");
    throw new Error("server");
  }
  await audit(userId, "add_company", created.company_id, { name: input.name.trim() });
  return { id: created.company_id, name: input.name.trim(), role: "admin", businessType: input.businessType };
}

export async function deleteMasterData(
  caller: CallerClient,
  userId: string,
  companyId: string,
  confirmName: string,
): Promise<Record<string, number>> {
  await requireSystemAdmin(caller, userId);
  await requireConfirmedCompany(companyId, confirmName);
  const { data, error } = await posAdmin().rpc("system_delete_master_data", { p_company_id: companyId });
  if (error) throw new Error("server");
  await audit(userId, "delete_master_data", companyId, data);
  await removeItemPhotos(companyId);
  return data;
}

export async function resetInvoiceNumbers(
  caller: CallerClient,
  userId: string,
  companyId: string,
  confirmName: string,
  deleteSales: boolean,
): Promise<{ sales: number }> {
  await requireSystemAdmin(caller, userId);
  await requireConfirmedCompany(companyId, confirmName);
  const { data, error } = await posAdmin().rpc("system_reset_invoice_numbers", {
    p_company_id: companyId,
    p_delete_sales: deleteSales,
  });
  if (error) throw new Error(error.message.includes("sales_exist") ? "sales_exist" : "server");
  await audit(userId, "reset_invoice_numbers", companyId, { deleted_sales: data.sales });
  return { sales: Number(data.sales) };
}
