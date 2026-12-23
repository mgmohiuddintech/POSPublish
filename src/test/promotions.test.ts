import { describe, expect, it } from "vitest";

import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import type { Promotion } from "@/integrations/beanz/types";
import { orderTotals } from "@/pos/order";
import { cartPricing } from "@/pos/cart";
import { canGiveDiscount, canManagePromotions, discountLabel, discountOptionText, offerBadge, offerBadgesFor, promotionProblem, promotionSummary } from "@/pos/promotions";
import { liveApi } from "@/integrations/beanz/live";

const water = { id: "water", name: "Water", quantity: 3, unitPrice: 1 };
const noodles = { id: "noodles", name: "Noodles", quantity: 2, unitPrice: 20 };
const categoryOf = (id: string) => (id === "noodles" ? "Chinese" : "Drinks");

const chinese10: Promotion = { id: "a", name: "Chinese 10%", active: true, rule: { kind: "percent_off", percent: 10, scope: { type: "category", category: "Chinese" } } };
const water2plus1: Promotion = { id: "b", name: "Water 2 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 2, free: 1, scope: { type: "product", productId: "water" } } };
const tenOff40: Promotion = { id: "c", name: "10 off 40", active: true, rule: { kind: "amount_off_order", amount: 10, minOrder: 40 } };

describe("discounts on an order", () => {
  const family = { id: "d1", name: "Family and Friends", type: "percent", value: 10 } as const;
  const regular = { id: "d2", name: "Regular Guest", type: "amount", value: 5 } as const;

  it("takes the picked ready-made discount off the order", () => {
    expect(orderTotals([noodles], { discount: family })).toMatchObject({ manualDiscount: 4, total: 36 });
    expect(orderTotals([noodles], { discount: regular })).toMatchObject({ manualDiscount: 5, total: 35 });
    expect(discountLabel(family)).toBe("Family and Friends (10%)");
    expect(discountOptionText(regular, "SAR")).toBe("SAR 5.00 off");
  });

  it("never takes the total below zero", () => {
    const totals = orderTotals([water], { discount: { ...regular, value: 50 }, cardPercent: 50 });
    expect(totals).toMatchObject({ manualDiscount: 3, discount: 0, total: 0 });
  });

  it("offers Family and Friends among the company's ready-made discounts", async () => {
    const cashier = await demoApi.login("cashier", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(cashier))[0]!;
    expect((await demoApi.listDiscountOptions(cashier, company)).map((o) => o.name)).toContain("Family and Friends");
  });

  it("takes the customer's discount off only after Customer Discount is pressed", () => {
    const customer = { mobile: "1", name: "A", discountPercent: 10 };
    expect(orderTotals([noodles], cartPricing({ customer, lines: [noodles] })).total).toBe(40);
    expect(orderTotals([noodles], cartPricing({ customer, lines: [noodles], customerDiscountApplied: true })).total).toBe(36);
  });

  it("can be given by every user of the company", () => {
    expect(canGiveDiscount("cashier")).toBe(true);
    expect(canGiveDiscount("manager")).toBe(true);
    expect(canGiveDiscount(null)).toBe(false);
  });
});

describe("offers", () => {
  it("takes a percentage off the items of its group only", () => {
    const totals = orderTotals([water, noodles], { promotions: [chinese10], categoryOf });
    expect(totals.offers).toEqual([{ id: "a", name: "Chinese 10%", amount: 4 }]);
    expect(totals.total).toBe(39);
  });

  it("gives one free for every two bought", () => {
    expect(orderTotals([water], { promotions: [water2plus1], categoryOf }).total).toBe(2);
    expect(orderTotals([{ ...water, quantity: 2 }], { promotions: [water2plus1], categoryOf }).total).toBe(2);
    expect(orderTotals([{ ...water, quantity: 7 }], { promotions: [water2plus1], categoryOf }).total).toBe(5);
  });

  it("gives the 2nd item at half price, and one free with 1 + 1", () => {
    const half: Promotion = { id: "h", name: "2nd half", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, percentOff: 50, scope: { type: "product", productId: "noodles" } } };
    const onePlusOne: Promotion = { id: "o", name: "1 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, scope: { type: "product", productId: "noodles" } } };
    expect(orderTotals([noodles], { promotions: [half] }).total).toBe(30);
    expect(orderTotals([{ ...noodles, quantity: 1 }], { promotions: [half] }).total).toBe(20);
    expect(orderTotals([noodles], { promotions: [onePlusOne] }).total).toBe(20);
    expect(offerBadge(half.rule)).toBe("2nd 50% off");
    expect(offerBadge(onePlusOne.rule)).toBe("1 + 1");
    expect(offerBadgesFor({ id: "noodles", category: "Chinese" }, [half, chinese10, tenOff40])).toEqual(["2nd 50% off", "10% off"]);
    expect(offerBadgesFor({ id: "water", category: "Drinks" }, [half, chinese10, tenOff40])).toEqual([]);
    expect(promotionSummary(half.rule, "SAR", () => "Noodles")).toBe("Buy 1 get 1 at 50% off on Noodles");
  });

  it("takes an amount off only once the order is big enough", () => {
    expect(orderTotals([noodles], { promotions: [tenOff40] }).total).toBe(30);
    expect(orderTotals([{ ...noodles, quantity: 1 }], { promotions: [tenOff40] }).total).toBe(20);
  });

  it("ignores an offer that is turned off", () => {
    expect(orderTotals([noodles], { promotions: [{ ...chinese10, active: false }], categoryOf }).total).toBe(40);
  });

  it("applies offers first, then the cashier's and the card's discount on what is left", () => {
    const totals = orderTotals([water, noodles], {
      promotions: [chinese10, water2plus1, tenOff40],
      categoryOf,
      discount: { id: "d", name: "Family", type: "percent", value: 10 },
      cardPercent: 10,
    });
    // 43 - 4 (Chinese) - 1 (water) - 10 (order) = 28, then 2.80 and 2.80 off.
    expect(totals).toMatchObject({ subtotal: 43, manualDiscount: 2.8, discount: 2.8, total: 22.4 });
  });

  it("says what an offer does in one line", () => {
    expect(promotionSummary(chinese10.rule, "SAR")).toBe("10% off Chinese");
    expect(promotionSummary(water2plus1.rule, "SAR", () => "Water")).toBe("Buy 2 get 1 free on Water");
    expect(promotionSummary(tenOff40.rule, "SAR")).toBe("SAR 10.00 off orders of SAR 40.00 or more");
  });

  it("refuses an offer with no name, a bad number or nothing chosen", () => {
    expect(promotionProblem({ name: " ", rule: chinese10.rule })).toMatch(/name/);
    expect(promotionProblem({ name: "x", rule: { kind: "percent_off", percent: 0, scope: { type: "all" } } })).toMatch(/1 to 100/);
    expect(promotionProblem({ name: "x", rule: { kind: "buy_x_get_y", buy: 1.5, free: 1, scope: { type: "all" } } })).toMatch(/whole/);
    expect(promotionProblem({ name: "x", rule: { kind: "percent_off", percent: 5, scope: { type: "category", category: "" } } })).toMatch(/group/);
    expect(promotionProblem({ name: "x", rule: chinese10.rule })).toBeNull();
  });

  it("does not allow anyone, including admins, to add or change API offers", async () => {
    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const cashier = await demoApi.login("cashier", DEMO_PASSWORD);
    const peacock = (await demoApi.listCompanies(admin)).find((c) => c.name === "Peacock Restaurant");
    if (!peacock) throw new Error("Sample company missing");
    const before = await demoApi.listPromotions(admin, peacock);
    const offer = before[0];
    if (!offer) throw new Error("Sample offer missing");
    for (const role of ["admin", "manager", "cashier"] as const) expect(canManagePromotions(role)).toBe(false);
    for (const api of [demoApi, liveApi]) {
      for (const session of [admin, cashier]) {
        await expect(api.createPromotion(session, peacock, { name: "Mine", rule: chinese10.rule })).rejects.toMatchObject({ kind: "forbidden" });
        await expect(api.setPromotionActive(session, peacock, offer.id, false)).rejects.toMatchObject({ kind: "forbidden" });
      }
    }
    expect(await demoApi.listPromotions(admin, peacock)).toEqual(before);
  });
});
