import { expect, test } from "bun:test";

import { deliveryBlocks, kitchenBlocks, qrTimestamp, receiptBlocks, taxQr, testBlocks, type PrintBlock } from "./receipt";
import type { PrintTemplate, Sale } from "./types";

const sale: Sale = {
  id: "s1",
  branchId: "b1",
  invoiceNumber: "INV-000007",
  soldAt: new Date("2026-12-19T10:00:00Z"),
  cashierName: "Syed Wayez",
  currency: "SAR",
  customerName: "",
  customerMobile: "",
  service: "Takeaway",
  lines: [{ id: "a", name: "Classic Lassi", quantity: 2, unitPrice: 55, discount: 0, total: 110 }],
  itemCount: 2,
  subtotal: 110,
  discounts: [{ name: "Family and Friends", amount: 10 }],
  tax: 15,
  taxPercent: 15,
  total: 115,
  payments: [{ method: "cash", platform: "", amount: 115, tendered: 150, change: 35, reference: "" }],
};
const place = { companyName: "Lasani Cafe", branchName: "Rawdah Branch", vatRegistrationNumber: "310122393500003", vatRegistrationName: "Wayez" };
const template: PrintTemplate = { heading: "POS Receipt", footer: "Thank you for your visit", showLogo: true, printQrCode: false, qrCodePlace: "bottom" };
const rows = (blocks: PrintBlock[]) => blocks.flatMap((block) => (block.kind === "row" ? [`${block.left}=${block.right}`] : []));

test("the printed receipt lists Total, Discount, Tax, then Net Total: 110 - 10 + 15 = 115", () => {
  const all = rows(receiptBlocks(sale, place, template));
  const from = all.indexOf("Total=SAR 110.00");
  expect(all.slice(from, from + 4)).toEqual(["Total=SAR 110.00", "Discount=-SAR 10.00", "Tax 15%=SAR 15.00", "Net Total=SAR 115.00"]);
});

test("the slip bottom reads Total, Discount, Offers, Tax, Net Total, each of the middle three only when the sale has it", () => {
  const bottom = (changed: Partial<Sale>) => {
    const all = rows(receiptBlocks({ ...sale, ...changed }, place, template));
    return all.slice(all.indexOf("Total=SAR 110.00"), all.findIndex((row) => row.startsWith("Net Total=")) + 1);
  };
  // Two offers print as one Offers amount and two discounts as one Discount amount, Discount first.
  const mixed = [
    { name: "1 + 1", amount: 5, offer: true },
    { name: "Family and Friends", amount: 10 },
    { name: "Second half price", amount: 2.5, offer: true },
    { name: "Customer discount", amount: 4 },
  ];
  expect(bottom({ discounts: mixed })).toEqual(["Total=SAR 110.00", "Discount=-SAR 14.00", "Offers=-SAR 7.50", "Tax 15%=SAR 15.00", "Net Total=SAR 115.00"]);
  expect(bottom({ discounts: [{ name: "1 + 1", amount: 5, offer: true }] })).toEqual(["Total=SAR 110.00", "Offers=-SAR 5.00", "Tax 15%=SAR 15.00", "Net Total=SAR 115.00"]);
  expect(bottom({ discounts: [], tax: 0 })).toEqual(["Total=SAR 110.00", "Net Total=SAR 115.00"]);
});

test("the receipt follows the website's template: company, branch, VAT number, heading, then the sale and the footer", () => {
  const blocks = receiptBlocks(sale, place, template);
  expect(blocks.slice(0, 5)).toEqual([
    { kind: "text", text: "Lasani Cafe", align: "center", bold: true },
    { kind: "text", text: "Rawdah Branch", align: "center" },
    { kind: "text", text: "VAT No: 310122393500003", align: "center" },
    { kind: "text", text: "POS Receipt", align: "center", bold: true },
    { kind: "rule" },
  ]);
  expect(blocks).toContainEqual({ kind: "row", left: "Invoice", right: "INV-000007", bold: true });
  expect(blocks).toContainEqual({ kind: "text", text: "Takeaway", align: "left" });
  expect(blocks).toContainEqual({ kind: "text", text: "Customer: Walk-in Customer", align: "left" });
  // An item prints its name with the amount on one line, then the quantity and unit price below.
  const item = blocks.findIndex((block) => block.kind === "row" && block.left === "Classic Lassi");
  expect(blocks.slice(item, item + 2)).toEqual([
    { kind: "row", left: "Classic Lassi", right: "110.00", bold: true },
    { kind: "text", text: "2 x 55.00", align: "left" },
  ]);
  expect(blocks).toContainEqual({ kind: "row", left: "Cash", right: "SAR 150.00" });
  expect(blocks).toContainEqual({ kind: "row", left: "Change", right: "SAR 35.00" });
  expect(blocks.slice(-3)).toEqual([{ kind: "space" }, { kind: "text", text: "Thank you for your visit", align: "center" }, { kind: "feed" }]);
});

test("a table sale prints its table, and an empty heading or footer prints nothing in its place", () => {
  const blocks = receiptBlocks({ ...sale, service: "Table 4" }, place, { ...template, heading: " ", footer: "" });
  expect(blocks).toContainEqual({ kind: "text", text: "Table: Table 4", align: "left" });
  expect(blocks[3]).toEqual({ kind: "rule" });
  expect(blocks.some((block) => block.kind === "space")).toBe(false);
});

test("a branch with no tax prints no Tax line, and a sale made without internet says so", () => {
  const blocks = receiptBlocks({ ...sale, taxPercent: 0, tax: 0, pending: true }, place, template);
  expect(blocks.some((block) => block.kind === "row" && block.left.startsWith("Tax"))).toBe(false);
  expect(blocks).toContainEqual({ kind: "text", text: "Made without internet", align: "center" });
});

test("Print QRCode puts the tax QR code at the top or the bottom, as the template says", () => {
  const top = receiptBlocks(sale, place, { ...template, printQrCode: true, qrCodePlace: "top" });
  expect(top[0]?.kind).toBe("qr");
  const bottom = receiptBlocks(sale, place, { ...template, printQrCode: true, qrCodePlace: "bottom" });
  expect(bottom.at(-2)?.kind).toBe("qr");
  expect(bottom.at(-1)).toEqual({ kind: "feed" });
  expect(receiptBlocks(sale, place, template).some((block) => block.kind === "qr")).toBe(false);
});

test("the tax QR code carries the VAT Registration Name, VAT number, sale time, Net Total and tax, as on the website", () => {
  const soldAt = new Date(2026, 11, 19, 20, 7, 0);
  expect(qrTimestamp(soldAt)).toBe("2026-12-19T20:07:00");
  // The same text the website's taxInvoiceQr gives for these values.
  expect(taxQr(place, soldAt, 115, 15)).toEqual({ data: "AQVXYXllegIPMzEwMTIyMzkzNTAwMDAzAxMyMDI2LTEyLTE5VDIwOjA3OjAwBAYxMTUuMDAFBTE1LjAw" });
});

test("without the VAT Registration Name the QR code is refused, never made from the company name", () => {
  const missing = { ...place, vatRegistrationName: " " };
  expect(taxQr(missing, new Date(), 115, 15)).toEqual({ problem: "Add the company's VAT Registration Name in Company before printing a tax QR code." });
  expect(taxQr({ ...place, vatRegistrationNumber: "" }, new Date(), 115, 15)).toEqual({ problem: "Add the company's VAT registration number in Company before printing a tax QR code." });
  const blocks = receiptBlocks(sale, missing, { ...template, printQrCode: true });
  expect(blocks.find((block) => block.kind === "qr")).toMatchObject({ data: "", problem: expect.stringContaining("VAT Registration Name") });
});

test("the kitchen order shows its heading, where it goes and the items, and no prices", () => {
  const blocks = kitchenBlocks(sale, place, { ...template, heading: "Kitchen Order", footer: "" });
  expect(blocks[0]).toEqual({ kind: "text", text: "Kitchen Order", align: "center", bold: true, large: true });
  expect(blocks[1]).toEqual({ kind: "text", text: "Takeaway", align: "center", bold: true, large: true });
  expect(blocks).toContainEqual({ kind: "item", quantity: "2", name: "Classic Lassi", amount: "" });
  expect(JSON.stringify(blocks)).not.toContain("110.00");
  expect(JSON.stringify(blocks)).not.toContain("115.00");
});

test("the kitchen order prints the logo on top only when its Print Logo is on and the company has one", () => {
  const withLogo = { ...place, logo: "https://example.test/logo.png" };
  expect(kitchenBlocks(sale, withLogo, { ...template, heading: "Kitchen Order" })[0]).toEqual({ kind: "logo", uri: "https://example.test/logo.png" });
  expect(kitchenBlocks(sale, withLogo, { ...template, heading: "Kitchen Order", showLogo: false }).some((block) => block.kind === "logo")).toBe(false);
  expect(kitchenBlocks(sale, place, { ...template, heading: "Kitchen Order" }).some((block) => block.kind === "logo")).toBe(false);
});

test("the delivery note names the customer and mobile and the items, and no prices", () => {
  const blocks = deliveryBlocks({ ...sale, customerName: "Ahmed", customerMobile: "0501234567" }, place, { ...template, heading: "Delivery Note" });
  expect(blocks).toContainEqual({ kind: "text", text: "Delivery Note", align: "center", bold: true });
  expect(blocks).toContainEqual({ kind: "text", text: "Customer: Ahmed", align: "left", bold: true });
  expect(blocks).toContainEqual({ kind: "text", text: "Mobile: 0501234567", align: "left", bold: true });
  expect(blocks).toContainEqual({ kind: "item", quantity: "2", name: "Classic Lassi", amount: "" });
  expect(blocks).toContainEqual({ kind: "row", left: "Items", right: "2", bold: true });
  for (const price of ["110.00", "115.00", "55.00", "SAR"]) expect(JSON.stringify(blocks)).not.toContain(price);
});

test("the kitchen and delivery test prints show no prices either", () => {
  for (const printout of ["kitchen", "delivery"] as const) {
    const text = JSON.stringify(testBlocks(place, template, new Date(2026, 11, 19, 20, 7), printout));
    expect(text).toContain("Sample item");
    expect(text).not.toContain("10.00");
  }
});

test("the test print shows the template's heading and footer with sample values", () => {
  const blocks = testBlocks(place, template, new Date(2026, 11, 19, 20, 7));
  expect(blocks).toContainEqual({ kind: "text", text: "POS Receipt", align: "center", bold: true });
  expect(blocks).toContainEqual({ kind: "text", text: "Test print - not a sale", align: "center" });
  expect(blocks).toContainEqual({ kind: "text", text: "Thank you for your visit", align: "center" });
  expect(blocks.at(-1)).toEqual({ kind: "feed" });
});

test("the logo prints above the company name only when the template shows it and the company has one", () => {
  const withLogo = { ...place, logo: "https://example.test/logo.png" };
  expect(testBlocks(withLogo, template, new Date(2026, 11, 20))[0]).toEqual({ kind: "logo", uri: "https://example.test/logo.png" });
  expect(testBlocks(withLogo, { ...template, showLogo: false }, new Date(2026, 11, 20))[0]).toMatchObject({ kind: "text", text: "Lasani Cafe" });
  expect(testBlocks(place, template, new Date(2026, 11, 20))[0]).toMatchObject({ kind: "text", text: "Lasani Cafe" });
});

test("Print Arabic puts Arabic beside the English labels and each item's Arabic name under its English one", () => {
  const arabicNames: Record<string, string> = { [sale.lines[0]!.name]: "شاي" };
  const arabicPlace = { ...place, arabicName: (name: string) => arabicNames[name] ?? "" };
  const blocks = receiptBlocks(sale, arabicPlace, { ...template, printArabic: true });
  const rows = blocks.flatMap((block) => (block.kind === "row" ? [block.left] : []));
  expect(rows).toContain("Total / الإجمالي");
  expect(rows).toContain("Net Total / الصافي");
  expect(rows).toContain("Invoice / الفاتورة");
  const at = blocks.findIndex((block) => block.kind === "row" && block.left === sale.lines[0]!.name);
  expect(blocks[at + 1]).toEqual({ kind: "text", text: "شاي", align: "left", bold: true });
  // An item with no Arabic name prints its English name alone, and with Print Arabic off nothing changes.
  expect(receiptBlocks(sale, place, { ...template, printArabic: true }).some((block) => block.kind === "text" && block.text === "شاي")).toBe(false);
  expect(JSON.stringify(receiptBlocks(sale, arabicPlace, { ...template, printArabic: false }))).not.toMatch(/[\u0600-\u06ff]/);
});
