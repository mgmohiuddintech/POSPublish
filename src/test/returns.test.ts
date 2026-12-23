import { describe, expect, it } from "vitest";

import { returnAmounts, returnProblem, type ReturnableSale } from "@/pos/returns";
import { buildShift } from "@/pos/shifts";

/** 2 lattes (15 each) and 1 cake (20): 50 before a 10% order discount, 45 paid. */
const sale = (over: Partial<ReturnableSale> = {}): ReturnableSale => ({
  id: "s1", branchId: "b1", invoiceNumber: "INV-000001", soldAt: "2026-12-21T10:00:00.000Z", cashierName: "Ali", currency: "SAR",
  total: 45, returnedTotal: 0,
  lines: [
    { id: "l1", name: "Latte", quantity: 2, returnedQuantity: 0, unitPrice: 15, lineSubtotal: 30, lineTotal: 30, vat: 3.52 },
    { id: "l2", name: "Cake", quantity: 1, returnedQuantity: 0, unitPrice: 20, lineSubtotal: 20, lineTotal: 20, vat: 2.35 },
  ],
  payments: [{ id: "p1", method: "cash", name: "Cash", amount: 45, refunded: 0 }],
  ...over,
});

describe("sales return", () => {
  it("gives back a chosen quantity at the price the customer really paid", () => {
    const one = returnAmounts(sale(), [{ lineId: "l1", quantity: 1 }]);
    expect(one.total).toBe(13.5);
    expect(one.refunds).toEqual([{ paymentId: "p1", method: "cash", name: "Cash", amount: 13.5 }]);
  });

  it("gives back exactly what was paid when everything is returned, also over several returns", () => {
    expect(returnAmounts(sale(), [{ lineId: "l1", quantity: 2 }, { lineId: "l2", quantity: 1 }]).total).toBe(45);
    const odd = sale({ total: 10, lines: [{ id: "l1", name: "Tea", quantity: 3, returnedQuantity: 0, unitPrice: 3.34, lineSubtotal: 10.02, lineTotal: 10, vat: 0 }], payments: [{ id: "p1", method: "cash", name: "Cash", amount: 10, refunded: 0 }] });
    const first = returnAmounts(odd, [{ lineId: "l1", quantity: 1 }]).total;
    const line = odd.lines[0]!;
    const second = returnAmounts({ ...odd, lines: [{ ...line, returnedQuantity: 1 }] }, [{ lineId: "l1", quantity: 1 }]).total;
    const third = returnAmounts({ ...odd, lines: [{ ...line, returnedQuantity: 2 }] }, [{ lineId: "l1", quantity: 1 }]).total;
    expect(Math.round((first + second + third) * 100)).toBe(1000);
  });

  it("sends the money back the same way it was paid, never more than was paid with each", () => {
    const split = sale({ payments: [
      { id: "p1", method: "cash", name: "Cash", amount: 15, refunded: 0 },
      { id: "p2", method: "bank_transfer", name: "Mada", amount: 30, refunded: 0 },
    ] });
    expect(returnAmounts(split, [{ lineId: "l2", quantity: 1 }]).refunds).toEqual([
      { paymentId: "p1", method: "cash", name: "Cash", amount: 6 },
      { paymentId: "p2", method: "bank_transfer", name: "Mada", amount: 12 },
    ]);
    const all = returnAmounts(split, [{ lineId: "l1", quantity: 2 }, { lineId: "l2", quantity: 1 }]);
    expect(all.refunds.map((refund) => refund.amount)).toEqual([15, 30]);
  });

  it("refuses more than is left, a missing reason, and nothing chosen", () => {
    const returned = sale({ lines: [{ ...sale().lines[0]!, returnedQuantity: 1 }, sale().lines[1]!] });
    expect(returnProblem(returned, [{ lineId: "l1", quantity: 2 }], "Wrong item")).toBe("Only 1 of Latte can be returned.");
    expect(returnProblem(sale(), [{ lineId: "l1", quantity: 1 }], "")).toBe("Choose the reason for the return.");
    expect(returnProblem(sale(), [{ lineId: "l1", quantity: 1 }], "Other")).toBe("Write the reason for the return.");
    expect(returnProblem(sale(), [], "Wrong item")).toBe("Choose at least one item to return.");
    expect(returnProblem(sale(), [{ lineId: "l1", quantity: 0.5 }], "Wrong item")).toBe("Return a whole number of Latte.");
    expect(returnProblem(sale(), [{ lineId: "l1", quantity: 1 }], "Wrong item")).toBeNull();
  });

  it("takes a cash refund off the cash a shift should hold", () => {
    const shift = buildShift(
      { id: "sh", branchId: "b1", cashierName: "Ali", status: "open", openedAt: "2026-12-21T08:00:00.000Z", closedAt: null, openingCash: 100, countedCash: null, note: "" },
      [
        { kind: "sales", method: "", platform: "", count: 2, amount: 90 },
        { kind: "payment", method: "cash", platform: "", count: 1, amount: 45 },
        { kind: "payment", method: "bank_transfer", platform: "", count: 1, amount: 45 },
        { kind: "refund", method: "cash", platform: "", count: 1, amount: 13.5 },
        { kind: "refund", method: "bank_transfer", platform: "", count: 1, amount: 5 },
      ],
    );
    expect(shift.cashRefunds).toBe(13.5);
    expect(shift.expectedCash).toBe(131.5);
  });
});
