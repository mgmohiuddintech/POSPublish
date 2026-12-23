import { dashboardMenu } from "@/pos/dashboard";
import { describe, expect, it } from "vitest";

import { DEMO_BRANCH_LICENSE_KEYS, DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import { signInEmail } from "@/integrations/beanz/supabase-browser";
import type { CheckoutInput, OrderDraft, Session } from "@/integrations/beanz/types";
import { branchPricing } from "@/pos/cart";
import {
  DEFAULT_SYSTEM_NAME,
  brandingCssVars,
  brandingProblems,
  dangerConfirmed,
  normalizeBranding,
  webSaleOn,
  readableOn,
} from "@/pos/branding";
import { orderTotals } from "@/pos/order";
import { newCompanyProblems } from "@/signup/validation";

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("system admin sign-in", () => {
  it("signs in with the email as typed, while usernames keep their own address", () => {
    expect(signInEmail("  MG.Mohiuddin76@Gmail.com ")).toBe("mg.mohiuddin76@gmail.com");
    expect(signInEmail(" Syed.Wayez ")).toBe("syed.wayez@beanzpos.local");
  });
});

describe("system name and look rules", () => {
  it("needs a name and accepts only real colours and small PNG, JPEG or WebP logos", () => {
    expect(brandingProblems({ name: "  ", theme: "light", primaryColor: null })).toEqual({ name: "Enter the system name." });
    expect(brandingProblems({ name: "Wayez POS", theme: "dark", primaryColor: "#2563eb", logo: PIXEL })).toEqual({});
    expect(brandingProblems({ name: "x", theme: "light", primaryColor: "red" }).primaryColor).toBeDefined();
    expect(brandingProblems({ name: "x", theme: "light", primaryColor: null, logo: "data:image/svg+xml;base64,AAAA" }).logo).toBeDefined();
    expect(brandingProblems({ name: "x".repeat(41), theme: "light", primaryColor: null }).name).toBeDefined();
  });

  it("falls back to the built-in name and look for a broken record", () => {
    expect(normalizeBranding(null)).toEqual({ name: DEFAULT_SYSTEM_NAME, theme: "light" });
    expect(normalizeBranding({ name: " ", theme: "neon", primaryColor: "url(x)", logoUrl: "javascript:1" })).toEqual({
      name: DEFAULT_SYSTEM_NAME,
      theme: "light",
    });
    expect(normalizeBranding({ name: "Wayez POS", theme: "dark", primaryColor: "#2563EB" })).toEqual({
      name: "Wayez POS",
      theme: "dark",
      primaryColor: "#2563eb",
    });
  });

  it("keeps button text readable on the chosen colour and leaves the built-in red alone", () => {
    expect(readableOn("#1e3a8a")).toBe("#ffffff");
    expect(readableOn("#fde047")).toBe("#14213d");
    expect(brandingCssVars({ name: "x", theme: "light" })).toEqual({});
    expect(brandingCssVars({ name: "x", theme: "light", primaryColor: "#2563eb" })["--primary"]).toBe("#2563eb");
  });

  it("confirms a Danger Zone action only for the exact company name", () => {
    expect(dangerConfirmed(" Peacock Restaurant ", "Peacock Restaurant")).toBe(true);
    expect(dangerConfirmed("peacock restaurant", "Peacock Restaurant")).toBe(false);
    expect(dangerConfirmed("", "")).toBe(false);
  });
});

describe("Danger Zone in preview", () => {
  const signIn = (username: string) => demoApi.login(username, DEMO_PASSWORD);

  it("lets only the system admin add a company, once per unused licence key, with its first branch", async () => {
    const input = {
      name: " Karak House ",
      businessType: "Restaurant",
      phone: "",
      address: "",
      city: "",
      country: "",
      branchName: "Olaya",
      licenseKey: DEMO_BRANCH_LICENSE_KEYS[3]!,
    };
    expect(newCompanyProblems({ ...input, name: " ", businessType: "", branchName: "", licenseKey: "" })).toEqual({
      name: "Enter the company name.",
      businessType: "Choose the type of business.",
      branchName: "Enter a name for the first branch.",
      licenseKey: "Enter the licence key.",
    });

    const cashier = await signIn("cashier");
    const forged: Session = { ...cashier, user: { ...cashier.user, systemAdmin: true } };
    await expect(demoApi.addCompany(forged, input)).rejects.toMatchObject({ kind: "forbidden" });

    const admin = await signIn("manager");
    await expect(demoApi.addCompany(admin, { ...input, licenseKey: "BEANZ-NOT-ISSUED" })).rejects.toMatchObject({ kind: "invalid_license" });
    const before = (await demoApi.listCompanies(admin)).length;

    const added = await demoApi.addCompany(admin, input);
    expect(added).toMatchObject({ name: "Karak House", role: "admin" });
    expect(await demoApi.listCompanies(admin)).toHaveLength(before + 1);
    expect((await demoApi.listBranches(admin, added.id)).map((b) => b.name)).toEqual(["Olaya"]);
    // The key is used up; the new company's admin then adds branches the usual way.
    await expect(demoApi.addCompany(admin, { ...input, name: "Again" })).rejects.toMatchObject({ kind: "invalid_license" });
    expect((await demoApi.listCompanies(cashier)).some((c) => c.id === added.id)).toBe(false);
  });

  it("is closed to everyone but the system admin, whatever the session claims", async () => {
    const cashier = await signIn("cashier");
    expect(cashier.user.systemAdmin).toBeUndefined();
    const forged: Session = { ...cashier, user: { ...cashier.user, systemAdmin: true } };
    await expect(demoApi.listSystemCompanies(forged)).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.saveBranding(forged, { name: "Mine", theme: "dark", primaryColor: null })).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.deleteMasterData(forged, "c-peacock", "Peacock Restaurant")).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.resetInvoiceNumbers(forged, "c-peacock", "Peacock Restaurant", true)).rejects.toMatchObject({ kind: "forbidden" });
    expect((await demoApi.getBranding()).name).toBe(DEFAULT_SYSTEM_NAME);
  });

  it("saves the system name, theme, colour and logo for everyone", async () => {
    const admin = await signIn("manager");
    expect(admin.user.systemAdmin).toBe(true);
    await demoApi.saveBranding(admin, { name: " Wayez POS ", theme: "dark", primaryColor: "#2563eb", logo: PIXEL });
    expect(await demoApi.getBranding()).toEqual({ name: "Wayez POS", theme: "dark", primaryColor: "#2563eb", logoUrl: PIXEL });
    // Leaving the logo out keeps it; null goes back to the built-in one.
    await demoApi.saveBranding(admin, { name: "Wayez POS", theme: "light", primaryColor: null });
    expect((await demoApi.getBranding()).logoUrl).toBe(PIXEL);
    await demoApi.saveBranding(admin, { name: DEFAULT_SYSTEM_NAME, theme: "light", primaryColor: null, logo: null });
    expect(await demoApi.getBranding()).toEqual({ name: DEFAULT_SYSTEM_NAME, theme: "light" });
  });

  it("lets only the system admin switch Web Sale off, and then refuses selling on the website", async () => {
    const admin = await signIn("manager");
    const cashier = await signIn("cashier");
    expect(webSaleOn(await demoApi.getBranding())).toBe(true);
    await expect(demoApi.saveWebSale(cashier, false)).rejects.toMatchObject({ kind: "forbidden" });
    expect(webSaleOn(await demoApi.saveWebSale(admin, false))).toBe(false);
    // Saving the look leaves Web Sale as it is.
    await demoApi.saveBranding(admin, { name: DEFAULT_SYSTEM_NAME, theme: "light", primaryColor: null });
    expect(webSaleOn(await demoApi.getBranding())).toBe(false);
    const [company] = await demoApi.listCompanies(cashier);
    const [branch] = await demoApi.listBranches(cashier, company!.id);
    await expect(demoApi.openShift(cashier, company!, branch!, 100)).rejects.toMatchObject({ kind: "web_sale_off" });
    expect(await demoApi.saveWebSale(admin, true)).toEqual({ name: DEFAULT_SYSTEM_NAME, theme: "light" });
  });

  it("shows each role only its own screens on the dashboard", () => {
    const keys = (role: string, system = false) => dashboardMenu(role, system).map((entry) => entry.key);
    expect(keys("cashier")).toEqual(["reports"]);
    expect(keys("manager")).toEqual(["reports", "openShifts", "forceClose"]);
    expect(keys("admin")).toEqual(["reports", "openShifts", "forceClose", "offers", "settings", "users", "menu", "company", "branches", "stock"]);
    expect(keys("admin", true).at(-1)).toBe("system");
    expect(keys("cashier", true)).toEqual(["reports", "companyAdmins", "system"]);
  });

  it("resets invoice numbers only together with the saved sales, and deletes master data of one company only", async () => {
    const admin = await signIn("manager");
    const company = (await demoApi.listCompanies(admin)).find((c) => c.id === "c-peacock");
    if (!company) throw new Error("no sample company");
    const branch = (await demoApi.listBranches(admin, company.id))[0];
    if (!branch) throw new Error("no sample branch");

    let requests = 0;
await demoApi.openShift(admin, company, branch, 0);
        const sell = async () => {
      const [products, settings, promotions] = await Promise.all([
        demoApi.listProducts(admin, company, branch),
        demoApi.getSettings(admin, company, branch),
        demoApi.listPromotions(admin, company),
      ]);
      const product = products.find((p) => (p.stock ?? 1) > 0);
      if (!product) throw new Error("no sample item");
      const draft: OrderDraft = {
        customer: { mobile: "", name: "" },
        lines: [{ id: product.id, name: product.name, quantity: 1, unitPrice: product.price }],
      };
      const total = orderTotals(draft.lines, branchPricing(draft, promotions, products, settings)).total;
      const input: CheckoutInput = {
        requestId: `00000000-0000-4000-9000-${String(++requests).padStart(12, "0")}`,
        draft,
        expectedTotal: total,
        payment: { method: "cash", tendered: total },
      };
      return demoApi.checkout(admin, company, branch, input);
    };

    expect((await sell()).invoiceNumber).toBe("INV-000001");
    expect((await sell()).invoiceNumber).toBe("INV-000002");

    await expect(demoApi.resetInvoiceNumbers(admin, company.id, "wrong name", true)).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.resetInvoiceNumbers(admin, company.id, company.name, false)).rejects.toMatchObject({ kind: "sales_exist" });
    expect(await demoApi.resetInvoiceNumbers(admin, company.id, company.name, true)).toEqual({ sales: 2 });
    expect((await sell()).invoiceNumber).toBe("INV-000001");

    await expect(demoApi.deleteMasterData(admin, company.id, "Lasani Cafe")).rejects.toMatchObject({ kind: "forbidden" });
    const deleted = await demoApi.deleteMasterData(admin, company.id, company.name);
    expect(deleted["items"]).toBeGreaterThan(0);
    expect(deleted["groups"]).toBeGreaterThan(0);
    expect(await demoApi.listProducts(admin, company, branch)).toEqual([]);
    expect(await demoApi.listDiscountOptions(admin, company)).toEqual([]);
    expect(await demoApi.listTables(admin, company, branch)).toEqual([]);

    const overview = await demoApi.listSystemCompanies(admin);
    expect(overview.find((c) => c.id === "c-peacock")?.items).toBe(0);
    expect(overview.find((c) => c.id === "c-lasani")?.items).toBeGreaterThan(0);
  }, 15_000);
});

describe("the website's side menu", () => {
  it("groups the screens under Administrator, Master, Transactions and Reports, by role", async () => {
    const { sideMenu } = await import("@/pos/dashboard");
    const shape = (role: string, system: boolean, webSale: boolean) =>
      sideMenu(role, system, webSale).map((section) => [section.title, section.lines.map((line) => line.label)]);
    const reports = ["Reports", ["Sales", "Shift Sale", "Items", "Top Selling Items", "Sales Return", "Customer Sales", "Stock In / Out"]];
    expect(shape("cashier", false, true)).toEqual([["", ["Dashboard"]], ["Transactions", ["POS", "Sales", "Sales Return"]], reports]);
    expect(shape("manager", false, false)).toEqual([["", ["Dashboard"]], ["Administrator", ["Open Shifts", "Shift Close"]], ["Transactions", ["Sales", "Sales Return"]], reports]);
    expect(shape("admin", true, true)).toEqual([
      ["", ["Dashboard"]],
      ["Administrator", ["Users", "Permissions", "Settings", "Open Shifts", "Shift Close", "Company Admins", "Danger Zone"]],
      ["Master", ["Companies", "Branches", "Groups", "Items", "Customers", "Price Lists"]],
      ["Transactions", ["Offers", "Discounts", "Stock Control", "Purchase", "POS", "Sales", "Sales Return"]],
      reports,
    ]);
    expect(shape("admin", false, true)[1]).toEqual(["Administrator", ["Users", "Permissions", "Settings", "Open Shifts", "Shift Close"]]);
  });
});
