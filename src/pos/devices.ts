/** Rules for the mobile devices that may sell in a branch: registered under the branch's licence key, then approved by the admin. */
export type DeviceStatus = "pending" | "approved" | "removed";

export interface BranchDevice {
  id: string;
  branchId: string;
  name: string;
  platform: string;
  status: "pending" | "approved";
  requestedBy: string;
  requestedAt: string;
}

export const DEVICE_NAME_MAX = 60;

/** Only a device the admin approved, and has not removed since, may complete a sale. */
export function deviceMaySell(status: DeviceStatus | "none" | null | undefined): boolean {
  return status === "approved";
}

/**
 * A sale taken without internet is still saved after the device was removed, as long as the device was
 * approved at some point: the money was already taken. A device that was never approved saves nothing.
 */
export function deviceMaySync(device: { status: DeviceStatus; approvedAt: string | null } | null | undefined): boolean {
  if (!device) return false;
  return device.status === "approved" || (device.status === "removed" && device.approvedAt !== null);
}

export const DEVICE_STATUS_LABEL: Record<BranchDevice["status"], string> = {
  pending: "Waiting for your approval",
  approved: "Approved to sell",
};
