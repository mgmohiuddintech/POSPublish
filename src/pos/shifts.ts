/**
 * Shift rules. Every cashier opens their own shift with the cash in the drawer, sells inside it, and closes it by
 * counting the drawer: the expected cash is the opening cash plus the cash sales, and the difference is what was
 * counted minus what was expected.
 */
export const SHIFT_NOTE_MAX = 300;
export const SHIFT_CASH_MAX = 1_000_000_000;

export interface ShiftPayment {
  /** A payment method's code (cash, visa, mastercard, bank_transfer, prepaid_balance) or a delivery platform's name. */
  name: string;
  amount: number;
}

/** Where the drawer's cash went when the shift was closed. */
export interface ShiftHandover {
  /** collected: an authorized person took it, proven with their code. transferred: handed to the next cashier. */
  kind: "collected" | "transferred";
  toName: string;
  /** A transfer waits (pending) until the next cashier confirms it when opening their shift. */
  status: "pending" | "received";
  /** What the receiver confirmed; null while a transfer waits. */
  receivedCash: number | null;
  /** Received minus handed over; null while a transfer waits. */
  receivedDifference: number | null;
  /** What a manager or admin corrected the handed-over cash to; null when it was never corrected. */
  correctedCash: number | null;
  /** Why it was corrected; empty when it was not. */
  correctionReason: string;
  correctedByName: string | null;
}

/** Cash a cashier handed to the signed-in user, waiting to be confirmed when they open their shift. */
export interface IncomingCash {
  shiftId: string;
  fromName: string;
  /** What the receiver opens with: the corrected amount when a manager corrected it, else what was counted. */
  amount: number;
  /** What the closing cashier counted. */
  countedCash: number;
  /** Who corrected the amount and why; null and empty when nobody did. */
  correctedByName: string | null;
  reason: string;
  closedAt: string;
}

/** Cash handed to the next cashier that still waits for them, as a manager or admin sees it. */
export interface WaitingHandover extends IncomingCash {
  toName: string;
}

/**
 * The next cashier opens with exactly the cash handed over and never types another amount. When the cash box
 * holds something else, a manager or admin corrects the amount and says why.
 */
export function handedCash(countedCash: number, correctedCash: number | null): number {
  return correctedCash ?? countedCash;
}
export function sameCash(a: number, b: number): boolean {
  return Math.round(a * 100) === Math.round(b * 100);
}
export const HANDOVER_REASON_PROBLEM = "Enter the reason the amount is different.";
/** Why a correction can't be saved, or null when it can: it needs the cash found and a reason. */
export function handoverFixProblem(typedCash: string, reason: string): string | null {
  return cashAmountProblem(typedCash) ?? (reason.trim() === "" ? HANDOVER_REASON_PROBLEM : null);
}

/** Cash the signed-in cashier handed to the next cashier, who has not confirmed it yet. */
export interface OutgoingCash {
  shiftId: string;
  toName: string;
  amount: number;
  closedAt: string;
}

/**
 * A cashier who closed their own shift by handing the cash to the next cashier does not open another shift until
 * that cashier confirms it: until then they take the cash back and carry on with the same shift. Cash collected by
 * an authorized person is already confirmed, and a shift someone else force closed is not theirs to take back.
 */
export function awaitsConfirmation(close: { kind: "collected" | "transferred" | null; status: "pending" | "received" | null; forced: boolean }): boolean {
  return close.kind === "transferred" && close.status === "pending" && !close.forced;
}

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

/** Where a closing shift's cash goes: to an authorized person who proves it with their code, or to the next cashier. */
export type CloseHandover = { kind: "collected"; userId: string; code: string } | { kind: "transferred"; userId: string };

/** Who a closing shift's cash may go to. */
export interface ShiftPeople {
  /** Authorized persons; `ready` once their collection code is set up. */
  collectors: { id: string; name: string; ready: boolean }[];
  /** Users who may open a shift with the cash. */
  cashiers: { id: string; name: string }[];
}

export interface Shift {
  id: string;
  branchId: string;
  /** The cashier's user id, where the reader may know it. */
  cashierId?: string;
  cashierName: string;
  status: "open" | "closed";
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  salesCount: number;
  salesTotal: number;
  payments: ShiftPayment[];
  cashSales: number;
  /** Cash given back for Sales Returns during the shift. */
  cashRefunds: number;
  /** Cash paid out of this cash box for purchases during the shift. */
  cashPurchases: number;
  /** What the drawer should hold: the opening cash plus the cash sales, less the cash refunds and cash purchases. */
  expectedCash: number;
  /** What the cashier counted at closing; null while the shift is open. */
  countedCash: number | null;
  /** Counted minus expected: below zero is a shortage, above zero an excess; null while the shift is open. */
  difference: number | null;
  note: string;
  /** The cashier whose handed-over cash opened this shift; null when the opening cash was typed. */
  openedFromName: string | null;
  /** Null while open, and for a shift closed before handovers existed. */
  handover: ShiftHandover | null;
  /** The manager or admin who force closed the shift after the cashier left; null when the cashier closed it. */
  closedByName: string | null;
  /** The cashier who was refused on the till because this shift was still open there; null when nobody was. */
  refusedName: string | null;
}

/** Another cashier's shift still open on a till device: nobody else opens one there until it is closed. */
export interface DeviceShift {
  id: string;
  cashierName: string;
  openedAt: string;
  /** True once a cashier was refused on the device because of this shift; only then is it force closed. */
  refused: boolean;
}

/** How far back the website looks for a shift left open that waits to be force closed. */
export const FORCE_REQUEST_DAYS = 30;

/**
 * A force close request: another cashier's open shift that already kept a cashier off the till. The till's prompt
 * and the website's Force close requests show these; the app's Open shifts screen lists every open shift.
 */
export function forceOffered(
  role: string,
  userId: string,
  shift: { status: "open" | "closed"; cashierId?: string; refusedName: string | null },
): boolean {
  return mayCollect(role) && shift.status === "open" && shift.cashierId !== userId && shift.refusedName !== null;
}

/** Who may force close a shift: an admin or manager, any open shift but their own, which they close by counting it. */
export function mayForceClose(role: string, userId: string, shift: { status: "open" | "closed"; cashierId?: string }): boolean {
  return mayCollect(role) && shift.status === "open" && shift.cashierId !== userId;
}

/** A branch with the shifts open in it right now, as an admin or manager sees them. */
export interface OpenShiftBranch {
  branchId: string;
  branchName: string;
  /** Longest open first. `own` marks the viewer's own shift, which is never force closed. */
  shifts: (Shift & { own: boolean })[];
}

/** The branches that have an open shift, by name, each with its open shifts, longest open first. */
export function openShiftBranches(
  branches: readonly { id: string; name: string }[],
  shifts: readonly Shift[],
  viewerId: string,
): OpenShiftBranch[] {
  return branches
    .map((branch) => ({
      branchId: branch.id,
      branchName: branch.name,
      shifts: shifts
        .filter((shift) => shift.branchId === branch.id && shift.status === "open")
        .sort((a, b) => a.openedAt.localeCompare(b.openedAt))
        .map((shift) => ({ ...shift, own: shift.cashierId === viewerId })),
    }))
    .filter((branch) => branch.shifts.length > 0)
    .sort((a, b) => a.branchName.localeCompare(b.branchName));
}

export interface ShiftRecord {
  id: string;
  branchId: string;
  cashierId?: string;
  cashierName: string;
  status: "open" | "closed";
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  countedCash: number | null;
  note: string;
  openedFromName?: string | null;
  handover?: {
    kind: "collected" | "transferred";
    toName: string;
    status: "pending" | "received";
    receivedCash: number | null;
    correctedCash?: number | null;
    correctionReason?: string;
    correctedByName?: string | null;
  } | null;
  closedByName?: string | null;
  refusedName?: string | null;
}

export interface ShiftTotal {
  /** "refund" rows are the money given back by Sales Returns made during the shift. */
  /** "purchase" rows are the cash paid out of the box for purchases. */
  kind: "sales" | "payment" | "refund" | "purchase";
  method: string;
  platform: string;
  count: number;
  amount: number;
}

const cents = (value: number) => Math.round(value * 100);

/** Counted minus expected, to the cent. */
export function cashDifference(countedCash: number, expectedCash: number): number {
  return (cents(countedCash) - cents(expectedCash)) / 100;
}

/** The drawer should hold the opening cash plus what was sold for cash. */
export function expectedCash(openingCash: number, cashSales: number): number {
  return (cents(openingCash) + cents(cashSales)) / 100;
}

/** Why a typed cash amount can't be used, or null when it can. An empty box is never read as zero. */
export function cashAmountProblem(typed: string): string | null {
  const value = typed.trim();
  if (value === "") return "Enter the cash amount.";
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return "Enter the cash as a number, such as 150 or 150.50.";
  if (Number(value) > SHIFT_CASH_MAX) return "That amount is too large.";
  return null;
}

export function differenceLabel(difference: number): "Balanced" | "Shortage" | "Excess" {
  return cents(difference) === 0 ? "Balanced" : difference < 0 ? "Shortage" : "Excess";
}

/** A shift with its sales added up. */
export function buildShift(record: ShiftRecord, totals: ShiftTotal[]): Shift {
  const sales = totals.find((row) => row.kind === "sales");
  const byName = new Map<string, number>();
  for (const row of totals) {
    if (row.kind !== "payment") continue;
    const name = row.method === "platform" && row.platform ? row.platform : row.method;
    byName.set(name, (byName.get(name) ?? 0) + cents(row.amount));
  }
  const cashSales = (byName.get("cash") ?? 0) / 100;
  const cashRefunds = totals.filter((row) => row.kind === "refund" && row.method === "cash").reduce((sum, row) => sum + cents(row.amount), 0) / 100;
  const cashPurchases = totals.filter((row) => row.kind === "purchase" && row.method === "cash").reduce((sum, row) => sum + cents(row.amount), 0) / 100;
  const expected = expectedCash(record.openingCash, cashSales - cashRefunds - cashPurchases);
  const handover = record.handover ?? null;
  return {
    ...record,
    openedFromName: record.openedFromName ?? null,
    closedByName: record.closedByName ?? null,
    refusedName: record.refusedName ?? null,
    handover: handover && {
      ...handover,
      correctedCash: handover.correctedCash ?? null,
      correctionReason: handover.correctionReason ?? "",
      correctedByName: handover.correctedByName ?? null,
      receivedDifference:
        handover.receivedCash === null || record.countedCash === null ? null : cashDifference(handover.receivedCash, record.countedCash),
    },
    salesCount: sales?.count ?? 0,
    salesTotal: sales ? cents(sales.amount) / 100 : 0,
    payments: [...byName].map(([name, amount]) => ({ name, amount: amount / 100 })),
    cashSales,
    cashRefunds,
    cashPurchases,
    expectedCash: expected,
    difference: record.countedCash === null ? null : cashDifference(record.countedCash, expected),
  };
}
