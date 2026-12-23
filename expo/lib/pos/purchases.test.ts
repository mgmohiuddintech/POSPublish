import { describe, expect, it } from "bun:test";

import { purchaseDue, purchaseProblem, purchaseTotals, unitPrice, type PurchaseInput } from "./purchases";

const base: Omit<PurchaseInput, "expectedTotal" | "requestId"> = {
  supplierName: "Al Marai", purchaseDate: "2026-12-23", discount: 0, taxPercent: 15,
  lines: [{ materialId: "m1", unit: "Litre", quantity: 10, amount: 40, taxIncluded: false }], payments: [],
};
const boxes = [{ shiftId: "s1", cashierName: "Lena", cash: 30 }];

describe("purchase", () => {
  it("works the unit price out and adds the tax on top of the lines less the discount", () => {
    expect(unitPrice(10, 40)).toBe(4);
    expect(purchaseTotals([{ amount: 35, taxIncluded: false }, { amount: 15, taxIncluded: false }], { discount: 10, taxPercent: 15 })).toEqual({ subtotal: 50, discount: 10, tax: 6, total: 46 });
    expect(purchaseTotals([{ amount: 115, taxIncluded: true }, { amount: 100, taxIncluded: false }], { discount: 0, taxPercent: 15 })).toEqual({ subtotal: 215, discount: 0, tax: 30, total: 230 });
    expect(purchaseDue(46, [{ amount: 20 }])).toBe(26);
  });
  it("needs a UOM and a total amount on every line", () => {
    expect(purchaseProblem({ ...base, lines: [{ materialId: "m1", unit: "", quantity: 1, amount: 4, taxIncluded: false }] }, boxes)).toMatch(/UOM/);
    expect(purchaseProblem({ ...base, lines: [{ materialId: "m1", unit: "Kg", quantity: 1, amount: 0, taxIncluded: false }] }, boxes)).toMatch(/total amount/);
  });
  it("pays cash only from an open cash box that holds enough", () => {
    expect(purchaseProblem({ ...base, payments: [{ method: "cash", amount: 20, reference: "" }] }, boxes)).toMatch(/Choose the cash box/);
    expect(purchaseProblem({ ...base, payments: [{ method: "cash", amount: 30.5, reference: "", shiftId: "s1" }] }, boxes)).toMatch(/holds less/);
    expect(purchaseProblem({ ...base, payments: [{ method: "cash", amount: 30, reference: "", shiftId: "s1" }] }, boxes)).toBeNull();
  });
});
