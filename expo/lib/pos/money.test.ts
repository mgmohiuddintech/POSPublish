import { expect, test } from "bun:test";

import { addCashNote, dayRange, freeUnitsDue, offerBadge, orderTotals, parseAmount, settlePayment, stockLeft, stockProblem } from "./money";
import type { Promotion } from "./types";

const espresso = { id: "p-espresso", name: "Espresso", quantity: 1, unitPrice: 2.5 };

test("a price that includes 15% VAT shows the tax without adding it", () => {
  expect(orderTotals([espresso], { taxPercent: 15, taxIncluded: true })).toMatchObject({ subtotal: 2.5, tax: 0.33, total: 2.5 });
});

test("a price without VAT gets 15% added on top", () => {
  expect(orderTotals([espresso], { taxPercent: 15, taxIncluded: false })).toMatchObject({ subtotal: 2.5, tax: 0.38, total: 2.88 });
});

test("tax added on top comes after the discount: 110 - 10 + 15 = 115", () => {
  const totals = orderTotals([{ id: "a", name: "A", quantity: 1, unitPrice: 110 }], {
    discount: { id: "d", name: "Regular Guest", type: "amount", value: 10 },
    taxPercent: 15,
    taxIncluded: false,
  });
  expect(totals).toMatchObject({ subtotal: 110, manualDiscount: 10, tax: 15, total: 115 });
});

test("1 + 1 makes the second one free and Family and Friends takes 20% off what is left", () => {
  const offer: Promotion = { id: "pr", name: "Croissant 1 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, scope: { type: "product", productId: "c" } } };
  const totals = orderTotals([{ id: "c", name: "Croissant", quantity: 2, unitPrice: 4 }], {
    promotions: [offer],
    discount: { id: "d", name: "Family and Friends", type: "percent", value: 20 },
  });
  expect(totals.offers).toEqual([{ name: "Croissant 1 + 1", amount: 4 }]);
  expect(totals).toMatchObject({ subtotal: 8, manualDiscount: 0.8, total: 3.2 });
  expect(offerBadge(offer.rule)).toBe("1 + 1");
});

test("cash gives change and refuses less than the total", () => {
  expect(settlePayment("cash", 48, 50)).toEqual({ ok: true, tendered: 50, change: 2 });
  expect(settlePayment("cash", 48, null)).toEqual({ ok: true, tendered: 48, change: 0 });
  expect(settlePayment("cash", 48, 40).ok).toBe(false);
  expect(settlePayment("visa", 48, 100)).toEqual({ ok: true, tendered: 48, change: 0 });
});

test("note buttons add up: 50 + 50 + 10 = 110", () => {
  expect(addCashNote(addCashNote(addCashNote("", 50), 50), 10)).toBe("110.00");
});

test("amounts are read the way people type them", () => {
  expect(parseAmount("50,5")).toBe(50.5);
  expect(parseAmount("")).toBeNull();
});

test("stock never shows below zero unless negative stock may be sold", () => {
  expect(stockLeft(2, 3, false)).toBe(0);
  expect(stockLeft(2, 3, true)).toBe(-1);
});

test("stock out needs a reason and cannot remove more than there is", () => {
  expect(stockProblem({ type: "stock_out", quantity: 5, stock: 2, reason: "Wastage", note: "" })).toContain("Only 2 in stock");
  expect(stockProblem({ type: "stock_out", quantity: 1, stock: 2, reason: "", note: "" })).toBe("Choose a reason.");
  expect(stockProblem({ type: "stock_out", quantity: 1, stock: 2, reason: "Other", note: "" })).toBe("Write the reason in the note.");
  expect(stockProblem({ type: "stock_out", quantity: 1, stock: 2, reason: "Wastage", note: "" })).toBeNull();
});

test("yesterday ends where today begins", () => {
  const now = new Date(2026, 11, 19, 14, 30);
  expect(dayRange(now, 1).to.getTime()).toBe(dayRange(now, 0).from.getTime());
});

test("the customer's own discount comes off what is left after offers, beside the picked discount", () => {
  const totals = orderTotals([{ id: "a", name: "A", quantity: 1, unitPrice: 100 }], {
    cardPercent: 10,
    discount: { id: "d", name: "Family and Friends", type: "percent", value: 20 },
  });
  expect(totals).toMatchObject({ manualDiscount: 20, customerDiscount: 10, total: 70 });
});

test("an item whose stock is not counted has no stock left to show and is never blocked", () => {
  expect(stockLeft(null, 3, false)).toBeNull();
});

test("a 1 + 1 offer adds the free one by itself after each paid one", () => {
  const croissant = { id: "c", category: "Bakery" };
  const onePlusOne: Promotion = { id: "pr", name: "Croissant 1 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, scope: { type: "product", productId: "c" } } };
  expect(freeUnitsDue(croissant, 1, [onePlusOne])).toBe(1);
  expect(freeUnitsDue(croissant, 2, [onePlusOne])).toBe(0);
  expect(freeUnitsDue(croissant, 3, [onePlusOne])).toBe(1);
  expect(freeUnitsDue({ id: "other", category: "Bakery" }, 1, [onePlusOne])).toBe(0);
  expect(freeUnitsDue(croissant, 1, [{ ...onePlusOne, active: false }])).toBe(0);
});

test("2 + 1 adds the free one after the second, and a half-price second item adds nothing", () => {
  const scope = { type: "category" as const, category: "Bakery" };
  const twoPlusOne: Promotion = { id: "a", name: "2 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 2, free: 1, scope } };
  const halfPrice: Promotion = { id: "b", name: "2nd half", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, percentOff: 50, scope } };
  const item = { id: "c", category: "Bakery" };
  expect([1, 2, 3, 4, 5].map((quantity) => freeUnitsDue(item, quantity, [twoPlusOne]))).toEqual([0, 1, 0, 0, 1]);
  expect(freeUnitsDue(item, 1, [halfPrice])).toBe(0);
});
