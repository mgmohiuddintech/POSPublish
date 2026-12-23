import { expect, test } from "bun:test";

import { adsLink, adsPlacement, afterOrderSeconds, customerScreenView, scrollShare, welcomeScreenView } from "./customer-screen";
import { orderTotals } from "./money";
import type { Promotion } from "./types";

const onePlusOne: Promotion = { id: "pr", name: "Hot Coffee", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, scope: { type: "product", productId: "c" } } };

test("the customer screen shows the cashier's lines and totals, with offers as one Offer amount", () => {
  const order = { lines: [{ id: "c", name: "Latte", quantity: 2, unitPrice: 11.5 }, { id: "t", name: "Tea", quantity: 1, unitPrice: 4 }] };
  const totals = orderTotals(order.lines, { promotions: [onePlusOne], taxPercent: 15, taxIncluded: true });
  const view = customerScreenView({ companyName: "Lasani Cafe", branchName: "Malaz Branch", logo: "file:///data/pictures/a.png", order, totals, currency: "SAR" });
  expect(view.title).toBe("Lasani Cafe");
  expect(view.subtitle).toBe("Malaz Branch");
  expect(view.logo).toBe("file:///data/pictures/a.png");
  expect(view.lines).toEqual([
    { name: "Latte", detail: "2 x SAR 11.50", unit: "", offer: "Offer - SAR 11.50", quantity: "", amount: "23.00" },
    { name: "Tea", detail: "1 x SAR 4.00", unit: "", offer: "", quantity: "", amount: "4.00" },
  ]);
  expect(view.totals).toEqual([
    { label: "Total", value: "SAR 27.00", strong: false },
    { label: "Offer", value: "- SAR 11.50", strong: false },
    { label: "Tax 15%", value: "SAR 2.02", strong: false },
    { label: "Net Total", value: "SAR 15.50", strong: true },
  ]);
});

test("an empty order shows no lines and a logo that is not saved on the device is left out", () => {
  const view = customerScreenView({ companyName: "Lasani Cafe", branchName: "Malaz Branch", logo: "https://x.example/logo.png", order: { lines: [] }, totals: orderTotals([]), currency: "SAR" });
  expect(view.lines).toEqual([]);
  expect(view.logo).toBe("");
  expect(view.welcome).toBe("Welcome");
});

test("the customer screen follows the branch's choice of columns", () => {
  const order = { lines: [{ id: "t", name: "Tea", quantity: 2, unitPrice: 4 }] };
  const totals = orderTotals(order.lines);
  const input = { companyName: "Lasani Cafe", branchName: "Malaz Branch", order, totals, currency: "SAR" };
  const middle = customerScreenView({ ...input, layout: "item_qty_price" });
  expect(middle.columns).toEqual(["Item", "Qty", "Price"]);
  expect(middle.unitColumn).toBe("");
  expect(middle.lines[0]).toEqual({ name: "Tea", detail: "", unit: "", offer: "", quantity: "2", amount: "8.00" });
  const withUnit = customerScreenView({ ...input, layout: "item_unit_qty_price" });
  expect(withUnit.unitColumn).toBe("Unit Price");
  expect(withUnit.lines[0]).toEqual({ name: "Tea", detail: "SAR 4.00", unit: "4.00", offer: "", quantity: "2", amount: "8.00" });
  const under = customerScreenView({ ...input, layout: "compact" });
  expect(under.columns).toEqual(["Item", "", "Price"]);
  expect(under.lines[0]?.detail).toBe("2 x SAR 4.00");
});

test("the ads link is a full https address or nothing, and rides with the screen's content", () => {
  expect(adsLink(" https://digitalads.beanzinnovations.com/d/3890908b ")).toBe("https://digitalads.beanzinnovations.com/d/3890908b");
  expect(adsLink("http://digitalads.beanzinnovations.com/d/3890908b")).toBe("");
  expect(adsLink("digitalads.beanzinnovations.com/d/3890908b")).toBe("");
  expect(adsLink("javascript:alert(1)")).toBe("");
  expect(adsLink("https://localhost")).toBe("");
  expect(adsLink("")).toBe("");
  expect(adsLink(undefined)).toBe("");
  const view = customerScreenView({ companyName: "Lasani Cafe", branchName: "Malaz Branch", order: { lines: [] }, totals: orderTotals([]), currency: "SAR", adsUrl: "https://digitalads.beanzinnovations.com/d/3890908b" });
  expect(view.ads).toBe("https://digitalads.beanzinnovations.com/d/3890908b");
  expect(customerScreenView({ companyName: "Lasani Cafe", branchName: "Malaz Branch", order: { lines: [] }, totals: orderTotals([]), currency: "SAR" }).ads).toBe("");
});

test("the customer screen follows how far down the cashier's list is scrolled", () => {
  expect(scrollShare(0, 1000, 400)).toBe(0);
  expect(scrollShare(300, 1000, 400)).toBe(0.5);
  expect(scrollShare(900, 1000, 400)).toBe(1);
  // A list that fits shows its newest items.
  expect(scrollShare(0, 300, 400)).toBe(1);
});

test("the ads are placed by size and run, and an open order always stays visible", () => {
  expect(adsPlacement(undefined, false)).toBe("full");
  expect(adsPlacement(undefined, true)).toBe("hidden");
  expect(adsPlacement({ adsSize: "half" }, false)).toBe("half");
  expect(adsPlacement({ adsSize: "half" }, true)).toBe("hidden");
  expect(adsPlacement({ adsRun: "always" }, false)).toBe("full");
  expect(adsPlacement({ adsRun: "always" }, true)).toBe("half");
});

test("after a sale the screen thanks the customer with the total and keeps the ads away", () => {
  const input = { companyName: "Lasani Cafe", branchName: "Malaz Branch", order: { lines: [] }, totals: orderTotals([]), currency: "SAR", adsUrl: "https://ads.example.com/d/1" };
  const idle = customerScreenView(input);
  expect(idle.welcome).toBe("Welcome");
  expect(idle.adsPlace).toBe("full");
  const thanks = customerScreenView({ ...input, after: "thanks", saleTotal: 12.5 });
  expect(thanks.welcome).toBe("Thank you");
  expect(thanks.welcomeNote).toBe("Total SAR 12.50");
  expect(thanks.adsPlace).toBe("hidden");
  expect(customerScreenView({ ...input, after: "rest", adsOptions: { adsRun: "always", adsSide: "right" } })).toMatchObject({ welcome: "Welcome", adsPlace: "half", adsSide: "right" });
  expect(afterOrderSeconds("thanks", 0)).toBe(5);
  expect(afterOrderSeconds("thanks", 30)).toBe(30);
  expect(afterOrderSeconds("rest", 10)).toBe(10);
});

test("with nobody signed in the customer screen shows Welcome, not the sign-in screen, an order or ads", () => {
  const view = welcomeScreenView({ systemName: "BeanzPOS" });
  expect(view.welcome).toBe("Welcome");
  expect(view.title).toBe("BeanzPOS");
  expect(view.lines).toEqual([]);
  expect(view.totals).toEqual([]);
  expect(view.ads).toBe("");
  expect(view.adsPlace).toBe("hidden");
  expect(JSON.stringify(view).toLowerCase()).not.toContain("sign in");
  const chosen = welcomeScreenView({ systemName: "BeanzPOS", companyName: "Lasani Cafe", logo: "file:///data/pictures/a.png" });
  expect(chosen.title).toBe("Lasani Cafe");
  expect(chosen.logo).toBe("file:///data/pictures/a.png");
});
