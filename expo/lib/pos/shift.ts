// Shift rules on the phone. A cashier opens their own shift with the cash in the drawer, sells inside it and closes
// it by counting the drawer. The cash rules are a copy of the website's src/pos/shifts.ts: change both together.
import type { GetPosShiftOutput, ListPosHandoversOutput, ListPosOpenShiftsOutput } from "@/lib/api.gen";

import { PAYMENT_METHODS } from "./money";

export type Shift = NonNullable<GetPosShiftOutput["shift"]>;
/** Cash a cashier handed to the signed-in user, waiting to be confirmed when they open their shift. */
export type IncomingCash = NonNullable<GetPosShiftOutput["incoming"]>;
/** Cash handed to a next cashier that still waits for them, as an admin or manager sees it. */
export type WaitingHandover = ListPosHandoversOutput["handovers"][number];
/** Cash the signed-in cashier handed to the next cashier, who has not confirmed it yet: they take it back to sell again. */
export type OutgoingCash = NonNullable<GetPosShiftOutput["outgoing"]>;
/** A branch with the shifts open in it right now, as an admin or manager sees them. */
export type OpenShiftBranch = ListPosOpenShiftsOutput["branches"][number];
export type OpenShift = OpenShiftBranch["shifts"][number];

/** Who may force close a shift from Open shifts: an admin or manager, any open shift but their own. */
export function mayForceClose(role: string, shift: { status: string; own: boolean }): boolean {
  return mayCollect(role) && shift.status === "open" && !shift.own;
}

/** How many shifts are open across the branches, in words. */
export function openShiftsLine(branches: readonly { shifts: readonly unknown[] }[]): string {
  const shifts = branches.reduce((sum, branch) => sum + branch.shifts.length, 0);
  if (shifts === 0) return "No shift is open in your branches.";
  return `${shifts} open ${shifts === 1 ? "shift" : "shifts"} in ${branches.length} ${branches.length === 1 ? "branch" : "branches"}`;
}

/** Another cashier's shift still open on this device: nobody else opens one here until it is closed. */
export type DeviceShift = NonNullable<GetPosShiftOutput["deviceShift"]>;

/**
 * Whether this user is kept out of the till: the previous cashier's shift is still open on the device, and only an
 * admin or manager goes on, to force close it.
 */
export function keptOut(role: string, hasOwnShift: boolean, deviceShift: DeviceShift | null): boolean {
  return !hasOwnShift && deviceShift !== null && !mayCollect(role);
}

/** What the next user is told while the previous cashier's shift is still open on this device. */
export function deviceShiftLine(cashierName: string): string {
  return `${cashierName || "Another cashier"} still has a shift open on this device.`;
}
/** Where the drawer's cash goes at closing: to an authorized person with their code, or to the next cashier. */
export type CloseHandover = { kind: "collected"; userId: string; code: string } | { kind: "transferred"; userId: string };

export const CODE_PROBLEM = "Enter the 6-digit code from the authenticator app.";
/** Why a typed approval code can't be sent, or null when it can. */
export function codeProblem(typed: string): string | null {
  return /^\d{6}$/.test(typed.trim()) ? null : CODE_PROBLEM;
}

/** Who may collect a shift's cash: the company's admins, and managers of the branch. */
export function mayCollect(role: string): boolean {
  return role === "admin" || role === "manager";
}

/** Who may open a shift and sell: a manager supervises and collects cash, but never works a drawer. */
export function maySell(role: string): boolean {
  return role !== "manager";
}
export const MANAGER_NO_SHIFT = "Managers cannot open a shift or sell.";

/** One line saying where a closed shift's cash went; empty for a shift closed before handovers existed. */
export function handoverLine(handover: Shift["handover"]): string {
  if (!handover) return "";
  const who = handover.toName || "—";
  if (handover.kind === "collected") return `Collected by ${who}`;
  if (handover.kind === "transferred") return handover.status === "pending" ? `Handed to ${who}, not confirmed yet` : `Handed to ${who}`;
  return who;
}

/** How long a shift has been open, or was open, as hours and minutes. */
export function shiftLength(openedAt: string, until: string | Date): string {
  const minutes = Math.max(0, Math.floor((new Date(until).getTime() - new Date(openedAt).getTime()) / 60_000));
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export const SHIFT_NOTE_MAX = 300;
export const SHIFT_CASH_MAX = 1_000_000_000;
export const SHIFT_NOT_OPEN = "Open your shift before selling.";

const cents = (value: number) => Math.round(value * 100);

/** Counted minus expected, to the cent. */
export function cashDifference(countedCash: number, expectedCash: number): number {
  return (cents(countedCash) - cents(expectedCash)) / 100;
}

/** Why a typed cash amount can't be used, or null when it can. An empty box is never read as zero. */
export function cashAmountProblem(typed: string): string | null {
  const value = typed.trim();
  if (value === "") return "Enter the cash amount.";
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return "Enter the cash as a number, such as 150 or 150.50.";
  if (Number(value) > SHIFT_CASH_MAX) return "That amount is too large.";
  return null;
}

export const HANDOVER_REASON_PROBLEM = "Enter the reason the amount is different.";
/**
 * The next cashier opens with exactly the cash handed over and never types another amount. When the cash box holds
 * something else, a manager or admin corrects the amount and says why: this is why a correction can't be saved, or
 * null when it can.
 */
export function handoverFixProblem(typedCash: string, reason: string): string | null {
  return cashAmountProblem(typedCash) ?? (reason.trim() === "" ? HANDOVER_REASON_PROBLEM : null);
}

export function differenceLabel(difference: number): "Balanced" | "Shortage" | "Excess" {
  return cents(difference) === 0 ? "Balanced" : difference < 0 ? "Shortage" : "Excess";
}

/** A shift's payment line is a payment method's code or a delivery platform's own name. */
export function shiftPaymentLabel(name: string): string {
  if (name === "prepaid_balance") return "Customer balance";
  if (name === "card") return "Card";
  return PAYMENT_METHODS.find((method) => method.value === name)?.label ?? name;
}
