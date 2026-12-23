import { describe, expect, it } from "bun:test";

import { cashAmountProblem, cashDifference, codeProblem, differenceLabel, handoverFixProblem, handoverLine, keptOut, mayCollect, mayForceClose, maySell, openShiftsLine, shiftLength, shiftPaymentLabel } from "./shift";

describe("shift cash", () => {
  it("the difference is the counted cash minus the expected cash", () => {
    expect(cashDifference(240, 250.25)).toBe(-10.25);
    expect(differenceLabel(-10.25)).toBe("Shortage");
    expect(cashDifference(260, 250.25)).toBe(9.75);
    expect(differenceLabel(9.75)).toBe("Excess");
    expect(differenceLabel(cashDifference(250.25, 250.25))).toBe("Balanced");
    expect(cashDifference(0.3, 0.1 + 0.2)).toBe(0);
  });

  it("an empty or mistyped cash amount is refused instead of being read as zero", () => {
    expect(cashAmountProblem("")).not.toBeNull();
    expect(cashAmountProblem("abc")).not.toBeNull();
    expect(cashAmountProblem("-5")).not.toBeNull();
    expect(cashAmountProblem("10.555")).not.toBeNull();
    expect(cashAmountProblem("0")).toBeNull();
    expect(cashAmountProblem("150.50")).toBeNull();
  });

  it("a manager's correction of handed-over cash needs the cash found and a reason", () => {
    expect(handoverFixProblem("120", "")).not.toBeNull();
    expect(handoverFixProblem("120", "   ")).not.toBeNull();
    expect(handoverFixProblem("", "10 missing from the cash box")).not.toBeNull();
    expect(handoverFixProblem("120", "10 missing from the cash box")).toBeNull();
  });

  it("names a payment line by its method, and a delivery platform by its own name", () => {
    expect(shiftPaymentLabel("cash")).toBe("Cash");
    expect(shiftPaymentLabel("bank_transfer")).toBe("Mada");
    expect(shiftPaymentLabel("Jahez")).toBe("Jahez");
  });
});

describe("shift handover", () => {
  it("lets admins and managers collect, never a cashier", () => {
    expect(mayCollect("admin")).toBe(true);
    expect(mayCollect("manager")).toBe(true);
    expect(mayCollect("cashier")).toBe(false);
  });

  it("asks for a six-digit approval code", () => {
    expect(codeProblem("123456")).toBeNull();
    expect(codeProblem("12345")).not.toBeNull();
    expect(codeProblem("abcdef")).not.toBeNull();
  });

  it("says where the cash went", () => {
    const base = { toName: "Sara", receivedCash: null, receivedDifference: null };
    expect(handoverLine(null)).toBe("");
    expect(handoverLine({ ...base, kind: "collected", status: "received" })).toBe("Collected by Sara");
    expect(handoverLine({ ...base, kind: "transferred", status: "pending" })).toBe("Handed to Sara, not confirmed yet");
    expect(handoverLine({ ...base, kind: "transferred", status: "received" })).toBe("Handed to Sara");
  });
});

describe("who may sell", () => {
  it("a manager cannot open a shift or sell, while admins and cashiers can", () => {
    expect(maySell("manager")).toBe(false);
    expect(maySell("cashier")).toBe(true);
    expect(maySell("admin")).toBe(true);
  });
});

describe("one open shift per device", () => {
  const left = { id: "s1", cashierName: "Ali", openedAt: "2026-12-21T08:00:00.000Z", refused: true };
  it("keeps the next cashier out while the previous cashier's shift is open, but lets a manager or admin in to force close it", () => {
    expect(keptOut("cashier", false, left)).toBe(true);
    expect(keptOut("manager", false, left)).toBe(false);
    expect(keptOut("admin", false, left)).toBe(false);
    // A free device, or the cashier's own shift, keeps nobody out.
    expect(keptOut("cashier", false, null)).toBe(false);
    expect(keptOut("cashier", true, null)).toBe(false);
  });
});

describe("how long a shift was open", () => {
  it("is shown as whole hours and minutes", () => {
    expect(shiftLength("2026-12-21T08:00:00.000Z", "2026-12-21T16:35:40.000Z")).toBe("8 h 35 min");
    expect(shiftLength("2026-12-21T08:00:00.000Z", "2026-12-21T08:00:20.000Z")).toBe("0 h 0 min");
  });
});

describe("open shifts for an admin or manager", () => {
  it("any open shift but your own can be force closed, by an admin or manager only", () => {
    const open = { status: "open" as const, own: false };
    expect(mayForceClose("admin", open)).toBe(true);
    expect(mayForceClose("manager", open)).toBe(true);
    expect(mayForceClose("cashier", open)).toBe(false);
    expect(mayForceClose("manager", { ...open, own: true })).toBe(false);
    expect(mayForceClose("admin", { status: "closed", own: false })).toBe(false);
  });

  it("says how many shifts are open in how many branches", () => {
    expect(openShiftsLine([])).toBe("No shift is open in your branches.");
    expect(openShiftsLine([{ shifts: [1] }])).toBe("1 open shift in 1 branch");
    expect(openShiftsLine([{ shifts: [1, 2] }, { shifts: [3] }])).toBe("3 open shifts in 2 branches");
  });
});
