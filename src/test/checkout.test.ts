import { describe, expect, it } from "vitest";

import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import { ApiError, type CheckoutInput, type OrderDraft } from "@/integrations/beanz/types";
import { paymentMethodEnabled, paymentProblem, priceSale, quickCashAmounts, settlePayment, shareByWeight } from "@/pos/checkout";
import { branchPricing } from "@/pos/cart";
import { addedTax, containedTax, orderTotals } from "@/pos/order";
import { DEFAULT_PRINTING } from "@/pos/printing";
import { saleReceiptLines } from "@/pos/receipt";
import { DEFAULT_SETTINGS } from "@/pos/settings";

async function place(username = "manager") {
  const session = await demoApi.login(username, DEMO_PASSWORD);
  const company = (await demoApi.listCompanies(session))[0];
  if (!company) throw new Error("no sample company");
  const branch = (await demoApi.listBranches(session, company.id))[0];
  if (!branch) throw new Error("no sample branch");
  // Sales are completed only inside an open shift; opening one twice gives the same shift back.
  await demoApi.openShift(session, company, branch, 0);
  return { session, company, branch };
}

let requests = 0;
const requestId = () => `00000000-0000-4000-8000-${String(++requests).padStart(12, "0")}`;

type Placed = Awaited<ReturnType<typeof place>>;

/** The total a till would show for this draft in this branch, priced exactly as the app does. */
async function shownTotal(where: Placed, draft: OrderDraft) {
  const [settings, promotions, menu] = await Promise.all([
    demoApi.getSettings(where.session, where.company, where.branch),
    demoApi.listPromotions(where.session, where.company),
    demoApi.listProducts(where.session, where.company, where.branch),
  ]);
  return orderTotals(draft.lines, branchPricing(draft, promotions, menu, settings)).total;
}

describe("payment rules", () => {
  it("cash must cover the total and gives change", () => {
    expect(paymentProblem(23.5, { method: "cash", tendered: 20 })).toBe("The amount given is less than the total.");
    expect(paymentProblem(23.5, { method: "cash", tendered: 50 })).toBeNull();
    expect(settlePayment(23.5, { method: "cash", tendered: 50 })).toEqual({ method: "cash", amount: 23.5, tendered: 50, change: 26.5 });
  });

  it("cards, Mada and platform pay the exact total with no change", () => {
    expect(settlePayment(23.5, { method: "card", tendered: 999 })).toEqual({ method: "card", amount: 23.5, tendered: 23.5, change: 0 });
    expect(settlePayment(23.5, { method: "visa", tendered: 999 })).toEqual({ method: "visa", amount: 23.5, tendered: 23.5, change: 0 });
    expect(settlePayment(23.5, { method: "mastercard", tendered: 999 })).toEqual({ method: "mastercard", amount: 23.5, tendered: 23.5, change: 0 });
    expect(settlePayment(10, { method: "bank_transfer", tendered: 10, reference: " TRX-9 " })).toEqual({
      method: "bank_transfer", amount: 10, tendered: 10, change: 0, reference: "TRX-9",
    });
    expect(paymentProblem(10, { method: "platform", tendered: 10 })).toBe("Choose the delivery platform.");
    expect(settlePayment(10, { method: "platform", tendered: 10, platformId: "x" }, "Jahez")?.platform).toBe("Jahez");
  });

  it("customer balance needs a customer whose balance covers the total", () => {
    expect(paymentProblem(10, { method: "prepaid_balance", tendered: 10 })).toMatch(/no customer/);
    expect(paymentProblem(10, { method: "prepaid_balance", tendered: 10 }, 9.99)).toBe("The customer's balance is less than the total.");
    expect(paymentProblem(10, { method: "prepaid_balance", tendered: 10 }, 10)).toBeNull();
  });

  it("checks each branch's switches and treats old card sales as either card type", () => {
    expect(paymentMethodEnabled("cash", ["visa"])).toBe(false);
    expect(paymentMethodEnabled("visa", ["visa"])).toBe(true);
    expect(paymentMethodEnabled("mastercard", ["visa"])).toBe(false);
    expect(paymentMethodEnabled("card", ["mastercard"])).toBe(true);
    expect(paymentMethodEnabled("card", [])).toBe(false);
    expect(paymentMethodEnabled("platform", [])).toBe(true);
  });

  it("takes no payment when nothing is due", () => {
    expect(settlePayment(0, { method: "cash", tendered: 0 })).toBeNull();
    expect(paymentProblem(0, { method: "platform", tendered: 0 })).toBeNull();
  });

  it("offers the exact amount and the next round notes", () => {
    expect(quickCashAmounts(23.5)).toEqual([23.5, 25, 30, 50]);
    expect(quickCashAmounts(50)).toEqual([50, 100]);
  });
});

describe("tax added after discounts", () => {
  it("adds the branch's percentage to the discounted amount", () => {
    expect(addedTax(100, 15)).toBe(15);
    expect(addedTax(23, 15)).toBe(3.45);
    expect(addedTax(0, 15)).toBe(0);
  });

  it("takes the tax out of an amount that already contains it", () => {
    expect(containedTax(115, 15)).toBe(15);
    expect(containedTax(23, 15)).toBe(3);
    expect(containedTax(0, 15)).toBe(0);
    expect(containedTax(100, 0)).toBe(0);
  });

  it("is shared over the items to the cent", () => {
    const shares = shareByWeight(1, [10, 10, 10]);
    expect(shares.reduce((sum, share) => sum + Math.round(share * 100), 0)).toBe(100);
    expect(shareByWeight(3, [0, 23])).toEqual([0, 3]);
  });
});

describe("pricing a sale", () => {
  it("puts an item offer on its item and order discounts on the order", () => {
    const draft: OrderDraft = {
      customer: { mobile: "", name: "", discountPercent: 10 },
      lines: [
        { id: "a", name: "A", quantity: 2, unitPrice: 10 },
        { id: "b", name: "B", quantity: 1, unitPrice: 20 },
      ],
      discount: { id: "d1", name: "Family", type: "amount", value: 5 },
      customerDiscountApplied: true,
    };
    const sale = priceSale(draft, {
      cardPercent: 10,
      discount: draft.discount,
      promotions: [{ id: "o1", name: "1 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, scope: { type: "product", productId: "a" } } }],
    });
    expect(sale.lines.map((line) => [line.discount, line.total])).toEqual([[10, 10], [0, 20]]);
    expect(sale.discounts.map((item) => [item.source, item.amount, item.lineId])).toEqual([
      ["offer", 10, "a"],
      ["order_discount", 5, undefined],
      ["customer_discount", 3, undefined],
    ]);
    expect(sale.totals.total).toBe(22);
    expect(sale.discountTotal).toBe(18);
  });
});

describe("checkout", () => {
  async function firstStocked() {
    const where = await place();
    const products = await demoApi.listProducts(where.session, where.company, where.branch);
    const product = products.find((item) => (item.stock ?? 0) >= 3);
    if (!product) throw new Error("no stocked sample item");
    return { ...where, product };
  }

  const input = (draft: OrderDraft, expectedTotal: number, payment: CheckoutInput["payment"]): CheckoutInput => ({
    requestId: requestId(), draft, expectedTotal, payment,
  });

  it("saves a cash sale with an invoice number, change and VAT, and takes the items out of stock", async () => {
    const { session, company, branch, product } = await firstStocked();
    const draft: OrderDraft = { customer: { mobile: "", name: "" }, lines: [{ id: product.id, name: product.name, quantity: 2, unitPrice: product.price }] };
    const total = await shownTotal({ session, company, branch }, draft);
    const sale = await demoApi.checkout(session, company, branch, input(draft, total, { method: "cash", tendered: total + 5 }));
    expect(sale.invoiceNumber).toMatch(/^INV-\d{6}$/);
    expect(sale.total).toBe(total);
    expect(sale.payment).toMatchObject({ method: "cash", amount: total, change: 5 });
    expect(sale.tax).toBe(containedTax(sale.subtotal - sale.discountTotal, sale.taxPercent));
    expect(sale.taxPercent).toBe(15);
    expect(sale.cashierName).toBe(session.user.displayName);
    const after = (await demoApi.listProducts(session, company, branch)).find((item) => item.id === product.id);
    expect(after?.stock).toBe((product.stock ?? 0) - 2);

    const receipt = saleReceiptLines(DEFAULT_PRINTING.pos, company, branch, sale);
    const cells = receipt.flatMap((line) => (line.type === "columns" ? [line.cells.join("|")] : []));
    expect(cells).toContain(`Invoice|${sale.invoiceNumber}`);
    expect(cells.some((cell) => cell.startsWith("Tax 15%|"))).toBe(true);
    expect(cells).toContain(`Net Total|SAR ${total.toFixed(2)}`);
    expect(cells.some((cell) => cell.startsWith("Change|"))).toBe(true);
  });

  it("saves the same checkout only once when it is sent twice", async () => {
    const { session, company, branch, product } = await firstStocked();
    const draft: OrderDraft = { customer: { mobile: "", name: "" }, lines: [{ id: product.id, name: product.name, quantity: 1, unitPrice: product.price }] };
    const total = await shownTotal({ session, company, branch }, draft);
    const once = input(draft, total, { method: "card", tendered: total });
    const first = await demoApi.checkout(session, company, branch, once);
    const second = await demoApi.checkout(session, company, branch, once);
    expect(second.invoiceNumber).toBe(first.invoiceNumber);
    const after = (await demoApi.listProducts(session, company, branch)).find((item) => item.id === product.id);
    expect(after?.stock).toBe((product.stock ?? 0) - 1);
  });

  it("refuses a total the menu does not agree with, and cash that does not cover it", async () => {
    const { session, company, branch, product } = await firstStocked();
    const draft: OrderDraft = { customer: { mobile: "", name: "" }, lines: [{ id: product.id, name: product.name, quantity: 1, unitPrice: 0.01 }] };
    await expect(demoApi.checkout(session, company, branch, input(draft, 0.01, { method: "cash", tendered: 1 }))).rejects.toMatchObject({ kind: "price_changed" });
    const total = await shownTotal(
      { session, company, branch },
      { ...draft, lines: [{ ...draft.lines[0]!, unitPrice: product.price }] },
    );
    await expect(
      demoApi.checkout(session, company, branch, input(draft, total, { method: "cash", tendered: total - 0.01 })),
    ).rejects.toMatchObject({ kind: "invalid_payment" });
    const after = (await demoApi.listProducts(session, company, branch)).find((item) => item.id === product.id);
    expect(after?.stock).toBe(product.stock);
  });

  it("refuses to sell more than the stock", async () => {
    const { session, company, branch, product } = await firstStocked();
    const quantity = (product.stock ?? 0) + 1;
    const draft: OrderDraft = { customer: { mobile: "", name: "" }, lines: [{ id: product.id, name: product.name, quantity, unitPrice: product.price }] };
    // The total a till would show, offers included, so only the stock can refuse it.
    const shown = await shownTotal({ session, company, branch }, draft);
    const attempt = demoApi.checkout(session, company, branch, input(draft, shown, { method: "card", tendered: 0 }));
    await expect(attempt).rejects.toBeInstanceOf(ApiError);
    await expect(attempt).rejects.toMatchObject({ kind: "insufficient_stock" });
  });

  it("offers a platform only after the admin enables it, and records it on the sale", async () => {
    const { session, company, branch, product } = await firstStocked();
    expect(await demoApi.listPaymentPlatforms(session, company)).toEqual([]);
    const catalog = await demoApi.listCatalog(session, company, branch);
    expect(catalog.platforms.map((platform) => platform.name)).toEqual(["Keeta", "Noon", "HungerStation", "Jahez"]);
    const jahez = catalog.platforms.find((platform) => platform.name === "Jahez");
    if (!jahez) throw new Error("no Jahez");
    const draft: OrderDraft = { customer: { mobile: "", name: "" }, lines: [{ id: product.id, name: product.name, quantity: 1, unitPrice: product.price }] };
    const total = await shownTotal({ session, company, branch }, draft);
    await expect(
      demoApi.checkout(session, company, branch, input(draft, total, { method: "platform", tendered: total, platformId: jahez.id })),
    ).rejects.toMatchObject({ kind: "invalid_payment" });

    await demoApi.saveCatalogRecord(session, company, branch, { kind: "platform", id: jahez.id, name: "Jahez", sortOrder: jahez.sortOrder, active: true });
    const offered = await demoApi.listPaymentPlatforms(session, company);
    expect(offered.map((platform) => platform.name)).toEqual(["Jahez"]);
    expect(offered[0]?.logoUrl).toBeTruthy();
    const sale = await demoApi.checkout(
      session, company, branch,
      input(draft, total, { method: "platform", tendered: total, platformId: jahez.id, reference: "JZ-77" }),
    );
    expect(sale.payment).toMatchObject({ method: "platform", platform: "Jahez", reference: "JZ-77", change: 0 });
  });

  it("refuses a payment method the branch has disabled", async () => {
    const { session, company, branch, product } = await firstStocked();
    const settings = await demoApi.getSettings(session, company, branch);
    const draft: OrderDraft = { customer: { mobile: "", name: "" }, lines: [{ id: product.id, name: product.name, quantity: 1, unitPrice: product.price }] };
    const total = await shownTotal({ session, company, branch }, draft);
    await demoApi.saveSettings(session, company, branch, { ...settings, enabledPaymentMethods: ["cash"] });
    try {
      await expect(
        demoApi.checkout(session, company, branch, input(draft, total, { method: "visa", tendered: total })),
      ).rejects.toMatchObject({ kind: "invalid_payment" });
      const sale = await demoApi.checkout(session, company, branch, input(draft, total, { method: "cash", tendered: total }));
      expect(sale.payment?.method).toBe("cash");
    } finally {
      await demoApi.saveSettings(session, company, branch, settings);
    }
  });

  it("takes a customer-balance payment off the customer's balance, and refuses one the balance can't cover", async () => {
    const { session, company, branch, product } = await firstStocked();
    const lines = [{ id: product.id, name: product.name, quantity: 1, unitPrice: product.price }];
    const total = await shownTotal({ session, company, branch }, { customer: { mobile: "", name: "" }, lines });
    const customers = (await demoApi.listCatalog(session, company, branch)).customers;
    const rich = customers.find((customer) => customer.prepaidBalance >= total);
    const poor = customers.find((customer) => customer.prepaidBalance < total);
    if (!rich || !poor) throw new Error("sample customers changed");
    await expect(
      demoApi.checkout(session, company, branch, input({ customer: { mobile: poor.mobile, name: poor.name }, lines }, total, { method: "prepaid_balance", tendered: total })),
    ).rejects.toMatchObject({ kind: "insufficient_balance" });
    await demoApi.checkout(session, company, branch, input({ customer: { mobile: rich.mobile, name: rich.name }, lines }, total, { method: "prepaid_balance", tendered: total }));
    const after = (await demoApi.listCatalog(session, company, branch)).customers.find((customer) => customer.id === rich.id);
    expect(after?.prepaidBalance).toBeCloseTo(rich.prepaidBalance - total, 2);
  });
});

describe("branch tax", () => {
  const lines = [{ id: "a", name: "Tea", quantity: 2, unitPrice: 11.5 }];

  it("adds tax after discounts at the branch's rate", () => {
    expect(orderTotals(lines, { taxPercent: 15 })).toMatchObject({ discountedTotal: 23, tax: 3.45, total: 26.45, taxPercent: 15 });
    expect(orderTotals(lines, { taxPercent: 5 })).toMatchObject({ discountedTotal: 23, tax: 1.15, total: 24.15, taxPercent: 5 });
    expect(orderTotals(lines, { taxPercent: 0 })).toMatchObject({ discountedTotal: 23, tax: 0, total: 23, taxPercent: 0 });
    expect(orderTotals(lines)).toMatchObject({ discountedTotal: 23, total: 23, tax: 0 });
  });

  it("takes the tax out of the total when the branch's prices already contain it", () => {
    expect(orderTotals(lines, { taxPercent: 15, taxIncluded: true })).toMatchObject({
      discountedTotal: 23,
      tax: 3,
      total: 23,
      taxPercent: 15,
    });
    expect(orderTotals(lines, { taxPercent: 0, taxIncluded: true })).toMatchObject({ tax: 0, total: 23 });
  });

  it("uses each product's Include VAT choice and still shows the contained VAT", () => {
    const draft: OrderDraft = {
      customer: { mobile: "", name: "" },
      lines: [
        { id: "included", name: "Included tea", quantity: 1, unitPrice: 11.5 },
        { id: "excluded", name: "Excluded coffee", quantity: 1, unitPrice: 10 },
      ],
    };
    const products = [
      { id: "included", name: "Included tea", category: "Drinks", price: 11.5, isIncludeVat: true },
      { id: "excluded", name: "Excluded coffee", category: "Drinks", price: 10, isIncludeVat: false },
    ];
    const settings = { ...DEFAULT_SETTINGS, taxPercent: 15, taxIncludedInPrices: false };
    expect(orderTotals(draft.lines, branchPricing(draft, [], products, settings))).toMatchObject({
      subtotal: 21.5,
      discountedTotal: 21.5,
      tax: 3,
      total: 23,
    });
    expect(orderTotals(draft.lines, branchPricing(draft, [], products, { ...settings, taxIncludedInPrices: true })))
      .toMatchObject({ tax: 3, total: 23 });
  });

  it("keeps Net Total at Total minus Discount when prices contain the tax", () => {
    const draft: OrderDraft = {
      customer: { mobile: "", name: "" },
      lines: [{ id: "a", name: "Order", quantity: 1, unitPrice: 110 }],
      discount: { id: "d", name: "Discount", type: "amount", value: 10 },
    };
    const sale = priceSale(draft, { discount: draft.discount, taxPercent: 15, taxIncluded: true });
    expect(sale.totals).toMatchObject({ subtotal: 110, manualDiscount: 10, discountedTotal: 100, tax: 13.04, total: 100 });
    expect(sale.discountTotal).toBe(10);
  });

  it("matches Total 110 minus Discount 10 plus Tax 15 equals Net Total 115", () => {
    const draft: OrderDraft = {
      customer: { mobile: "", name: "" },
      lines: [{ id: "a", name: "Order", quantity: 1, unitPrice: 110 }],
      discount: { id: "d", name: "Discount", type: "amount", value: 10 },
    };
    const sale = priceSale(draft, { discount: draft.discount, taxPercent: 15 });
    expect(sale.totals).toMatchObject({ subtotal: 110, manualDiscount: 10, discountedTotal: 100, tax: 15, total: 115 });
    expect(sale.discountTotal).toBe(10);
  });

  it("accepts a rate from 0 to 100 and falls back to 15% for anything else", async () => {
    const { normalizeSettings, parseTaxPercent } = await import("@/pos/settings");
    expect(parseTaxPercent("7.5")).toBe(7.5);
    expect(parseTaxPercent("0")).toBe(0);
    expect(parseTaxPercent("")).toBeNull();
    expect(parseTaxPercent("-1")).toBeNull();
    expect(parseTaxPercent("101")).toBeNull();
    expect(normalizeSettings({ taxPercent: 5 }).taxPercent).toBe(5);
    expect(normalizeSettings({ taxPercent: 0 }).taxPercent).toBe(0);
    expect(normalizeSettings({}).taxPercent).toBe(15);
    expect(normalizeSettings({ taxPercent: 250 }).taxPercent).toBe(15);
  });

  it("each branch sells with its own tax rate", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session)).find((item) => item.name === "Lasani Cafe");
    if (!company) throw new Error("no Lasani Cafe");
    const [first, second] = await demoApi.listBranches(session, company.id);
    if (!first || !second) throw new Error("needs two branches");
    await demoApi.saveSettings(session, company, first, { ...(await demoApi.getSettings(session, company, first)), taxPercent: 5 });
    await demoApi.saveSettings(session, company, second, { ...(await demoApi.getSettings(session, company, second)), taxPercent: 0 });
    const sell = async (branch: typeof first) => {
      await demoApi.openShift(session, company, branch, 0);
      const product = (await demoApi.listProducts(session, company, branch)).find((item) => item.stock === undefined || item.stock > 0);
      if (!product) throw new Error("nothing to sell");
      const draft: OrderDraft = { customer: { mobile: "", name: "" }, lines: [{ id: product.id, name: product.name, quantity: 1, unitPrice: product.price }] };
      const total = await shownTotal({ session, company, branch }, draft);
      return demoApi.checkout(session, company, branch, { requestId: requestId(), draft, expectedTotal: total, payment: { method: "card", tendered: total } });
    };
    const taxed = await sell(first);
    expect(taxed.taxPercent).toBe(5);
    const discountedTotal = taxed.subtotal - taxed.discountTotal;
    expect(taxed.tax).toBe(containedTax(discountedTotal, 5));
    expect(taxed.total).toBe(discountedTotal);
    const untaxed = await sell(second);
    expect(untaxed).toMatchObject({ taxPercent: 0, tax: 0 });
    await demoApi.saveSettings(session, company, first, { ...(await demoApi.getSettings(session, company, first)), taxPercent: 15 });
    await demoApi.saveSettings(session, company, second, { ...(await demoApi.getSettings(session, company, second)), taxPercent: 15 });
  });
});
