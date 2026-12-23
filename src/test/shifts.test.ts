import { describe, expect, it } from "vitest";

import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import type { OrderDraft } from "@/integrations/beanz/types";
import { branchPricing } from "@/pos/cart";
import { orderTotals } from "@/pos/order";
import {
  buildShift,
  cashAmountProblem,
  cashDifference,
  differenceLabel,
  expectedCash,
  maySell,
  type ShiftRecord,
  forceOffered,
  mayForceClose,
  openShiftBranches,
  awaitsConfirmation,
  handedCash,
  handoverFixProblem,
  sameCash,
} from "@/pos/shifts";
import { codeAt, stepAt } from "@/pos/totp";

const record: ShiftRecord = {
  id: "shift-1",
  branchId: "branch-1",
  cashierName: "Sara",
  status: "open",
  openedAt: "2026-12-21T06:00:00.000Z",
  closedAt: null,
  openingCash: 200,
  countedCash: null,
  note: "",
};

describe("shift cash", () => {
  it("expects the opening cash plus the cash sales, never the card or Mada sales", () => {
    const shift = buildShift(record, [
      { kind: "sales", method: "", platform: "", count: 3, amount: 180.5 },
      { kind: "payment", method: "cash", platform: "", count: 1, amount: 50.25 },
      { kind: "payment", method: "visa", platform: "", count: 1, amount: 100 },
      { kind: "payment", method: "platform", platform: "Jahez", count: 1, amount: 30.25 },
    ]);
    expect(shift.salesCount).toBe(3);
    expect(shift.salesTotal).toBe(180.5);
    expect(shift.cashSales).toBe(50.25);
    expect(shift.expectedCash).toBe(250.25);
    expect(shift.payments).toEqual([
      { name: "cash", amount: 50.25 },
      { name: "visa", amount: 100 },
      { name: "Jahez", amount: 30.25 },
    ]);
    // An open shift has nothing counted yet.
    expect(shift.countedCash).toBeNull();
    expect(shift.difference).toBeNull();
  });

  it("a shift with no sales expects exactly its opening cash", () => {
    expect(buildShift(record, []).expectedCash).toBe(200);
    expect(expectedCash(0.1, 0.2)).toBe(0.3);
  });

  it("the difference is the counted cash minus the expected cash", () => {
    expect(cashDifference(240, 250.25)).toBe(-10.25);
    expect(differenceLabel(-10.25)).toBe("Shortage");
    expect(cashDifference(260, 250.25)).toBe(9.75);
    expect(differenceLabel(9.75)).toBe("Excess");
    expect(differenceLabel(cashDifference(250.25, 250.25))).toBe("Balanced");
    const closed = buildShift({ ...record, status: "closed", countedCash: 240 }, [
      { kind: "payment", method: "cash", platform: "", count: 1, amount: 50.25 },
    ]);
    expect(closed.difference).toBe(-10.25);
  });

  it("an empty or mistyped cash amount is refused instead of being read as zero", () => {
    expect(cashAmountProblem("")).not.toBeNull();
    expect(cashAmountProblem("abc")).not.toBeNull();
    expect(cashAmountProblem("-5")).not.toBeNull();
    expect(cashAmountProblem("10.555")).not.toBeNull();
    expect(cashAmountProblem("0")).toBeNull();
    expect(cashAmountProblem("150.50")).toBeNull();
  });
});

describe("selling inside a shift", () => {
  it("refuses a sale without an open shift, counts it once the shift is open, and refuses again after closing", async () => {
    const session = await demoApi.login("cashier", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0]!;
    const branch = (await demoApi.listBranches(session, company.id))[0]!;
    const settings = await demoApi.getSettings(session, company, branch);
    const products = await demoApi.listProducts(session, company, branch);
    const product = products.find((item) => item.stock === undefined || item.stock > 2)!;
    const draft: OrderDraft = {
      customer: { mobile: "", name: "" },
      lines: [{ id: product.id, name: product.name, quantity: 1, unitPrice: product.price }],
    };
    const total = orderTotals(
      draft.lines,
      branchPricing(draft, await demoApi.listPromotions(session, company), products, settings),
    ).total;
    let request = 0;
    const sell = (method: "cash" | "visa") =>
      demoApi.checkout(session, company, branch, {
        requestId: `00000000-0000-4000-a000-${String(++request).padStart(12, "0")}`,
        draft,
        expectedTotal: total,
        payment: { method, tendered: total },
      });

    expect(await demoApi.getShift(session, company, branch)).toBeNull();
    await expect(sell("cash")).rejects.toMatchObject({ kind: "shift_not_open" });

    const opened = await demoApi.openShift(session, company, branch, 100);
    expect(opened.openingCash).toBe(100);
    // Opening again never starts a second shift.
    expect((await demoApi.openShift(session, company, branch, 999)).id).toBe(opened.id);

    await sell("cash");
    await sell("visa");
    const running = await demoApi.getShift(session, company, branch);
    expect(running?.salesCount).toBe(2);
    expect(running?.expectedCash).toBe(expectedCash(100, total));

    // An order this cashier put on hold keeps the shift open until it is completed or cleared.
    const held = await demoApi.holdOrder(session, company, branch, draft);
    await expect(
      demoApi.closeShift(session, company, branch, { countedCash: 0, note: "" }),
    ).rejects.toMatchObject({ kind: "held_orders_open" });
    await demoApi.resumeHeldOrder(session, company, branch, held.id);

    const closed = await demoApi.closeShift(session, company, branch, {
      countedCash: 100 + total - 5,
      note: "",
    });
    expect(closed.status).toBe("closed");
    expect(closed.difference).toBe(-5);
    expect(await demoApi.getShift(session, company, branch)).toBeNull();
    await expect(sell("cash")).rejects.toMatchObject({ kind: "shift_not_open" });
    await expect(
      demoApi.closeShift(session, company, branch, { countedCash: 0, note: "" }),
    ).rejects.toMatchObject({ kind: "shift_not_open" });

    // A cashier sees only their own shifts in the report.
    const range = { from: "2000-01-01T00:00:00.000Z", to: "2100-01-01T00:00:00.000Z" };
    const mine = await demoApi.listShifts(session, company, branch, range);
    expect(mine.map((shift) => shift.id)).toEqual([opened.id]);
  }, 15_000);
});

describe("managers and the cash collection code", () => {
  it("a manager cannot open a shift or sell, while admins and cashiers can", async () => {
    expect(maySell("manager")).toBe(false);
    expect(maySell("cashier")).toBe(true);
    expect(maySell("admin")).toBe(true);

    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(admin))[0]!;
    const branch = (await demoApi.listBranches(admin, company.id))[0]!;
    await demoApi.createUser(admin, company, {
      displayName: "Mona Manager",
      username: "mona.manager",
      password: "manager-pass-1",
      role: "manager",
      branchIds: [branch.id],
    });
    const manager = await demoApi.login("mona.manager", "manager-pass-1");
    await expect(demoApi.openShift(manager, company, branch, 100)).rejects.toMatchObject({ kind: "shift_not_allowed" });
    expect(await demoApi.getShift(manager, company, branch)).toBeNull();
  });

  it("the admin sets up a manager's code, a manager their own, and nobody a cashier's or another person's", async () => {
    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(admin))[0]!;
    const branch = (await demoApi.listBranches(admin, company.id))[0]!;
    const people = async () => demoApi.listUsers(admin, company);
    const mona = (await people()).find((user) => user.username === "mona.manager")!;
    expect(mona.codeReady).toBe(false);

    // By the admin, from Users: a wrong code leaves it off, the code showing now turns it on.
    const setup = await demoApi.startCollectionCode(admin, company, mona.id);
    await expect(demoApi.confirmCollectionCode(admin, company, mona.id, "000000")).rejects.toMatchObject({ kind: "invalid_code" });
    expect((await people()).find((user) => user.id === mona.id)!.codeReady).toBe(false);
    await demoApi.confirmCollectionCode(admin, company, mona.id, await codeAt(setup.secret, stepAt(Date.now())));
    expect((await people()).find((user) => user.id === mona.id)!.codeReady).toBe(true);

    // By the manager themselves: starting again switches the old code off until the new one is confirmed.
    const manager = await demoApi.login("mona.manager", "manager-pass-1");
    expect(await demoApi.collectionCode(manager, company)).toEqual({ allowed: true, ready: true });
    await demoApi.startCollectionCode(manager, company, mona.id);
    expect(await demoApi.collectionCode(manager, company)).toEqual({ allowed: true, ready: false });
    await expect(demoApi.startCollectionCode(manager, company, admin.user.id)).rejects.toMatchObject({ kind: "forbidden" });

    const cashier = await demoApi.createUser(admin, company, {
      displayName: "Cash Only",
      username: "cash.only",
      password: "cashier-pass-1",
      role: "cashier",
      branchIds: [branch.id],
    });
    await expect(demoApi.startCollectionCode(admin, company, cashier.id)).rejects.toMatchObject({ kind: "forbidden" });
  });
});

describe("force closing a shift a cashier left open", () => {
  it("a manager closes it with the counted cash and their own code, a cashier cannot, and nobody force closes their own", async () => {
    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(admin))[0]!;
    const branch = (await demoApi.listBranches(admin, company.id))[0]!;
    const cashier = await demoApi.login("cash.only", "cashier-pass-1");
    const left = await demoApi.openShift(cashier, company, branch, 150);
    const manager = await demoApi.login("mona.manager", "manager-pass-1");
    const range = { from: "2000-01-01T00:00:00.000Z", to: "2999-01-01T00:00:00.000Z" };

    // The manager sees the cashier's open shift in the branch; another cashier never does.
    const seen = (await demoApi.listShifts(manager, company, branch, range)).find((shift) => shift.id === left.id)!;
    expect(seen.status).toBe("open");
    await expect(demoApi.forceCloseShift(cashier, company, left, { countedCash: 150, note: "", handover: { kind: "transferred", userId: admin.user.id } })).rejects.toMatchObject({ kind: "forbidden" });

    // The manager's own code proves they took the cash; a wrong code closes nothing.
    const setup = await demoApi.startCollectionCode(manager, company, manager.user.id);
    await demoApi.confirmCollectionCode(manager, company, manager.user.id, await codeAt(setup.secret, stepAt(Date.now())));
    const people = await demoApi.shiftPeople(manager, company, left);
    expect(people.collectors.find((person) => person.id === manager.user.id)?.ready).toBe(true);
    // A manager never opens a shift, so the cash is never transferred to one.
    expect(people.cashiers.some((person) => person.id === manager.user.id)).toBe(false);
    await expect(
      demoApi.forceCloseShift(manager, company, left, { countedCash: 140, note: "", handover: { kind: "collected", userId: manager.user.id, code: "000000" } }),
    ).rejects.toMatchObject({ kind: "invalid_code" });
    expect(await demoApi.getShift(cashier, company, branch)).not.toBeNull();

    const closed = await demoApi.forceCloseShift(manager, company, left, {
      countedCash: 140,
      note: "Cashier left",
      handover: { kind: "collected", userId: manager.user.id, code: await codeAt(setup.secret, stepAt(Date.now()) + 1) },
    });
    expect(closed).toMatchObject({ status: "closed", countedCash: 140, difference: -10, closedByName: "Mona Manager" });
    expect(closed.handover).toMatchObject({ kind: "collected", toName: "Mona Manager" });
    expect(await demoApi.getShift(cashier, company, branch)).toBeNull();
    await expect(
      demoApi.forceCloseShift(manager, company, left, { countedCash: 140, note: "", handover: { kind: "transferred", userId: admin.user.id } }),
    ).rejects.toMatchObject({ kind: "shift_not_open" });
  });
});

describe("when force close is offered", () => {
  const left = { status: "open" as const, cashierId: "ali", refusedName: null as string | null };
  it("is offered to a manager or admin only after another cashier was refused on the till because of the shift", () => {
    expect(forceOffered("manager", "mona", left)).toBe(false);
    expect(forceOffered("admin", "omar", left)).toBe(false);
    const refused = { ...left, refusedName: "Sara" };
    expect(forceOffered("manager", "mona", refused)).toBe(true);
    expect(forceOffered("admin", "omar", refused)).toBe(true);
    // Never to a cashier, never for your own shift, never for a closed one.
    expect(forceOffered("cashier", "sara", refused)).toBe(false);
    expect(forceOffered("admin", "ali", refused)).toBe(false);
    expect(forceOffered("manager", "mona", { ...refused, status: "closed" })).toBe(false);
  });
});

describe("cash handed to the next cashier", () => {
  it("the next cashier opens with exactly the amount handed over: 130 handed, 120 typed is not the same cash", () => {
    expect(handedCash(130, null)).toBe(130);
    expect(sameCash(120, handedCash(130, null))).toBe(false);
    expect(sameCash(130, handedCash(130, null))).toBe(true);
  });

  it("once a manager corrects it to 120 with a reason, 120 is the amount and the 10 shows as a shortage on the closed shift", () => {
    expect(handoverFixProblem("120", "")).not.toBeNull();
    expect(handoverFixProblem("120", "10 missing from the cash box")).toBeNull();
    expect(sameCash(120, handedCash(130, 120))).toBe(true);
    const closed = buildShift(
      {
        ...record,
        status: "closed",
        closedAt: "2026-12-21T14:00:00.000Z",
        openingCash: 130,
        countedCash: 130,
        handover: { kind: "transferred", toName: "UserB", status: "received", receivedCash: 120, correctedCash: 120, correctionReason: "10 missing from the cash box", correctedByName: "Mona" },
      },
      [],
    );
    expect(closed.handover).toMatchObject({ receivedDifference: -10, correctedCash: 120, correctedByName: "Mona" });
  });
});

describe("a cashier who handed the cash to the next cashier", () => {
  it("takes it back to carry on while it is not confirmed, and is free once it is confirmed or a manager collected it", () => {
    expect(awaitsConfirmation({ kind: "transferred", status: "pending", forced: false })).toBe(true);
    expect(awaitsConfirmation({ kind: "transferred", status: "received", forced: false })).toBe(false);
    expect(awaitsConfirmation({ kind: "collected", status: "received", forced: false })).toBe(false);
    expect(awaitsConfirmation({ kind: null, status: null, forced: false })).toBe(false);
    // A shift a manager force closed was not handed over by the cashier, so it is not theirs to take back.
    expect(awaitsConfirmation({ kind: "transferred", status: "pending", forced: true })).toBe(false);
  });
});

describe("open shifts by branch", () => {
  it("an admin or manager may force close any open shift but their own, refused or not", () => {
    const open = { status: "open" as const, cashierId: "ali" };
    expect(mayForceClose("manager", "mona", open)).toBe(true);
    expect(mayForceClose("admin", "omar", open)).toBe(true);
    expect(mayForceClose("cashier", "sara", open)).toBe(false);
    expect(mayForceClose("admin", "ali", open)).toBe(false);
    expect(mayForceClose("manager", "mona", { ...open, status: "closed" })).toBe(false);
  });

  it("lists only the branches with an open shift, by name, longest open first", () => {
    const at = (id: string, branchId: string, cashierId: string, openedAt: string, status: "open" | "closed" = "open") =>
      buildShift({ ...record, id, branchId, cashierId, openedAt, status, countedCash: status === "closed" ? 200 : null }, []);
    const branches = [
      { id: "rawdah", name: "Rawdah" },
      { id: "malaz", name: "Malaz" },
      { id: "olaya", name: "Olaya" },
    ];
    const listed = openShiftBranches(
      branches,
      [
        at("s1", "rawdah", "ali", "2026-12-21T09:00:00.000Z"),
        at("s2", "malaz", "sara", "2026-12-21T08:00:00.000Z"),
        at("s3", "malaz", "mona", "2026-12-21T06:00:00.000Z"),
        at("s4", "olaya", "omar", "2026-12-21T06:00:00.000Z", "closed"),
      ],
      "sara",
    );
    expect(listed.map((branch) => branch.branchName)).toEqual(["Malaz", "Rawdah"]);
    expect(listed[0]?.shifts.map((shift) => shift.id)).toEqual(["s3", "s2"]);
    expect(listed[0]?.shifts.map((shift) => shift.own)).toEqual([false, true]);
  });
});

describe("the open shifts list", () => {
  it("shows an admin a cashier's open shift under its branch, drops it once force closed, and refuses a cashier", async () => {
    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(admin))[0]!;
    const branch = (await demoApi.listBranches(admin, company.id))[0]!;
    const cashier = await demoApi.login("cash.only", "cashier-pass-1");
    await expect(demoApi.openShifts(cashier, company)).rejects.toMatchObject({ kind: "forbidden" });
    const left = await demoApi.openShift(cashier, company, branch, 90);

    const under = (await demoApi.openShifts(admin, company)).find((item) => item.branchId === branch.id);
    expect(under?.branchName).toBe(branch.name);
    const seen = under?.shifts.find((shift) => shift.id === left.id);
    expect(seen?.own).toBe(false);
    // Nobody was refused on that till, and it can still be force closed.
    expect(seen?.refusedName).toBeNull();
    expect(mayForceClose(company.role ?? "", admin.user.id, seen!)).toBe(true);

    const next = (await demoApi.shiftPeople(admin, company, seen!)).cashiers[0]!;
    await demoApi.forceCloseShift(admin, company, seen!, { countedCash: 90, note: "", handover: { kind: "transferred", userId: next.id } });
    const after = (await demoApi.openShifts(admin, company)).flatMap((item) => item.shifts);
    expect(after.some((shift) => shift.id === left.id)).toBe(false);
  });
});
