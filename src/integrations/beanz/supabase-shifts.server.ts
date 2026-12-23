/**
 * Cashier shifts. A shift belongs to one cashier in one branch; a sale is saved only while that cashier's shift
 * is open. Shift records are reached only here, after the caller's access to the branch is checked.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { awaitsConfirmation, buildShift, type DeviceShift, type OutgoingCash, handedCash, type IncomingCash, mayCollect, maySell, type OpenShiftBranch, openShiftBranches, sameCash, type Shift, type ShiftTotal, type WaitingHandover } from "@/pos/shifts";
import { authenticatorLink, matchingStep, newSecret } from "@/pos/totp";

import type { PosDatabase, ShiftRow } from "./pos-database";
import { posAdmin, refuseSystemAdmin, requireCompanyAdmin } from "./supabase-admin.server";
import { fingerprint } from "./supabase-devices.server";

type CallerClient = SupabaseClient<Database>;
const asCaller = (caller: CallerClient) =>
  (caller as unknown as SupabaseClient<PosDatabase>).schema("pos");

async function requireBranch(caller: CallerClient, companyId: string, branchId: string) {
  const { data, error } = await asCaller(caller)
    .from("branches")
    .select("id")
    .eq("id", branchId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
}

async function withTotals(rows: ShiftRow[]): Promise<Shift[]> {
  if (rows.length === 0) return [];
  const { data, error } = await posAdmin().rpc("shift_totals", {
    p_shift_ids: rows.map((row) => row.id),
  });
  if (error) throw new Error("server");
  return rows.map((row) => {
    const totals: ShiftTotal[] = data
      .filter((total) => total.shift_id === row.id)
      .map((total) => ({
        kind: total.kind,
        method: total.method,
        platform: total.platform,
        count: Number(total.sales_count),
        amount: Number(total.amount),
      }));
    return buildShift(
      {
        id: row.id,
        branchId: row.branch_id,
        cashierId: row.user_id,
        cashierName: row.user_name,
        status: row.status,
        openedAt: new Date(row.opened_at).toISOString(),
        closedAt: row.closed_at ? new Date(row.closed_at).toISOString() : null,
        openingCash: Number(row.opening_cash),
        countedCash: row.counted_cash === null ? null : Number(row.counted_cash),
        note: row.note ?? "",
        openedFromName: row.opening_from_shift_id ? (row.opening_from_name ?? "") : null,
        closedByName: row.closed_by_user_id ? (row.closed_by_name ?? "") : null,
        refusedName: row.blocked_at ? (row.blocked_user_name ?? "") : null,
        handover: row.close_method
          ? {
              kind: row.close_method,
              toName: row.handover_user_name ?? "",
              status: row.handover_status === "pending" ? "pending" : "received",
              receivedCash: row.received_cash === null ? null : Number(row.received_cash),
              correctedCash: row.handover_cash === null ? null : Number(row.handover_cash),
              correctionReason: row.handover_reason ?? "",
              correctedByName: row.handover_fixed_by_user_id ? (row.handover_fixed_by_name ?? "") : null,
            }
          : null,
      },
      totals,
    );
  });
}

async function openRow(userId: string, branchId: string): Promise<ShiftRow | null> {
  const { data, error } = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("branch_id", branchId)
    .eq("user_id", userId)
    .eq("status", "open")
    .maybeSingle();
  if (error) throw new Error("server");
  return data;
}

export interface ShiftPerson {
  id: string;
  name: string;
}
export interface ShiftPeople {
  /** Authorized persons who may collect the cash; `ready` once their authenticator is set up. */
  collectors: (ShiftPerson & { ready: boolean })[];
  /** Everyone else working in the branch, who may take over the cash for their own shift. */
  cashiers: ShiftPerson[];
}

type Member = ShiftPerson & { role: string };

/** The active users of the branch other than the caller: the company's admins, and anyone assigned to the branch. */
async function branchMembers(userId: string, companyId: string, branchId: string): Promise<Member[]> {
  const [members, assigned] = await Promise.all([
    posAdmin().from("user_companies").select("user_id, role").eq("company_id", companyId).eq("active", true),
    posAdmin().from("user_branches").select("user_id").eq("branch_id", branchId),
  ]);
  if (members.error || assigned.error) throw new Error("server");
  const inBranch = new Set(assigned.data.map((row) => row.user_id));
  const rows = members.data.filter((row) => row.user_id !== userId && (row.role === "admin" || inBranch.has(row.user_id)));
  if (rows.length === 0) return [];
  const profiles = await posAdmin()
    .from("profiles")
    .select("id, username, full_name")
    .in("id", rows.map((row) => row.user_id));
  if (profiles.error) throw new Error("server");
  const names = new Map(profiles.data.map((row) => [row.id, row.full_name?.trim() || row.username || ""]));
  return rows
    .map((row) => ({ id: row.user_id, role: row.role, name: names.get(row.user_id) ?? "" }))
    .filter((row) => row.name)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Who the caller may hand the drawer's cash to when closing their shift in the branch. */
export async function shiftPeople(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  /** A manager force closing another cashier's shift: the people are those that cashier could hand over to. */
  forShiftId?: string,
): Promise<ShiftPeople> {
  await requireBranch(caller, companyId, branchId);
  const owner = forShiftId ? (await forceTarget(caller, userId, companyId, branchId, forShiftId)).user_id : userId;
  const members = await branchMembers(owner, companyId, branchId);
  const collectors = members.filter((row) => mayCollect(row.role));
  let ready = new Set<string>();
  if (collectors.length > 0) {
    const { data, error } = await posAdmin()
      .from("user_authenticators")
      .select("user_id")
      .in("user_id", collectors.map((row) => row.id))
      .not("confirmed_at", "is", null);
    if (error) throw new Error("server");
    ready = new Set(data.map((row) => row.user_id));
  }
  return {
    collectors: collectors.map(({ id, name }) => ({ id, name, ready: ready.has(id) })),
    // A manager never opens a shift, so the cash is never handed to one as the next cashier.
    cashiers: members.filter((row) => maySell(row.role)).map(({ id, name }) => ({ id, name })),
  };
}

async function pendingRow(userId: string, branchId: string): Promise<ShiftRow | null> {
  const { data, error } = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("branch_id", branchId)
    .eq("handover_user_id", userId)
    .eq("handover_status", "pending")
    .maybeSingle();
  if (error) throw new Error("server");
  return data;
}

/** Cash a cashier handed to the caller in this branch that they have not confirmed yet; null when none. */
export async function incomingCash(caller: CallerClient, userId: string, companyId: string, branchId: string): Promise<IncomingCash | null> {
  await requireBranch(caller, companyId, branchId);
  const row = await pendingRow(userId, branchId);
  return row ? waiting(row) : null;
}

/** The caller's own closed shift whose cash, handed to the next cashier, still waits to be confirmed; null when none. */
async function unconfirmedRow(userId: string, branchId: string): Promise<ShiftRow | null> {
  const { data, error } = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("branch_id", branchId)
    .eq("user_id", userId)
    .eq("status", "closed")
    .eq("handover_status", "pending")
    .order("closed_at", { ascending: false })
    .limit(20);
  if (error) throw new Error("server");
  return (
    data.find((row) =>
      awaitsConfirmation({
        kind: row.close_method === "transferred" ? "transferred" : row.close_method === "collected" ? "collected" : null,
        status: "pending",
        forced: row.closed_by_user_id !== null,
      }),
    ) ?? null
  );
}

/** Cash the caller handed to the next cashier that is not confirmed yet: they take it back before selling again. */
export async function outgoingCash(caller: CallerClient, userId: string, companyId: string, branchId: string): Promise<OutgoingCash | null> {
  await requireBranch(caller, companyId, branchId);
  const row = await unconfirmedRow(userId, branchId);
  return row
    ? { shiftId: row.id, toName: row.handover_user_name ?? "", amount: handed(row), closedAt: new Date(row.closed_at ?? row.updated_at).toISOString() }
    : null;
}

/**
 * The closing cashier takes back the cash the next cashier has not confirmed: the close is undone and the same
 * shift carries on, with its sales, on the till they are signed in on. Once the cash is confirmed there is nothing
 * to take back.
 */
export async function takeBackHandover(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  shiftId: string,
  deviceId?: string,
): Promise<Shift> {
  await requireBranch(caller, companyId, branchId);
  const existing = await openRow(userId, branchId);
  if (existing) return (await withTotals([existing]))[0]!;
  const row = await unconfirmedRow(userId, branchId);
  if (!row || row.id !== shiftId) throw new Error("handover_changed");
  const deviceHash = deviceId ? await fingerprint(deviceId) : row.device_hash;
  if (deviceHash && (await deviceRow(branchId, deviceHash))) throw new Error("device_shift_open");
  const { data, error } = await posAdmin()
    .from("shifts")
    .update({
      status: "open",
      counted_cash: null,
      closed_at: null,
      note: null,
      close_method: null,
      handover_user_id: null,
      handover_user_name: null,
      handover_status: null,
      handover_cash: null,
      handover_reason: null,
      handover_fixed_by_user_id: null,
      handover_fixed_by_name: null,
      handover_fixed_at: null,
      device_hash: deviceHash,
      blocked_at: null,
      blocked_user_name: null,
    })
    .eq("id", row.id)
    .eq("user_id", userId)
    .eq("status", "closed")
    .eq("handover_status", "pending")
    .is("closed_by_user_id", null)
    .select("*")
    .maybeSingle();
  // Another cashier opened a shift on this till in the same moment.
  if (error) throw new Error(error.code === "23505" ? "device_shift_open" : "server");
  // The next cashier confirmed the cash in the same moment.
  if (!data) throw new Error("handover_changed");
  return (await withTotals([data]))[0]!;
}

const handed = (row: ShiftRow) => handedCash(Number(row.counted_cash ?? 0), row.handover_cash === null ? null : Number(row.handover_cash));

function waiting(row: ShiftRow): WaitingHandover {
  return {
    shiftId: row.id,
    fromName: row.user_name,
    toName: row.handover_user_name ?? "",
    amount: handed(row),
    countedCash: Number(row.counted_cash ?? 0),
    correctedByName: row.handover_fixed_by_user_id ? (row.handover_fixed_by_name ?? "") : null,
    reason: row.handover_reason ?? "",
    closedAt: new Date(row.closed_at ?? row.updated_at).toISOString(),
  };
}

/** For an admin or manager: the cash handed to a next cashier in the branch that still waits for them. */
export async function waitingHandovers(caller: CallerClient, userId: string, companyId: string, branchId: string): Promise<WaitingHandover[]> {
  await requireBranch(caller, companyId, branchId);
  if (!mayCollect(await companyRole(caller, userId, companyId))) throw new Error("forbidden");
  const { data, error } = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("company_id", companyId)
    .eq("branch_id", branchId)
    .eq("handover_status", "pending")
    .order("closed_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("server");
  return data.map(waiting);
}

/**
 * The cash box does not hold what the closing cashier counted: an admin or manager, never the giver or the
 * receiver, sets the amount found and says why. The next cashier then opens with exactly that amount.
 */
export async function correctHandover(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  shiftId: string,
  input: { amount: number; reason: string },
): Promise<WaitingHandover> {
  await requireBranch(caller, companyId, branchId);
  if (!mayCollect(await companyRole(caller, userId, companyId))) throw new Error("forbidden");
  const reason = input.reason.trim();
  if (!reason) throw new Error("server");
  const found = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("id", shiftId)
    .eq("company_id", companyId)
    .eq("branch_id", branchId)
    .eq("handover_status", "pending")
    .maybeSingle();
  if (found.error) throw new Error("server");
  if (!found.data) throw new Error("handover_changed");
  // Nobody corrects cash they gave or are about to receive.
  if (found.data.user_id === userId || found.data.handover_user_id === userId) throw new Error("forbidden");
  const profile = await posAdmin().from("profiles").select("username, full_name").eq("id", userId).maybeSingle();
  if (profile.error) throw new Error("server");
  const { data, error } = await posAdmin()
    .from("shifts")
    .update({
      handover_cash: input.amount,
      handover_reason: reason,
      handover_fixed_by_user_id: userId,
      handover_fixed_by_name: profile.data?.full_name?.trim() || profile.data?.username || "",
      handover_fixed_at: new Date().toISOString(),
    })
    .eq("id", shiftId)
    .eq("handover_status", "pending")
    .select("*")
    .maybeSingle();
  if (error) throw new Error("server");
  // The next cashier confirmed it in the same moment.
  if (!data) throw new Error("handover_changed");
  return waiting(data);
}

/** Checks an authorized person's code; a code is accepted once. */
async function requireCode(collectorId: string, code: string): Promise<void> {
  const { data, error } = await posAdmin()
    .from("user_authenticators")
    .select("secret, last_step, confirmed_at")
    .eq("user_id", collectorId)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data?.confirmed_at) throw new Error("authenticator_not_set");
  const step = await matchingStep(data.secret, code.trim(), Date.now(), Number(data.last_step));
  if (step === null) throw new Error("invalid_code");
  const used = await posAdmin()
    .from("user_authenticators")
    .update({ last_step: step })
    .eq("user_id", collectorId)
    .lt("last_step", step)
    .select("user_id");
  if (used.error) throw new Error("server");
  // The same code was used a moment ago by another request.
  if (used.data.length === 0) throw new Error("invalid_code");
}

async function companyRole(caller: CallerClient, userId: string, companyId: string): Promise<string> {
  const { data, error } = await asCaller(caller)
    .from("user_companies")
    .select("role")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("forbidden");
  return data.role;
}

/** Whether the caller may collect cash in this company, and whether their authenticator is set up. */
export async function authenticatorState(caller: CallerClient, userId: string, companyId: string): Promise<{ allowed: boolean; ready: boolean }> {
  const allowed = mayCollect(await companyRole(caller, userId, companyId));
  const { data, error } = await posAdmin().from("user_authenticators").select("confirmed_at").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("server");
  return { allowed, ready: Boolean(data?.confirmed_at) };
}

/**
 * Whose authenticator may be set up by whom, on the website only: an admin or manager their own, and the company's
 * admin any other admin's or manager's of that company.
 */
async function requireCodeAccess(caller: CallerClient, callerId: string, companyId: string, targetId: string): Promise<void> {
  if (targetId === callerId) {
    if (!mayCollect(await companyRole(caller, callerId, companyId))) throw new Error("forbidden");
    return;
  }
  await requireCompanyAdmin(caller, callerId, companyId);
  await refuseSystemAdmin(targetId);
  const { data, error } = await posAdmin()
    .from("user_companies")
    .select("role")
    .eq("company_id", companyId)
    .eq("user_id", targetId)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data || !mayCollect(data.role)) throw new Error("forbidden");
}

/**
 * Starts (or restarts) a person's authenticator: a new secret key that works only after it is confirmed with a
 * code. Until then an earlier key no longer collects cash either.
 */
export async function startAuthenticator(
  caller: CallerClient,
  callerId: string,
  companyId: string,
  targetId: string,
): Promise<{ secret: string; link: string }> {
  await requireCodeAccess(caller, callerId, companyId, targetId);
  const [profile, branding] = await Promise.all([
    posAdmin().from("profiles").select("username").eq("id", targetId).maybeSingle(),
    posAdmin().from("system_branding").select("name").maybeSingle(),
  ]);
  if (profile.error) throw new Error("server");
  const secret = newSecret();
  const saved = await posAdmin()
    .from("user_authenticators")
    .upsert({ user_id: targetId, secret, confirmed_at: null, last_step: 0 }, { onConflict: "user_id" });
  if (saved.error) throw new Error("server");
  return { secret, link: authenticatorLink(secret, profile.data?.username || "user", branding.data?.name?.trim() || "BeanzPOS") };
}

/** Turns a person's new authenticator on once a code it shows is typed. */
export async function confirmAuthenticator(
  caller: CallerClient,
  callerId: string,
  companyId: string,
  targetId: string,
  code: string,
): Promise<void> {
  await requireCodeAccess(caller, callerId, companyId, targetId);
  const { data, error } = await posAdmin().from("user_authenticators").select("secret, last_step").eq("user_id", targetId).maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("authenticator_not_set");
  const step = await matchingStep(data.secret, code.trim(), Date.now(), Number(data.last_step));
  if (step === null) throw new Error("invalid_code");
  const saved = await posAdmin()
    .from("user_authenticators")
    .update({ confirmed_at: new Date().toISOString(), last_step: step })
    .eq("user_id", targetId);
  if (saved.error) throw new Error("server");
}

/** Refuses a sale from a cashier who has no open shift in the branch, and from a manager, who never sells. */
export async function requireOpenShift(userId: string, branchId: string): Promise<void> {
  const row = await openRow(userId, branchId);
  if (!row) throw new Error("shift_not_open");
  const { data, error } = await posAdmin()
    .from("user_companies")
    .select("role")
    .eq("user_id", userId)
    .eq("company_id", row.company_id)
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data || !maySell(data.role)) throw new Error("shift_not_allowed");
}

/** The caller's own open shift in the branch, with its sales so far; null when none is open. */
export async function currentShift(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
): Promise<Shift | null> {
  await requireBranch(caller, companyId, branchId);
  const row = await openRow(userId, branchId);
  return row ? ((await withTotals([row]))[0] ?? null) : null;
}

/**
 * Opens the caller's shift with the cash in the drawer. With `fromShiftId` the caller confirms the cash the previous
 * cashier handed over, and the opening cash must be exactly that amount (as corrected by a manager, when it was):
 * the receiver never changes it. A shift already open is given back unchanged.
 */
export async function openShift(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  openingCash: number,
  fromShiftId?: string,
  /** The till device the shift is opened on; a device holds one open shift at a time. */
  deviceId?: string,
): Promise<Shift> {
  await requireBranch(caller, companyId, branchId);
  const existing = await openRow(userId, branchId);
  if (existing) return (await withTotals([existing]))[0]!;
  if (!maySell(await companyRole(caller, userId, companyId))) throw new Error("shift_not_allowed");
  // Their last shift's cash is not confirmed by the next cashier yet: they take it back instead of opening another.
  if (await unconfirmedRow(userId, branchId)) throw new Error("handover_unconfirmed");
  const deviceHash = deviceId ? await fingerprint(deviceId) : null;
  if (deviceHash && (await deviceRow(branchId, deviceHash))) throw new Error("device_shift_open");
  let from: ShiftRow | null = null;
  if (fromShiftId) {
    const due = await pendingRow(userId, branchId);
    if (due && due.id === fromShiftId && !sameCash(openingCash, handed(due))) throw new Error("handover_amount");
    // The handover is claimed first, so it is confirmed once even when the button is tapped twice; a correction
    // made in the same moment leaves it unclaimed, and the cashier is shown the new amount.
    const claim = posAdmin()
      .from("shifts")
      .update({ handover_status: "received", received_cash: openingCash, received_at: new Date().toISOString() })
      .eq("id", fromShiftId)
      .eq("branch_id", branchId)
      .eq("handover_user_id", userId)
      .eq("handover_status", "pending");
    const claimed = await (due?.handover_cash == null ? claim.is("handover_cash", null) : claim.eq("handover_cash", due.handover_cash))
      .select("*")
      .maybeSingle();
    if (claimed.error) throw new Error("server");
    if (!claimed.data) {
      const raced = await openRow(userId, branchId);
      if (raced) return (await withTotals([raced]))[0]!;
      throw new Error("handover_changed");
    }
    from = claimed.data;
  }
  const profile = await posAdmin()
    .from("profiles")
    .select("username, full_name")
    .eq("id", userId)
    .maybeSingle();
  if (profile.error) throw new Error("server");
  const { data, error } = await posAdmin()
    .from("shifts")
    .insert({
      company_id: companyId,
      branch_id: branchId,
      user_id: userId,
      user_name: profile.data?.full_name?.trim() || profile.data?.username || "",
      opening_cash: openingCash,
      device_hash: deviceHash,
      ...(from ? { opening_from_shift_id: from.id, opening_from_name: from.user_name } : {}),
    })
    .select("*")
    .single();
  if (error || !data) {
    if (from) {
      // The shift did not open, so the cash is still waiting to be confirmed.
      await posAdmin()
        .from("shifts")
        .update({ handover_status: "pending", received_cash: null, received_at: null })
        .eq("id", from.id);
    }
    // Two taps at once: the other one opened it.
    const raced = await openRow(userId, branchId);
    if (raced) return (await withTotals([raced]))[0]!;
    // Another cashier opened theirs on this device in the same moment.
    if (deviceHash && (await deviceRow(branchId, deviceHash))) throw new Error("device_shift_open");
    throw new Error("server");
  }
  return (await withTotals([data]))[0]!;
}

async function deviceRow(branchId: string, deviceHash: string): Promise<ShiftRow | null> {
  const { data, error } = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("branch_id", branchId)
    .eq("device_hash", deviceHash)
    .eq("status", "open")
    .maybeSingle();
  if (error) throw new Error("server");
  return data;
}

/** Another cashier's shift still open on this till device; null when the device is free or the shift is the caller's. */
export async function deviceShift(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  deviceId: string,
): Promise<DeviceShift | null> {
  await requireBranch(caller, companyId, branchId);
  const row = await deviceRow(branchId, await fingerprint(deviceId));
  if (!row || row.user_id === userId) return null;
  let refused = row.blocked_at !== null;
  // A cashier is kept off the till by this shift: that is what lets an admin or manager force close it.
  if (!refused && !mayCollect(await companyRole(caller, userId, companyId))) {
    const profile = await posAdmin().from("profiles").select("full_name, username").eq("id", userId).maybeSingle();
    if (profile.error) throw new Error("server");
    const saved = await posAdmin()
      .from("shifts")
      .update({
        blocked_at: new Date().toISOString(),
        blocked_user_name: profile.data?.full_name?.trim() || profile.data?.username || "",
      })
      .eq("id", row.id)
      .eq("status", "open")
      .is("blocked_at", null);
    if (saved.error) throw new Error("server");
    refused = true;
  }
  return { id: row.id, cashierName: row.user_name, openedAt: new Date(row.opened_at).toISOString(), refused };
}

/** Another cashier's open shift in the branch, which the caller, an admin or manager who sees that branch, may force close. */
async function forceTarget(caller: CallerClient, userId: string, companyId: string, branchId: string, shiftId: string): Promise<ShiftRow> {
  if (!mayCollect(await companyRole(caller, userId, companyId))) throw new Error("forbidden");
  const { data, error } = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("id", shiftId)
    .eq("branch_id", branchId)
    .eq("company_id", companyId)
    .eq("status", "open")
    .maybeSingle();
  if (error) throw new Error("server");
  if (!data) throw new Error("shift_not_open");
  // Your own shift is closed the normal way, by counting your own drawer.
  if (data.user_id === userId) throw new Error("forbidden");
  return data;
}

/**
 * For an admin or manager: every shift open right now in the company's branches they may see, with its figures,
 * grouped by branch. Branches with no open shift are left out.
 */
export async function openShifts(caller: CallerClient, userId: string, companyId: string): Promise<OpenShiftBranch[]> {
  if (!mayCollect(await companyRole(caller, userId, companyId))) throw new Error("forbidden");
  // The caller's own view of the branches: an admin sees all of the company's, a manager those assigned.
  const branches = await asCaller(caller).from("branches").select("id, name").eq("company_id", companyId);
  if (branches.error) throw new Error("server");
  if (branches.data.length === 0) return [];
  const { data, error } = await posAdmin()
    .from("shifts")
    .select("*")
    .eq("company_id", companyId)
    .eq("status", "open")
    .in("branch_id", branches.data.map((row) => row.id))
    .order("opened_at", { ascending: true })
    .limit(500);
  if (error) throw new Error("server");
  return openShiftBranches(branches.data, await withTotals(data), userId);
}

/** The branch's open shifts as cash boxes a purchase can be paid from, with what each should hold now. */
export async function openCashBoxes(companyId: string, branchId: string): Promise<{ shiftId: string; cashierName: string; cash: number }[]> {
  const { data, error } = await posAdmin().from("shifts").select("*").eq("company_id", companyId).eq("branch_id", branchId).eq("status", "open").order("opened_at", { ascending: true }).limit(200);
  if (error) throw new Error("server");
  return (await withTotals(data)).map((shift) => ({ shiftId: shift.id, cashierName: shift.cashierName, cash: shift.expectedCash }));
}

/** The figures of another cashier's open shift, for the admin or manager about to force close it. */
export async function forceShift(caller: CallerClient, userId: string, companyId: string, branchId: string, shiftId: string): Promise<Shift> {
  await requireBranch(caller, companyId, branchId);
  return (await withTotals([await forceTarget(caller, userId, companyId, branchId, shiftId)]))[0]!;
}

/**
 * A cashier left with their shift open: an admin or manager closes it for them with the cash counted in the
 * drawer, and the cash goes to an authorized person (with their code) or to the next cashier. Orders the cashier
 * left on hold stay on hold for the branch.
 */
export async function forceCloseShift(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  shiftId: string,
  input: { countedCash: number; note: string; handover: CloseHandover },
): Promise<Shift> {
  await requireBranch(caller, companyId, branchId);
  const open = await forceTarget(caller, userId, companyId, branchId, shiftId);
  const fields = await handoverFields(open.user_id, companyId, branchId, input.handover, input.countedCash);
  const profile = await posAdmin().from("profiles").select("username, full_name").eq("id", userId).maybeSingle();
  if (profile.error) throw new Error("server");
  const { data, error } = await posAdmin()
    .from("shifts")
    .update({
      status: "closed",
      counted_cash: input.countedCash,
      closed_at: new Date().toISOString(),
      note: input.note.trim() || null,
      closed_by_user_id: userId,
      closed_by_name: profile.data?.full_name?.trim() || profile.data?.username || "",
      ...fields,
    })
    .eq("id", open.id)
    .eq("status", "open")
    .select("*")
    .maybeSingle();
  if (error) throw new Error(error.code === "23505" ? "handover_waiting" : "server");
  if (!data) throw new Error("shift_not_open");
  return (await withTotals([data]))[0]!;
}

/** Where a closing shift's cash goes, checked: the person works in the branch, and a collector proves it with their code. */
async function handoverFields(
  ownerId: string,
  companyId: string,
  branchId: string,
  handover: CloseHandover,
  countedCash: number,
): Promise<Partial<ShiftRow>> {
  const members = await branchMembers(ownerId, companyId, branchId);
  const person = members.find((row) => row.id === handover.userId);
  if (!person) throw new Error("forbidden");
  if (handover.kind === "collected") {
    if (!mayCollect(person.role)) throw new Error("forbidden");
    await requireCode(person.id, handover.code);
    return {
      close_method: "collected",
      handover_user_id: person.id,
      handover_user_name: person.name,
      handover_status: "received",
      received_cash: countedCash,
      received_at: new Date().toISOString(),
    };
  }
  // The next cashier confirms the cash by opening a shift, which a manager never does.
  if (!maySell(person.role)) throw new Error("forbidden");
  // One handover waits for a cashier at a time, so each is confirmed against its own amount.
  if (await pendingRow(person.id, branchId)) throw new Error("handover_waiting");
  return {
    close_method: "transferred",
    handover_user_id: person.id,
    handover_user_name: person.name,
    handover_status: "pending",
  };
}

export type CloseHandover =
  /** An authorized person takes the cash and proves it with the code on their phone. */
  | { kind: "collected"; userId: string; code: string }
  /** The next cashier takes the cash and confirms it when opening their shift. */
  | { kind: "transferred"; userId: string };

/**
 * Closes the caller's open shift with the cash they counted; the answer carries the expected cash and the
 * difference. The cash goes to an authorized person or to the next cashier; a close without either is the older
 * website box and older app builds.
 */
export async function closeShift(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  input: { countedCash: number; note: string; handover?: CloseHandover | undefined },
): Promise<Shift> {
  await requireBranch(caller, companyId, branchId);
  const open = await openRow(userId, branchId);
  if (!open) throw new Error("shift_not_open");
  // An order the cashier put on hold is unfinished work of this shift: it is completed or cleared first.
  const held = await posAdmin()
    .from("held_orders")
    .select("id", { count: "exact", head: true })
    .eq("branch_id", branchId)
    .eq("held_by", userId);
  if (held.error) throw new Error("server");
  if ((held.count ?? 0) > 0) throw new Error("held_orders_open");
  const fields = input.handover ? await handoverFields(userId, companyId, branchId, input.handover, input.countedCash) : {};
  const { data, error } = await posAdmin()
    .from("shifts")
    .update({
      status: "closed",
      counted_cash: input.countedCash,
      closed_at: new Date().toISOString(),
      note: input.note.trim() || null,
      ...fields,
    })
    .eq("id", open.id)
    .eq("status", "open")
    .select("*")
    .maybeSingle();
  // Two cashiers picked the same next cashier at the same moment.
  if (error) throw new Error(error.code === "23505" ? "handover_waiting" : "server");
  if (!data) throw new Error("shift_not_open");
  return (await withTotals([data]))[0]!;
}

/**
 * Shifts opened between two moments, newest first: the company's admin sees every cashier's, in every branch or
 * one; a manager sees every cashier's in the open branch; anyone else sees their own there.
 */
export async function listShifts(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  filter: { from: string; to: string; onlyBranchId?: string | undefined; own?: "yes" | undefined },
): Promise<Shift[]> {
  await requireBranch(caller, companyId, branchId);
  const membership = await asCaller(caller)
    .from("user_companies")
    .select("role")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    .eq("active", true)
    .maybeSingle();
  if (membership.error) throw new Error("server");
  if (!membership.data) throw new Error("forbidden");
  const admin = membership.data.role === "admin";
  // A manager sees every cashier's shift in the branch they have open, to close one a cashier left open.
  const manager = membership.data.role === "manager";
  if (!admin && filter.onlyBranchId && filter.onlyBranchId !== branchId)
    throw new Error("forbidden");
  if (!(Date.parse(filter.from) < Date.parse(filter.to))) throw new Error("server");
  let query = posAdmin()
    .from("shifts")
    .select("*")
    .eq("company_id", companyId)
    .gte("opened_at", filter.from)
    .lt("opened_at", filter.to);
  if (manager) query = query.eq("branch_id", branchId);
  else if (!admin) query = query.eq("branch_id", branchId).eq("user_id", userId);
  else if (filter.onlyBranchId) query = query.eq("branch_id", filter.onlyBranchId);
  // A cashier looking at their own shifts sees only theirs, even as an admin.
  if (filter.own) query = query.eq("user_id", userId);
  const { data, error } = await query.order("opened_at", { ascending: false }).limit(500);
  if (error) throw new Error("server");
  return withTotals(data);
}
