import { describe, expect, it } from "vitest";
import { demoApi, DEMO_PASSWORD } from "@/integrations/beanz/demo";
import type { ReportSale } from "@/integrations/beanz/types";
import { branchPricing } from "@/pos/cart";
import { orderTotals } from "@/pos/order";
import { reportRange, reportSummary, reportPayments, reportItems, topSellingItems, customerSales, salesByDay, salesByHour } from "@/pos/reports";

describe("report dates", () => {
  const now = new Date(2026, 11, 18, 16, 52);
  it("today starts at local midnight and ends at the next midnight", () => {
    expect(reportRange("today", undefined, undefined, now)).toEqual({ from: new Date(2026, 11, 18).toISOString(), to: new Date(2026, 11, 19).toISOString() });
  });
  it("yesterday excludes today", () => {
    expect(reportRange("yesterday", undefined, undefined, now)).toEqual({ from: new Date(2026, 11, 17).toISOString(), to: new Date(2026, 11, 18).toISOString() });
  });
  it("custom range includes both selected calendar days", () => {
    expect(reportRange("custom", "2026-12-01", "2026-12-18", now)).toEqual({ from: new Date(2026, 11, 1).toISOString(), to: new Date(2026, 11, 19).toISOString() });
  });
  it("rejects missing, invalid or reversed custom dates", () => {
    expect(reportRange("custom")).toBeNull();
    expect(reportRange("custom", "bad", "2026-12-18")).toBeNull();
    expect(reportRange("custom", "2026-12-19", "2026-12-18")).toBeNull();
  });
});
describe("report amounts", () => {
  const sale: ReportSale = { id: "s", branchId: "b", invoiceNumber: "INV-1", soldAt: "2026-12-18T10:00:00Z", cashierName: "A", currency: "SAR", subtotal: 110, discount: 10, tax: 15, total: 115, returned: 0, items: [], payments: [{ name: "visa", amount: 115 }] };
  it("uses sold totals without repricing and keeps discount and tax separate", () => {
    expect(reportSummary([sale])).toEqual({ count: 1, subtotal: 110, discount: 10, tax: 15, total: 115, returned: 0 });
  });
  it("groups payments by method and counts amounts, not cash tendered", () => {
    expect(reportPayments([sale, { ...sale, id: "s2", payments: [{ name: "visa", amount: 5 }, { name: "Jahez", amount: 10 }] }])).toEqual([{ name: "VISA Card", amount: 120 }, { name: "Jahez", amount: 10 }]);
  });
});
describe("report branch permissions", () => {
  const filter = { from: "2026-01-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" };
  it("admin sees all company branches", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session)).find((c) => c.id === "c-lasani")!;
    const branch = (await demoApi.listBranches(session, company.id))[0]!;
    expect((await demoApi.getSalesReport(session, company, branch, filter)).branches).toHaveLength(4);
  });
  it("user sees the open branch only, even with multiple assignments and a forged admin role", async () => {
    const session = await demoApi.login("lena", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0]!;
    const branch = (await demoApi.listBranches(session, company.id))[0]!;
    expect((await demoApi.getSalesReport(session, { ...company, role: "admin" }, branch, filter)).branches.map((b) => b.id)).toEqual([branch.id]);
    await expect(demoApi.getSalesReport(session, company, branch, { ...filter, branchId: "b-ls-2" })).rejects.toMatchObject({ kind: "forbidden" });
  });
  it("a cashier sees the customer's name and mobile on an invoice of their own branch", async () => {
    const session = await demoApi.login("lena", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0]!;
    expect(company.role).not.toBe("admin");
    const branch = (await demoApi.listBranches(session, company.id))[0]!;
    const product = (await demoApi.listProducts(session, company, branch))[0]!;
    const settings = await demoApi.getSettings(session, company, branch);
    const customer = { name: "Omar", mobile: "0551234567" };
    const lines = [{ id: product.id, name: product.name, unitPrice: product.price, quantity: 1 }];
    const total = orderTotals(lines, branchPricing({ customer, lines }, [], [product], settings)).total;
    await demoApi.openShift(session, company, branch, 0);
    const saved = await demoApi.checkout(session, company, branch, { requestId: "report-customer-seen", draft: { customer, lines }, payment: { method: "cash", tendered: 1000 }, expectedTotal: total });
    const seen = (await demoApi.getSalesReport(session, company, branch, filter)).sales.find((s) => s.id === saved.id);
    expect(seen?.customerName).toBe("Omar");
    expect(seen?.customerMobile).toBe("0551234567");
  });
  it("a saved checkout appears only in its branch and date range", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0]!;
    const branches = await demoApi.listBranches(session, company.id);
    const branch = branches[0]!;
    const product = (await demoApi.listProducts(session, company, branch))[0]!;
    const settings = await demoApi.getSettings(session, company, branch);
    const lines = [{ id: product.id, name: product.name, unitPrice: product.price, quantity: 1 }];
    const total = orderTotals(lines, branchPricing({ customer: { name: "", mobile: "" }, lines }, [], [product], settings)).total;
    await demoApi.openShift(session, company, branch, 0);
    const saved = await demoApi.checkout(session, company, branch, { requestId: "report-sale-check", draft: { customer: { name: "", mobile: "" }, lines }, payment: { method: "cash", tendered: 1000 }, expectedTotal: total });
    const all = await demoApi.getSalesReport(session, company, branch, filter);
    expect(all.sales.find((s) => s.id === saved.id)?.total).toBe(saved.total);
    expect(all.sales.find((s) => s.id === saved.id)?.items[0]?.quantity).toBe(1);
    expect((await demoApi.getSalesReport(session, company, branch, { ...filter, branchId: branches[1]!.id })).sales.some((s) => s.id === saved.id)).toBe(false);
    expect((await demoApi.getSalesReport(session, company, branch, { from: "2020-01-01T00:00:00.000Z", to: "2020-01-02T00:00:00.000Z" })).sales.some((s) => s.id === saved.id)).toBe(false);
  });
});

describe("item and stock reports", () => {
  it("keeps item quantities and money separate by branch and currency", () => {
    const base: ReportSale = { id: "s", branchId: "b1", invoiceNumber: "I", soldAt: "2026-12-18T10:00:00Z", cashierName: "A", currency: "SAR", subtotal: 10, discount: 0, tax: 0, total: 10, returned: 0, payments: [], items: [{ productId: "p", name: "Tea", quantity: 2, total: 10 }] };
    expect(reportItems([base, base, { ...base, branchId: "b2" }, { ...base, currency: "USD" }])).toEqual([
      { name: "Tea", branchId: "b1", currency: "SAR", quantity: 4, total: 20 },
      { name: "Tea", branchId: "b2", currency: "SAR", quantity: 2, total: 10 },
      { name: "Tea", branchId: "b1", currency: "USD", quantity: 2, total: 10 },
    ]);
  });
  it("stock reports filter branch and date for both Stock In and Stock Out", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session)).find((c) => c.id === "c-peacock")!;
    const branch = (await demoApi.listBranches(session, company.id))[0]!;
    const stockIn = await demoApi.stockIn(session, company, branch, { productId: "r-iranichai", quantity: 1 });
    const stockOut = await demoApi.stockOut(session, company, branch, { productId: "r-iranichai", quantity: 1, reason: "Wastage", note: "Report test" });
    const report = await demoApi.getSalesReport(session, company, branch, { from: "2026-01-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" });
    expect(report.stock.find((s) => s.id === stockIn.id)?.branchId).toBe(branch.id);
    expect(report.stock.find((s) => s.id === stockOut.id)?.stockChange).toBe(-1);
    expect((await demoApi.getSalesReport(session, company, branch, { from: "2020-01-01T00:00:00.000Z", to: "2020-01-02T00:00:00.000Z" })).stock).toEqual([]);
  });
});

describe("top selling items", () => {
  it("adds an item up across branches and puts the most sold first", () => {
    const rows = [
      { name: "Latte", currency: "SAR", quantity: 3, total: 45 },
      { name: "Tea", currency: "SAR", quantity: 9, total: 27 },
      { name: "Latte", currency: "SAR", quantity: 8, total: 120 },
      { name: "Cake", currency: "SAR", quantity: 1, total: 20 },
    ];
    expect(topSellingItems(rows)).toEqual([
      { name: "Latte", currency: "SAR", quantity: 11, total: 165 },
      { name: "Tea", currency: "SAR", quantity: 9, total: 27 },
      { name: "Cake", currency: "SAR", quantity: 1, total: 20 },
    ]);
    expect(topSellingItems(rows, 2).map((row) => row.name)).toEqual(["Latte", "Tea"]);
  });
});

describe("customer sales", () => {
  it("adds up each customer's invoices by mobile and lists unnamed sales last", () => {
    const sale = (total: number, customerName?: string, customerMobile?: string) =>
      ({ currency: "SAR", total, ...(customerName ? { customerName } : {}), ...(customerMobile ? { customerMobile } : {}) }) as never;
    expect(customerSales([sale(50), sale(20, "Ali", "0500"), sale(30.5, "Ali H", "0500"), sale(200, "Mona", "0511"), sale(10)])).toEqual([
      { name: "Mona", mobile: "0511", currency: "SAR", invoices: 1, total: 200 },
      { name: "Ali", mobile: "0500", currency: "SAR", invoices: 2, total: 50.5 },
      { name: "No customer", mobile: "", currency: "SAR", invoices: 2, total: 60 },
    ]);
  });
});

describe("dashboard charts", () => {
  const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, "0")}:15:00`).toISOString();
  const sales = [
    { soldAt: at("2026-12-20", 9), total: 10.5 },
    { soldAt: at("2026-12-20", 9), total: 4.5 },
    { soldAt: at("2026-12-20", 11), total: 20 },
    { soldAt: at("2026-12-18", 14), total: 7 },
  ];
  it("totals each day and keeps days without sales at zero", () => {
    expect(salesByDay(sales, ["2026-12-19", "2026-12-20"])).toEqual([
      { day: "2026-12-19", invoices: 0, total: 0 },
      { day: "2026-12-20", invoices: 3, total: 35 },
    ]);
  });
  it("totals one day's sales per hour, filling the quiet hours between", () => {
    expect(salesByHour(sales, "2026-12-20")).toEqual([
      { hour: 9, label: "09:00", total: 15 },
      { hour: 10, label: "10:00", total: 0 },
      { hour: 11, label: "11:00", total: 20 },
    ]);
    expect(salesByHour(sales, "2026-12-21")).toEqual([]);
  });
});
