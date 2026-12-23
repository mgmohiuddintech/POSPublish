import { describe, expect, it } from "vitest";
import { qrTimestamp, taxInvoiceQr, taxQrLines, placePrintQr, prepareQrLines } from "@/pos/print-qr";
import { DEFAULT_PRINTING } from "@/pos/printing";
import { demoNativeBlocks } from "@/pos/demo-printing";
import type { PrintLine } from "@/pos/print-helper";

const company = { id: "c1", name: "Lasani Cafe", vatRegistrationName: "مقهى Lasani", vatRegistrationNumber: "300000000000003" };
const date = "2026-12-18T14:40:00Z";
describe("tax invoice QR", () => {
  it("encodes the five tax fields with UTF-8 byte lengths and saved total and tax", () => {
    const bytes = Uint8Array.from(atob(taxInvoiceQr(company, date, 115, 15)), c => c.charCodeAt(0));
    const fields: Record<number, string> = {};
    for (let i = 0; i < bytes.length;) {
      const tag = bytes[i++]!;
      const length = bytes[i++]!;
      fields[tag] = new TextDecoder().decode(bytes.slice(i, i + length));
      i += length;
    }
    expect(fields).toEqual({ 1: company.vatRegistrationName, 2: company.vatRegistrationNumber, 3: qrTimestamp(new Date(date)), 4: "115.00", 5: "15.00" });
  });
  it("writes the sale time as local yyyy-MM-ddTHH:mm:ss like the user's ZATCA sample", () => {
    expect(qrTimestamp(new Date(2021, 11, 2, 0, 9, 11))).toBe("2021-12-02T00:09:11");
  });
  it("uses only the trimmed VAT registration name, not the company name", () => {
    const decoded = atob(taxInvoiceQr({ ...company, vatRegistrationName: "  Registered Seller  " }, date, 115, 15));
    expect(decoded).toContain("Registered Seller");
    expect(decoded).not.toContain(company.name);
    expect(decoded).not.toContain("  Registered Seller  ");
  });
  it("refuses a QR with a missing or blank VAT Registration Name instead of using Company Name", async () => {
    for (const seller of [{ name: company.name, vatRegistrationNumber: company.vatRegistrationNumber }, { ...company, vatRegistrationName: "   " }]) {
      expect(() => taxInvoiceQr(seller, date, 115, 15)).toThrow("VAT Registration Name");
      const lines = taxQrLines([], { ...DEFAULT_PRINTING.pos, printQrCode: true }, seller, date, 115, 15);
      await expect(prepareQrLines(lines)).rejects.toThrow("VAT Registration Name");
    }
  });
  it("omits the QR when disabled", () => {
    const lines: PrintLine[] = [{ type: "text", text: "Receipt" }];
    expect(taxQrLines(lines, DEFAULT_PRINTING.pos, company, date, 115, 15)).toEqual(lines);
  });
  it("places QR above or below the receipt according to the template", () => {
    for (const place of ["top", "bottom"] as const) {
      const lines = taxQrLines([{ type: "text", text: "Receipt" }], { ...DEFAULT_PRINTING.pos, printQrCode: true, qrCodePlace: place }, company, date, 115, 15);
      expect(place === "top" ? lines[0] : lines.at(-1)).toEqual({ type: "qr", text: taxInvoiceQr(company, date, 115, 15) });
    }
    expect(placePrintQr(["body"], { ...DEFAULT_PRINTING.pos, printQrCode: false }, "qr")).toEqual(["body"]);
  });
  it("refuses direct printing rather than inventing a missing VAT number", async () => {
    const lines = taxQrLines([], { ...DEFAULT_PRINTING.pos, printQrCode: true }, { name: "Seller" }, date, 115, 15);
    await expect(prepareQrLines(lines)).rejects.toThrow("VAT registration number");
  });
  it("maps a tax QR to the native QR block and feeds a bottom QR into view", () => {
    expect(demoNativeBlocks([{ type: "qr", text: "encoded-tax-invoice" }])).toEqual([
      { type: "qr", data: "encoded-tax-invoice", size: 6, align: "center" },
      { type: "feed", lines: 2 },
    ]);
  });
  it("still maps an embedded image to the documented native image block", () => {
    expect(demoNativeBlocks([{ type: "image", data: "data:image/png;base64,AA==" }])).toEqual([{ type: "image", data: "data:image/png;base64,AA==", align: "center", width: 192 }]);
  });
});
