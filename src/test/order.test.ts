import { describe, expect, it } from "vitest";

import type { Product } from "@/integrations/beanz";
import { addProduct, canAddProduct, changeQuantity, orderTotals, stockLeft } from "@/pos/order";
import { CURRENCIES, DEFAULT_SETTINGS, formatMoney, menuGroups } from "@/pos/settings";

const latte: Product = { id: "latte", name: "Caffè Latte", category: "Hot Coffee", price: 4.25 };
const cookie: Product = { id: "cookie", name: "Cookie", category: "Bakery", price: 2.5 };

describe("order", () => {
  it("adds a new line, then raises its quantity when the same product is added again", () => {
    let lines = addProduct([], latte);
    lines = addProduct(lines, cookie);
    lines = addProduct(lines, latte);
    expect(lines).toEqual([
      { id: "latte", name: "Caffè Latte", quantity: 2, unitPrice: 4.25 },
      { id: "cookie", name: "Cookie", quantity: 1, unitPrice: 2.5 },
    ]);
  });

  it("keeps the product's VAT choice on its order line", () => {
    expect(addProduct([], { ...latte, isIncludeVat: true })[0]).toMatchObject({ taxIncluded: true });
    expect(addProduct([], { ...latte, isIncludeVat: false })[0]).toMatchObject({ taxIncluded: false });
  });

  it("totals quantity times price without rounding drift", () => {
    let lines = addProduct([], latte);
    lines = changeQuantity(lines, "latte", 2); // 3 x 4.25
    lines = addProduct(lines, cookie); // 1 x 2.50
    expect(orderTotals(lines)).toMatchObject({ subtotal: 15.25, tax: 0, total: 15.25, itemCount: 4 });
  });

  it("removes a line when its quantity reaches zero", () => {
    const lines = changeQuantity(addProduct([], latte), "latte", -1);
    expect(lines).toEqual([]);
    expect(orderTotals(lines).total).toBe(0);
  });
});

describe("stock", () => {
  it("does not allow a product with no stock to be added", () => {
    expect(canAddProduct({ ...latte, stock: 0 }, 0)).toBe(false);
  });

  it("allows adding until all of the stock is on the order", () => {
    const two = { ...cookie, stock: 2 };
    expect(canAddProduct(two, 0)).toBe(true);
    expect(stockLeft(two, 1)).toBe(1);
    expect(canAddProduct(two, 2)).toBe(false);
  });

  it("never blocks a product whose stock is not tracked", () => {
    expect(stockLeft(latte, 50)).toBeNull();
    expect(canAddProduct(latte, 50)).toBe(true);
  });
});

describe("sample menus per company", () => {
  it("shows restaurant food for Peacock Restaurant and cafe items for Lasani Cafe", async () => {
    const { demoApi, DEMO_PASSWORD } = await import("@/integrations/beanz/demo");
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const companies = await demoApi.listCompanies(session);
    const namesFor = async (companyName: string) => {
      const company = companies.find((c) => c.name === companyName)!;
      const branch = (await demoApi.listBranches(session, company.id))[0]!;
      return (await demoApi.listProducts(session, company, branch)).map((p) => p.name);
    };
    const peacock = await namesFor("Peacock Restaurant");
    const lasani = await namesFor("Lasani Cafe");
    expect(peacock).toContain("Butter Chicken");
    expect(peacock).toContain("Hyderabadi Chicken Dum Biryani");
    expect(peacock).toContain("Hyderabadi Haleem");
    expect(peacock).toContain("Chicken Manchurian");
    expect(peacock).toContain("Rasmalai");
    expect(peacock).not.toContain("Cappuccino");
    expect(lasani).toContain("Cappuccino");
    expect(lasani).not.toContain("Hyderabadi Haleem");
    expect(lasani).toContain("Lasani Water 300ml");
    expect(peacock).toContain("Peacock Water 300ml");
    expect(peacock).not.toContain("Lasani Water 300ml");
  });
});

describe("system settings", () => {
  const soldOut: Product = { id: "x", name: "X", category: "C", price: 1, stock: 0 };

  it("sells an item with no stock only when Sale Negative Stock is on", () => {
    expect(canAddProduct(soldOut, 0)).toBe(false);
    expect(canAddProduct(soldOut, 0, true)).toBe(true);
    expect(stockLeft(soldOut, 2, true)).toBe(-2);
    expect(stockLeft(soldOut, 2)).toBe(0);
  });

  it("shows amounts in the chosen currency: SAR, USD or INR", () => {
    expect(CURRENCIES.map((c) => c.code)).toEqual(["SAR", "USD", "INR"]);
    expect(formatMoney(12.5, "SAR")).toBe("SAR 12.50");
    expect(formatMoney(12.5, "INR")).toBe("INR 12.50");
  });

  it("opens on items by default and lists the groups for the groups-first view", () => {
    expect(DEFAULT_SETTINGS.menuView).toBe("groups");
    expect(
      menuGroups([
        { category: "Chinese" },
        { category: "Desserts" },
        { category: "Chinese", imageUrl: "a.jpg" },
      ]),
    ).toEqual([
      { name: "Chinese", itemCount: 2, imageUrls: ["a.jpg"] },
      { name: "Desserts", itemCount: 1, imageUrls: [] },
    ]);
  });

  it("shows up to four item pictures on a group card", () => {
    const six = ["1", "2", "3", "4", "5", "6"].map((n) => ({ category: "Chinese", imageUrl: `${n}.jpg` }));
    expect(menuGroups(six)[0]?.imageUrls).toEqual(["1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
  });

  it("saves settings for each branch on its own, for admins only", async () => {
    const { demoApi, DEMO_PASSWORD } = await import("@/integrations/beanz/demo");
    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const companies = await demoApi.listCompanies(admin);
    const peacock = companies.find((c) => c.name === "Peacock Restaurant")!;
    const lasani = companies.find((c) => c.name === "Lasani Cafe")!;
    const [malaz, murabba] = await demoApi.listBranches(admin, lasani.id);
    const [farazdaq] = await demoApi.listBranches(admin, peacock.id);
    if (!malaz || !murabba || !farazdaq) throw new Error("Sample branches are required");
    const next = { ...DEFAULT_SETTINGS, sellNegativeStock: true, currency: "INR" as const, displayLayout: "item_unit_qty_price" as const, cardsPerRow: 5, keyboard: "touch" as const };
    const usd = { ...DEFAULT_SETTINGS, currency: "USD" as const };
    expect(await demoApi.saveSettings(admin, lasani, malaz, next)).toEqual(next);
    expect(await demoApi.saveSettings(admin, lasani, murabba, usd)).toEqual(usd);
    expect(await demoApi.getSettings(admin, lasani, malaz)).toEqual(next);
    expect(await demoApi.getSettings(admin, lasani, murabba)).toEqual(usd);
    expect(await demoApi.getSettings(admin, peacock, farazdaq)).toEqual(DEFAULT_SETTINGS);
    // A branch of another company is never saved under this company.
    await expect(demoApi.saveSettings(admin, lasani, farazdaq, next)).rejects.toMatchObject({ kind: "forbidden" });

    const cashier = await demoApi.login("cashier", DEMO_PASSWORD);
    expect(await demoApi.getSettings(cashier, peacock, farazdaq)).toEqual(DEFAULT_SETTINGS);
    await expect(demoApi.saveSettings(cashier, peacock, farazdaq, next)).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.getSettings(cashier, lasani, malaz)).rejects.toMatchObject({ kind: "forbidden" });
    await demoApi.saveSettings(admin, lasani, malaz, DEFAULT_SETTINGS);
    await demoApi.saveSettings(admin, lasani, murabba, DEFAULT_SETTINGS);
  });
});

describe("settings normalization", () => {
  it("keeps valid values and falls back to defaults for missing or unknown ones", async () => {
    const { normalizeSettings } = await import("@/pos/settings");
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ currency: "USD", keyboard: "touch", cardsPerRow: 5 })).toEqual({
      ...DEFAULT_SETTINGS,
      currency: "USD",
      keyboard: "touch",
      cardsPerRow: 5,
    });
    const odd = normalizeSettings({ currency: "EUR", cardsPerRow: 99, menuView: 7, extra: "x" });
    expect(odd).toEqual({ ...DEFAULT_SETTINGS, cardsPerRow: 6 });
    expect(normalizeSettings({ enabledPaymentMethods: ["mastercard", "unknown", "mastercard"] }).enabledPaymentMethods).toEqual(["mastercard"]);
    expect(normalizeSettings({ enabledPaymentMethods: [] }).enabledPaymentMethods).toEqual([]);
    const printed = normalizeSettings({ printing: { pos: { printerName: "Till", paperWidth: "58mm", printPreview: true } } });
    expect(printed.printing?.pos).toMatchObject({ printerName: "Till", paperWidth: "58mm", printPreview: true });
    expect(printed.printing?.kitchen.paperWidth).toBeDefined();
  });
});
