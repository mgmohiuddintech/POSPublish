import { mayOpen, screenChoice, type ScreenKey } from "@/pos/permissions";
import { moveProblems } from "@/pos/company-admins";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { normalizeCardNumber } from "@/pos/nfc";
import { COMPANY_LOGO_EXTENSIONS, companyLogoProblem, trimmedCompanyDetails } from "@/pos/company";
import { branchProblems, trimmedBranchInput } from "@/pos/branches";
import { adsLink, normalizeSettings } from "@/pos/settings";
import type { BranchRow, CompanyRow, PosDatabase } from "./pos-database";

import { normalizeAuthUsername, usernameAuthEmail } from "./supabase-browser";
import type {
  BranchInput,
  Company,
  CompanyDetailsInput,
  LicenseInfo,
  ManagedBranch,
  NewStaffUser,
  RegistrationInput,
  StaffUser,
  SystemSettings,
  UserRole,
} from "./types";

type CallerClient = SupabaseClient<Database>;

export function posAdmin() {
  return (supabaseAdmin as unknown as SupabaseClient<PosDatabase>).schema("pos");
}

type ProfileJoin = { username: string; full_name: string | null; active?: boolean };
type StaffRow = {
  user_id: string;
  role: UserRole;
  active: boolean;
  hidden_screens?: string[] | null;
  extra_screens?: string[] | null;
  profiles: ProfileJoin | ProfileJoin[];
};

function profileOf(row: StaffRow): ProfileJoin {
  const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  if (!profile) throw new Error("server");
  return profile;
}

function staffFromRow(row: StaffRow, branchIds: string[] = []): StaffUser {
  const profile = profileOf(row);
  return {
    id: row.user_id,
    username: profile.username,
    displayName: profile.full_name?.trim() || profile.username,
    role: row.role,
    active: row.active,
    branchIds: row.role === "admin" ? [] : branchIds,
    hiddenScreens: row.hidden_screens ?? [],
    extraScreens: row.extra_screens ?? [],
  };
}

async function userBranchIds(companyId: string, userId: string): Promise<string[]> {
  const { data, error } = await posAdmin()
    .from("user_branches")
    .select("branch_id")
    .eq("company_id", companyId)
    .eq("user_id", userId);
  if (error) throw new Error("server");
  return data.map((row) => row.branch_id);
}

/** Only branches of this company may be assigned; anything else is refused outright. */
async function requireCompanyBranches(companyId: string, branchIds: string[]): Promise<string[]> {
  const unique = [...new Set(branchIds)];
  if (unique.length === 0) return [];
  const { data, error } = await posAdmin()
    .from("branches")
    .select("id")
    .eq("company_id", companyId)
    .in("id", unique);
  if (error) throw new Error("server");
  if (data.length !== unique.length) throw new Error("forbidden");
  return unique;
}

/** The ads link each branch has saved, read from its settings. */
async function branchAdsLinks(companyId: string, branchId?: string): Promise<Map<string, string>> {
  const query = posAdmin().from("branch_settings").select("branch_id, settings").eq("company_id", companyId);
  const { data, error } = await (branchId ? query.eq("branch_id", branchId) : query);
  if (error) throw new Error("server");
  const links = new Map<string, string>();
  for (const row of data) {
    const link = normalizeSettings(row.settings).adsUrl;
    if (link) links.set(row.branch_id, link);
  }
  return links;
}

function managedBranch(row: BranchRow, userIds: string[], adsUrl?: string): ManagedBranch {
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    active: row.active,
    userIds,
    ...(row.code ? { code: row.code } : {}),
    ...(row.address ? { address: row.address } : {}),
    ...(adsUrl ? { adsUrl } : {}),
  };
}

async function branchUserIds(branchId: string): Promise<string[]> {
  const { data, error } = await posAdmin()
    .from("user_branches")
    .select("user_id")
    .eq("branch_id", branchId);
  if (error) throw new Error("server");
  return data.map((row) => row.user_id);
}

export async function loadManagedBranch(
  companyId: string,
  branchId: string,
): Promise<ManagedBranch> {
  const { data, error } = await posAdmin()
    .from("branches")
    .select("*")
    .eq("company_id", companyId)
    .eq("id", branchId)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
  const [userIds, ads] = await Promise.all([branchUserIds(branchId), branchAdsLinks(companyId, branchId)]);
  return managedBranch(data, userIds, ads.get(branchId));
}

export async function listManagedBranches(
  caller: CallerClient,
  userId: string,
  companyId: string,
): Promise<ManagedBranch[]> {
  await requireCompanyAdmin(caller, userId, companyId);
  const [branches, assignments, ads] = await Promise.all([
    posAdmin()
      .from("branches")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: true }),
    posAdmin().from("user_branches").select("branch_id, user_id").eq("company_id", companyId),
    branchAdsLinks(companyId),
  ]);
  if (branches.error || assignments.error) throw new Error("server");
  return branches.data.map((row) =>
    managedBranch(
      row,
      assignments.data.filter((item) => item.branch_id === row.id).map((item) => item.user_id),
      ads.get(row.id),
    ),
  );
}

export async function createBranch(
  caller: CallerClient,
  userId: string,
  companyId: string,
  input: BranchInput,
  licenseKey: string,
): Promise<ManagedBranch> {
  await requireCompanyAdmin(caller, userId, companyId);
  if (Object.keys(branchProblems(input, licenseKey)).length > 0) throw new Error("server");
  const branch = trimmedBranchInput(input);
  // The key is claimed and the branch created in one database step, so a key is never half-used.
  const { data, error } = await posAdmin().rpc("create_branch_with_license", {
    p_company_id: companyId,
    p_license_key: licenseKey.trim(),
    p_name: branch.name,
    p_code: branch.code,
    p_address: branch.address,
  });
  if (error || !data) {
    if (error?.message.includes("invalid_or_used_license")) throw new Error("invalid_license");
    throw new Error("server");
  }
  return loadManagedBranch(companyId, data);
}

export async function updateBranch(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  input: BranchInput & { active: boolean },
): Promise<ManagedBranch> {
  await requireCompanyAdmin(caller, userId, companyId);
  if (Object.keys(branchProblems(input)).length > 0) throw new Error("server");
  const branch = trimmedBranchInput(input);
  const { data, error } = await posAdmin()
    .from("branches")
    .update({
      name: branch.name,
      code: branch.code || null,
      address: branch.address || null,
      active: input.active,
    })
    .eq("company_id", companyId)
    .eq("id", branchId)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
  if (input.adsUrl !== undefined) await saveBranchAdsLink(companyId, branchId, input.adsUrl);
  return loadManagedBranch(companyId, branchId);
}

export async function savedBranchSettings(branchId: string): Promise<SystemSettings> {
  const { data, error } = await posAdmin()
    .from("branch_settings")
    .select("settings")
    .eq("branch_id", branchId)
    .maybeSingle();
  if (error) throw new Error("server");
  return normalizeSettings(data?.settings);
}

/** The one place a branch's ads link is written; the branch's other settings stay as they are. */
async function saveBranchAdsLink(companyId: string, branchId: string, link: string) {
  const { adsUrl: _before, ...rest } = await savedBranchSettings(branchId);
  const next = adsLink(link);
  const settings: SystemSettings = next ? { ...rest, adsUrl: next } : rest;
  const { error } = await posAdmin()
    .from("branch_settings")
    .upsert({ branch_id: branchId, company_id: companyId, settings }, { onConflict: "branch_id" });
  if (error) throw new Error("server");
}

export async function setBranchUsers(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  userIds: string[],
): Promise<ManagedBranch> {
  await requireCompanyAdmin(caller, userId, companyId);
  await loadManagedBranch(companyId, branchId);

  const wanted = [...new Set(userIds)];
  let assignable: string[] = [];
  if (wanted.length > 0) {
    const { data: members, error } = await posAdmin()
      .from("user_companies")
      .select("user_id, role")
      .eq("company_id", companyId)
      .in("user_id", wanted);
    if (error) throw new Error("server");
    // A user of another company can never be given a branch here.
    if (members.length !== wanted.length) throw new Error("forbidden");
    assignable = members.filter((row) => row.role !== "admin").map((row) => row.user_id);
  }

  const current = await branchUserIds(branchId);
  const added = assignable.filter((id) => !current.includes(id));
  const removed = current.filter((id) => !assignable.includes(id));
  if (added.length > 0) {
    const { error } = await posAdmin()
      .from("user_branches")
      .insert(added.map((id) => ({ user_id: id, branch_id: branchId, company_id: companyId })));
    if (error) throw new Error("server");
  }
  if (removed.length > 0) {
    const { error } = await posAdmin()
      .from("user_branches")
      .delete()
      .eq("branch_id", branchId)
      .in("user_id", removed);
    if (error) throw new Error("server");
  }
  return loadManagedBranch(companyId, branchId);
}

export async function requireCompanyAdmin(caller: CallerClient, userId: string, companyId: string) {
  const posCaller = caller as unknown as SupabaseClient<PosDatabase>;
  const { data, error } = await posCaller.schema("pos").rpc("has_staff_role", {
    _user_id: userId,
    _company_id: companyId,
    _role: "admin",
  });
  if (error || data !== true) throw new Error("forbidden");
}

/**
 * Permissions: the caller may open this website screen, by their role and what the company's admin
 * ticked for them. The membership is read with the caller's verified user id, never a sent role.
 */
export async function requireScreen(caller: CallerClient, userId: string, companyId: string, screen: ScreenKey) {
  const { data, error } = await posAdmin()
    .from("user_companies")
    .select("role, hidden_screens, extra_screens")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error("server");
  // No membership row of their own: only whoever already passes as the company's admin gets through.
  if (!data) return requireCompanyAdmin(caller, userId, companyId);
  if (!mayOpen(screen, { role: data.role, hiddenScreens: data.hidden_screens, extraScreens: data.extra_screens })) throw new Error("forbidden");
}

function optionalText(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

async function companyFromRow(row: CompanyRow): Promise<Company> {
  let logoUrl = optionalText(row.logo_url);
  if (logoUrl && !logoUrl.startsWith("/") && !/^https?:\/\//i.test(logoUrl)) {
    const { data, error } = await supabaseAdmin.storage
      .from("company-logos")
      .createSignedUrl(logoUrl, 60 * 60 * 24 * 7);
    if (error) throw new Error("server");
    logoUrl = data.signedUrl;
  }
  const code = optionalText(row.code);
  const businessType = optionalText(row.business_type);
  const registrationNumber = optionalText(row.registration_number);
  const vatRegistrationNumber = optionalText(row.vat_registration_number);
  const vatRegistrationName = optionalText(row.vat_registration_name);
  const email = optionalText(row.email);
  const phone = optionalText(row.phone);
  const address = optionalText(row.address);
  const city = optionalText(row.city);
  const country = optionalText(row.country);
  return {
    id: row.id,
    name: row.name,
    role: "admin",
    ...(code ? { code } : {}),
    ...(logoUrl ? { logoUrl } : {}),
    ...(businessType ? { businessType } : {}),
    ...(registrationNumber ? { registrationNumber } : {}),
    ...(vatRegistrationNumber ? { vatRegistrationNumber } : {}),
    ...(vatRegistrationName ? { vatRegistrationName } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(address ? { address } : {}),
    ...(city ? { city } : {}),
    ...(country ? { country } : {}),
  };
}

async function loadCompany(companyId: string): Promise<CompanyRow> {
  const { data, error } = await posAdmin()
    .from("companies")
    .select("*")
    .eq("id", companyId)
    .maybeSingle();
  if (error || !data) throw new Error("server");
  return data;
}

export async function getCompanyDetails(
  caller: CallerClient,
  userId: string,
  companyId: string,
): Promise<Company> {
  await requireCompanyAdmin(caller, userId, companyId);
  return companyFromRow(await loadCompany(companyId));
}

export async function updateCompanyDetails(
  caller: CallerClient,
  userId: string,
  companyId: string,
  input: CompanyDetailsInput,
): Promise<Company> {
  await requireCompanyAdmin(caller, userId, companyId);
  const details = trimmedCompanyDetails(input);
  const blank = (value: string) => value || null;
  const { data, error } = await posAdmin()
    .from("companies")
    .update({
      name: details.name,
      business_type: blank(details.businessType),
      registration_number: blank(details.registrationNumber),
      vat_registration_number: blank(details.vatRegistrationNumber),
      vat_registration_name: blank(details.vatRegistrationName),
      email: blank(details.email),
      phone: blank(details.phone),
      address: blank(details.address),
      city: blank(details.city),
      country: blank(details.country),
    })
    .eq("id", companyId)
    .select("*")
    .maybeSingle();
  if (error || !data) throw new Error("server");
  return companyFromRow(data);
}

export async function uploadCompanyLogo(
  caller: CallerClient,
  userId: string,
  companyId: string,
  logo: File,
): Promise<Company> {
  await requireCompanyAdmin(caller, userId, companyId);
  if (companyLogoProblem(logo)) throw new Error("invalid_logo");
  const extension = COMPANY_LOGO_EXTENSIONS[logo.type];
  if (!extension) throw new Error("invalid_logo");
  const path = `${companyId}/logo.${extension}`;
  const { error: uploadError } = await supabaseAdmin.storage
    .from("company-logos")
    .upload(path, await logo.arrayBuffer(), { contentType: logo.type, upsert: true });
  if (uploadError) throw new Error("server");
  const { data, error } = await posAdmin()
    .from("companies")
    .update({ logo_url: path })
    .eq("id", companyId)
    .select("*")
    .maybeSingle();
  if (error || !data) throw new Error("server");
  return companyFromRow(data);
}

async function requireFreeUsername(username: string) {
  const normalized = normalizeAuthUsername(username);
  const { data, error } = await posAdmin()
    .from("profiles")
    .select("id")
    .eq("username", normalized)
    .maybeSingle();
  if (error) throw new Error("server");
  if (data) throw new Error("username_taken");
}

function authCreateKind(error: { message: string; code?: string | undefined } | null): Error {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`.toLowerCase();
  return new Error(
    text.includes("already") || text.includes("exists") ? "username_taken" : "server",
  );
}

export async function verifyIssuedLicense(key: string): Promise<LicenseInfo> {
  const normalized = key.trim();
  const { data, error } = await posAdmin()
    .from("license_keys")
    .select("plan")
    .eq("key", normalized)
    .eq("active", true)
    .is("company_id", null)
    .is("branch_id", null)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("invalid_license");
  return { key: normalized, plan: data.plan };
}

export async function registerCompany(input: RegistrationInput): Promise<void> {
  await verifyIssuedLicense(input.licenseKey);
  const username = normalizeAuthUsername(input.admin.username);
  await requireFreeUsername(username);

  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email: usernameAuthEmail(username),
    password: input.admin.password,
    email_confirm: true,
    user_metadata: { username, full_name: input.owner.fullName.trim() },
  });
  if (createError || !created.user) throw authCreateKind(createError);

  const userId = created.user.id;
  const { error } = await posAdmin().rpc("register_company_with_license", {
    p_user_id: userId,
    p_license_key: input.licenseKey.trim(),
    p_company_name: input.company.name,
    p_business_type: input.company.businessType,
    p_company_phone: input.company.phone,
    p_address: input.company.address,
    p_city: input.company.city,
    p_country: input.company.country,
    p_branch_name: input.company.branchName,
    p_owner_name: input.owner.fullName,
    p_owner_email: input.owner.email,
    p_owner_phone: input.owner.phone,
  });
  if (error) {
    await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error.message.includes("invalid_or_used_license")) throw new Error("invalid_license");
    if (error.code === "23505") throw new Error("username_taken");
    throw new Error("server");
  }
}

export async function createStaffCardChallenge(cardNumber: string): Promise<{ tokenHash: string }> {
  const { data, error } = await posAdmin()
    .from("staff_cards")
    .select("user_id, profiles!inner(username, full_name, active)")
    .eq("card_number", normalizeCardNumber(cardNumber))
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("unknown_staff_card");

  const row = data as unknown as StaffRow;
  const profile = profileOf(row);
  if (profile.active === false) throw new Error("unknown_staff_card");
  const { data: memberships, error: membershipError } = await posAdmin()
    .from("user_companies")
    .select("id")
    .eq("user_id", row.user_id)
    .eq("active", true)
    .limit(1);
  if (membershipError) throw new Error("server");
  if (!memberships?.length) throw new Error("unknown_staff_card");

  const { data: link, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
    type: "magiclink",
    email: usernameAuthEmail(profile.username),
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) throw new Error("server");
  return { tokenHash };
}

/** The system admin sits above every company: never listed with, or managed as, a company's users. */
export async function systemAdminIds(): Promise<Set<string>> {
  const { data, error } = await posAdmin().from("user_roles").select("user_id").eq("role", "admin");
  if (error) throw new Error("server");
  return new Set(data.map((row) => row.user_id));
}

export async function refuseSystemAdmin(userId: string) {
  if ((await systemAdminIds()).has(userId)) throw new Error("forbidden");
}

export async function listCompanyUsers(
  caller: CallerClient,
  userId: string,
  companyId: string,
): Promise<StaffUser[]> {
  await requireCompanyAdmin(caller, userId, companyId);
  const { data, error } = await posAdmin()
    .from("user_companies")
    .select("user_id, role, active, hidden_screens, extra_screens, profiles!inner(username, full_name)")
    .eq("company_id", companyId)
    .order("created_at", { ascending: true });
  if (error) throw new Error("server");
  const { data: assignments, error: assignmentError } = await posAdmin()
    .from("user_branches")
    .select("branch_id, user_id")
    .eq("company_id", companyId);
  if (assignmentError) throw new Error("server");
  const hidden = await systemAdminIds();
  const rows = (data as unknown as StaffRow[]).filter((row) => !hidden.has(row.user_id));
  // Whose cash collection code is set up; the code's key itself never leaves the server here.
  const codes = await posAdmin()
    .from("user_authenticators")
    .select("user_id")
    .in("user_id", rows.map((row) => row.user_id))
    .not("confirmed_at", "is", null);
  if (codes.error) throw new Error("server");
  const ready = new Set(codes.data.map((row) => row.user_id));
  return rows.map((row) => ({
    ...staffFromRow(
      row,
      assignments.filter((item) => item.user_id === row.user_id).map((item) => item.branch_id),
    ),
    codeReady: ready.has(row.user_id),
  }));
}

export async function createCompanyUser(
  caller: CallerClient,
  adminUserId: string,
  companyId: string,
  input: NewStaffUser,
): Promise<StaffUser> {
  await requireCompanyAdmin(caller, adminUserId, companyId);
  const username = normalizeAuthUsername(input.username);
  const branchIds =
    input.role === "admin" ? [] : await requireCompanyBranches(companyId, input.branchIds ?? []);
  await requireFreeUsername(username);

  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email: usernameAuthEmail(username),
    password: input.password,
    email_confirm: true,
    user_metadata: { username, full_name: input.displayName.trim() },
  });
  if (createError || !created.user) throw authCreateKind(createError);

  const newId = created.user.id;
  const { data, error } = await posAdmin()
    .from("user_companies")
    .insert({ user_id: newId, company_id: companyId, role: input.role })
    .select("user_id, role, active, hidden_screens, extra_screens, profiles!inner(username, full_name)")
    .single();
  if (error || !data) {
    // Logged with the database's own reason, so a failed Add user can be traced.
    console.error("[users] could not link the new user to the company", error?.code, error?.message);
    await supabaseAdmin.auth.admin.deleteUser(newId);
    throw new Error(error?.code === "23505" ? "username_taken" : "server");
  }
  if (branchIds.length > 0) {
    const { error: branchError } = await posAdmin()
      .from("user_branches")
      .insert(branchIds.map((id) => ({ user_id: newId, branch_id: id, company_id: companyId })));
    if (branchError) {
      await supabaseAdmin.auth.admin.deleteUser(newId);
      throw new Error("server");
    }
  }
  return staffFromRow(data as unknown as StaffRow, branchIds);
}

export async function setCompanyUserActive(
  caller: CallerClient,
  adminUserId: string,
  companyId: string,
  userId: string,
  active: boolean,
): Promise<StaffUser> {
  await requireCompanyAdmin(caller, adminUserId, companyId);
  if (adminUserId === userId && !active) throw new Error("forbidden");
  await refuseSystemAdmin(userId);

  const { data, error } = await posAdmin()
    .from("user_companies")
    .update({ active })
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .select("user_id, role, active, hidden_screens, extra_screens, profiles!inner(username, full_name)")
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
  return staffFromRow(data as unknown as StaffRow, await userBranchIds(companyId, userId));
}

/** Permissions: the company's admin saves the screens another user may open. Never their own, never the system admin's. */
export async function setCompanyUserScreens(
  caller: CallerClient,
  adminUserId: string,
  companyId: string,
  userId: string,
  ticked: string[],
): Promise<StaffUser> {
  await requireCompanyAdmin(caller, adminUserId, companyId);
  if (adminUserId === userId) throw new Error("forbidden");
  await refuseSystemAdmin(userId);
  const member = await posAdmin().from("user_companies").select("role").eq("company_id", companyId).eq("user_id", userId).maybeSingle();
  if (member.error) throw new Error("server");
  if (!member.data) throw new Error("forbidden");
  // The role decides which boxes exist; a screen it cannot be given is dropped here, not trusted.
  const { hidden, extra } = screenChoice(member.data.role, ticked);
  const { data, error } = await posAdmin()
    .from("user_companies")
    .update({ hidden_screens: hidden, extra_screens: extra })
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .select("user_id, role, active, hidden_screens, extra_screens, profiles!inner(username, full_name)")
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
  return staffFromRow(data as unknown as StaffRow, await userBranchIds(companyId, userId));
}

/** What the database refused a move or a company choice for, as the kind the screens explain. */
export function memberChangeKind(message: string | undefined): string {
  const kinds = ["already_member", "user_shift_open", "user_held_orders", "no_company", "forbidden"];
  return kinds.find((kind) => message?.includes(kind)) ?? "server";
}

/**
 * Moves a manager or cashier to another company. The caller must be the admin of both companies;
 * the database moves the membership and the branches in one step and refuses an admin, a user with
 * an open shift or held orders, and a branch of any other company.
 */
export async function moveCompanyUser(
  caller: CallerClient,
  adminUserId: string,
  companyId: string,
  userId: string,
  targetCompanyId: string,
  branchIds: string[],
): Promise<void> {
  await requireCompanyAdmin(caller, adminUserId, companyId);
  await requireCompanyAdmin(caller, adminUserId, targetCompanyId);
  if (adminUserId === userId) throw new Error("forbidden");
  if (Object.keys(moveProblems({ currentId: companyId, targetId: targetCompanyId, branchIds })).length > 0) throw new Error("forbidden");
  const { error } = await posAdmin().rpc("move_user_to_company", {
    p_actor: adminUserId,
    p_user_id: userId,
    p_from: companyId,
    p_to: targetCompanyId,
    p_branch_ids: [...new Set(branchIds)],
  });
  if (error) {
    const kind = memberChangeKind(error.message);
    if (kind === "server") console.error("[users] could not move the user", error.code, error.message);
    throw new Error(kind);
  }
}

export async function setCompanyUserPassword(
  caller: CallerClient,
  adminUserId: string,
  companyId: string,
  userId: string,
  password: string,
): Promise<void> {
  await requireCompanyAdmin(caller, adminUserId, companyId);
  // The system admin changes their own password in the Danger Zone, nobody else's screen can.
  await refuseSystemAdmin(userId);

  // Never let an admin of one company reset an unrelated Supabase account.
  const { data: membership, error: membershipError } = await posAdmin()
    .from("user_companies")
    .select("id")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .maybeSingle();
  if (membershipError) throw new Error("server");
  if (!membership) throw new Error("forbidden");

  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
  if (error) throw new Error("server");
}

/** Saved settings may hold printer names and templates, never files; this keeps a row small. */
const BRANCH_SETTINGS_MAX_BYTES = 64 * 1024;

export async function saveBranchSettings(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  input: unknown,
): Promise<SystemSettings> {
  await requireCompanyAdmin(caller, userId, companyId);
  // Refuses a branch of another company before anything is written.
  await loadManagedBranch(companyId, branchId);
  // The ads link is set on Branches only: whatever a till sends, the saved link stays.
  const { adsUrl: _sent, ...sent } = normalizeSettings(input);
  const kept = (await savedBranchSettings(branchId)).adsUrl;
  const settings: SystemSettings = kept ? { ...sent, adsUrl: kept } : sent;
  if (JSON.stringify(settings).length > BRANCH_SETTINGS_MAX_BYTES) throw new Error("server");
  const { error } = await posAdmin()
    .from("branch_settings")
    .upsert({ branch_id: branchId, company_id: companyId, settings }, { onConflict: "branch_id" });
  if (error) throw new Error("server");
  return settings;
}
