/**
 * Mobile devices that may sell in a branch. A device is registered with the branch's own licence key and sells
 * only after the company's admin approved it. Device records are reached only here, after the caller's access
 * is checked; the device's own id is kept as a fingerprint, never as sent.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { type BranchDevice, deviceMaySell, deviceMaySync, type DeviceStatus } from "@/pos/devices";

import { posAdmin, requireCompanyAdmin } from "./supabase-admin.server";
import { requireBranchAccess } from "./supabase-catalog.server";

type CallerClient = SupabaseClient<Database>;

export async function fingerprint(deviceId: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(deviceId)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function latest(branchId: string, deviceId: string) {
  const { data, error } = await posAdmin()
    .from("devices")
    .select("id, name, status, approved_at")
    .eq("branch_id", branchId)
    .eq("device_hash", await fingerprint(deviceId))
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("server");
  return data;
}

export interface DeviceState {
  status: DeviceStatus | "none";
  name: string;
}

/** Where this device stands in the branch the caller has open. */
export async function deviceState(caller: CallerClient, companyId: string, branchId: string, deviceId: string): Promise<DeviceState> {
  await requireBranchAccess(caller, companyId, branchId);
  const device = await latest(branchId, deviceId);
  return device ? { status: device.status, name: device.name } : { status: "none", name: "" };
}

/** Registers the device under the branch's licence key; it then waits for the admin's approval. */
export async function registerDevice(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  input: { deviceId: string; licenseKey: string; name: string; platform: string },
): Promise<DeviceState> {
  await requireBranchAccess(caller, companyId, branchId);
  const { data, error } = await posAdmin().rpc("register_device", {
    p_user_id: userId,
    p_company_id: companyId,
    p_branch_id: branchId,
    p_license_key: input.licenseKey,
    p_device_hash: await fingerprint(input.deviceId),
    p_name: input.name,
    p_platform: input.platform,
  });
  if (error || !data) {
    if (error?.message.includes("invalid_license")) throw new Error("invalid_license");
    if (error?.message.includes("device_limit")) throw new Error("device_limit");
    throw new Error("server");
  }
  return { status: data, name: input.name.trim() };
}

/** Refuses a sale from a device the admin has not approved. The caller's branch access is checked by the sale itself. */
export async function requireSellingDevice(branchId: string, deviceId: string | undefined, purpose: "sell" | "sync"): Promise<void> {
  const device = deviceId ? await latest(branchId, deviceId) : null;
  const allowed = purpose === "sell" ? deviceMaySell(device?.status) : deviceMaySync(device ? { status: device.status, approvedAt: device.approved_at } : null);
  if (!allowed) throw new Error("device_not_verified");
}

/** Admin only: the device registered under each branch's licence key, waiting or approved. */
export async function listDevices(caller: CallerClient, userId: string, companyId: string): Promise<BranchDevice[]> {
  await requireCompanyAdmin(caller, userId, companyId);
  const { data, error } = await posAdmin()
    .from("devices")
    .select("id, branch_id, name, platform, status, requested_by, requested_at")
    .eq("company_id", companyId)
    .in("status", ["pending", "approved"])
    .order("requested_at", { ascending: true });
  if (error) throw new Error("server");
  const askers = [...new Set(data.flatMap((row) => row.requested_by ?? []))];
  const names = new Map<string, string>();
  if (askers.length > 0) {
    const profiles = await posAdmin().from("profiles").select("id, username, full_name").in("id", askers);
    if (profiles.error) throw new Error("server");
    for (const profile of profiles.data) names.set(profile.id, profile.full_name?.trim() || profile.username);
  }
  return data.map((row) => ({
    id: row.id,
    branchId: row.branch_id,
    name: row.name,
    platform: row.platform,
    status: row.status === "approved" ? "approved" : "pending",
    requestedBy: (row.requested_by && names.get(row.requested_by)) || "",
    requestedAt: row.requested_at,
  }));
}

/** Admin only: lets a waiting device sell, or takes a device off its licence key so another can register. */
export async function decideDevice(caller: CallerClient, userId: string, companyId: string, deviceRowId: string, decision: "approve" | "remove"): Promise<void> {
  await requireCompanyAdmin(caller, userId, companyId);
  const now = new Date().toISOString();
  const change = decision === "approve" ? { status: "approved" as const, approved_by: userId, approved_at: now } : { status: "removed" as const, removed_by: userId, removed_at: now };
  const { data, error } = await posAdmin()
    .from("devices")
    .update(change)
    .eq("id", deviceRowId)
    .eq("company_id", companyId)
    .in("status", decision === "approve" ? ["pending"] : ["pending", "approved"])
    .select("id");
  if (error) throw new Error("server");
  if (data.length === 0) throw new Error("forbidden");
}
