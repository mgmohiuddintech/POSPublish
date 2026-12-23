import { describe, expect, it } from "vitest";

import type { Company, ReportSale } from "@/integrations/beanz/types";
import { invoiceCopyLines, invoiceMessage, matchesInvoice, whatsappLink, whatsappNumber } from "@/pos/invoice-copy";
import { DEFAULT_PRINTING } from "@/pos/printing";

const company = { id: "c1", name: "Lasani Cafe" } as Company;
const sale: ReportSale = {
  id: "s1", branchId: "b1", invoiceNumber: "INV-000012", soldAt: "2026-12-23T08:00:00.000Z", cashierName: "Lena", currency: "SAR",
  subtotal: 20, discount: 2, tax: 2.7, total: 20.7, returned: 0, customerName: "Omar", customerMobile: "0551234567",
  payments: [{ name: "cash", amount: 20.7, tendered: 50, change: 29.3 }],
  items: [{ productId: "p1", name: "Latte", quantity: 2, total: 20, unitPrice: 10 }],
};

describe("invoice copy", () => {
  it("turns a customer's mobile into the number WhatsApp needs", () => {
    expect(whatsappNumber("0551234567", "SAR")).toBe("966551234567");
    expect(whatsappNumber("551234567", "SAR")).toBe("966551234567");
    expect(whatsappNumber("+966 55 123 4567", "SAR")).toBe("966551234567");
    expect(whatsappNumber("00966551234567", "SAR")).toBe("966551234567");
    expect(whatsappNumber("", "SAR")).toBeNull();
    expect(whatsappNumber(undefined, "SAR")).toBeNull();
    expect(whatsappNumber("123", "SAR")).toBeNull();
  });

  it("offers WhatsApp only when the customer has a mobile number", () => {
    expect(whatsappLink(company, "Rawdah", sale)).toContain("https://wa.me/966551234567?text=");
    const { customerMobile: _mobile, ...walkIn } = sale;
    expect(whatsappLink(company, "Rawdah", walkIn)).toBeNull();
  });

  it("writes the invoice number, items and Net Total into the message", () => {
    const text = invoiceMessage(company, "Rawdah", sale);
    expect(text).toContain("Invoice INV-000012");
    expect(text).toContain("2 x Latte — 20.00");
    expect(text).toContain("Net Total: SAR 20.70");
  });

  it("marks the printed slip as a copy with the saved figures", () => {
    const texts = invoiceCopyLines(DEFAULT_PRINTING.pos, company, "Rawdah", sale).map((line) => ("text" in line ? line.text : "cells" in line ? line.cells.join("|") : ""));
    expect(texts).toContain("COPY");
    expect(texts).toContain("Invoice|INV-000012");
    expect(texts).toContain("Net Total|SAR 20.70");
    expect(texts).toContain("Cash|SAR 50.00");
    expect(texts).toContain("Change|SAR 29.30");
  });

  it("finds invoices by number, customer or mobile", () => {
    expect(matchesInvoice(sale, "000012")).toBe(true);
    expect(matchesInvoice(sale, "omar 055")).toBe(true);
    expect(matchesInvoice(sale, "ali")).toBe(false);
    expect(matchesInvoice(sale, "")).toBe(true);
  });
});
