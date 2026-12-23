import { describe, expect, it } from "vitest";
import type { Company, SalesReport } from "@/integrations/beanz/types";
import { csvCell, invoiceExportCsv, invoiceExportRows, invoiceExportWorkbook } from "@/pos/invoice-export";
const company: Company = { id: "c", name: "Cafe", role: "admin" };
const report: SalesReport = { branches: [{ id: "b", companyId: "c", name: "Malaz" }], stock: [], sales: [{
  id: "s", branchId: "b", invoiceNumber: "INV-000001", soldAt: "2026-12-18T10:00:00Z", cashierName: "Admin", currency: "SAR",
  customerName: "Alex", customerMobile: "0500123456", subtotal: 110, discount: 10, tax: 15, taxPercent: 15, total: 115, returned: 0,
  items: [{ productId: "p", name: 'Tea, "special"', quantity: 2, unitPrice: 55, discount: 0, total: 110 }],
  payments: [{ name: "cash", amount: 115, tendered: 150, change: 35, reference: "TX1" }],
}] };
describe("admin invoice exports", () => {
  it("refuses exports for non-admins", () => {
    expect(() => invoiceExportCsv({ ...company, role: "cashier" }, report, "invoices")).toThrow(/admin/);
  });
  it("exports customer, branch, stored tax and discount totals once per invoice", () => {
    const rows = invoiceExportRows(company, report, "invoices");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual(["Cafe", "Malaz", "s", "INV-000001", "2026-12-18T10:00:00Z", "Admin", "SAR", "Alex", "0500123456", "", "", 110, 10, 15, 15, 115, 0, "Cash", 115, ""]);
  });
  it("exports every supplied invoice, not a 25-row UI page", () => {
    const sales = Array.from({ length: 30 }, (_, i) => ({ ...report.sales[0]!, id: `s${i}` }));
    expect(invoiceExportRows(company, { ...report, sales }, "invoices")).toHaveLength(31);
  });
  it("exports each item linked to invoice without repeating invoice totals", () => {
    const rows = invoiceExportRows(company, report, "items");
    expect(rows[0]).not.toContain("Net Total");
    expect(rows[1]?.slice(7)).toEqual(["p", 'Tea, "special"', "", "", 2, 55, 0, "", 110, ""]);
    expect(invoiceExportCsv(company, report, "items")).toContain('"Tea, ""special"""');
  });
  it("exports payment amount, tendered, change and reference", () => {
    expect(invoiceExportRows(company, report, "payments")[1]?.slice(7)).toEqual(["Cash", 115, 150, 35, "TX1"]);
  });
  it("quotes multiline text and neutralizes spreadsheet formulas while keeping numeric values", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell(' \t+SUM(1)')).toBe('"\' \t+SUM(1)"');
    expect(csvCell('@command')).toBe('"\'@command"');
    expect(csvCell(-1)).toBe('-1');
    expect(csvCell('Tea\nMilk')).toBe('"Tea\nMilk"');
    expect(invoiceExportCsv(company, report, "invoices")).toMatch(/^\uFEFF/);
  });
});

describe("Excel workbook", () => {
  it("refuses workbook generation for cashiers", async () => {
    await expect(invoiceExportWorkbook({ ...company, role: "cashier" }, report)).rejects.toThrow(/admin/);
  });
  it("generates an actual XLSX archive from the report", async () => {
    const blob = await invoiceExportWorkbook(company, report);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const bytes = new Uint8Array(buffer);
    expect(Array.from(bytes.slice(0, 2))).toEqual([80, 75]);
    expect(blob.size).toBeGreaterThan(1000);
  });
});
