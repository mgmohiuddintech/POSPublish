import { describe, expect, it } from "vitest";

import type { OrderDraft } from "@/integrations/beanz/types";
import { buildSale, priceSale, settlePayment } from "@/pos/checkout";
import { newDeviceCode, offlineInvoiceNumber, offlineSaleProblem, saleFromOffline, toOfflineSale } from "@/pos/offline";

const REQUEST = "11111111-1111-4111-8111-111111111111";
const LATTE = "22222222-2222-4222-8222-222222222222";
const draft: OrderDraft = {
  customer: { mobile: "", name: "", takeaway: true },
  lines: [{ id: LATTE, name: "Latte", quantity: 2, unitPrice: 55, taxIncluded: true }],
  discount: { id: "33333333-3333-4333-8333-333333333333", name: "Family and Friends", type: "amount", value: 10 },
};

function offlineSale(method: "cash" | "prepaid_balance" = "cash", tendered = 150) {
  const priced = priceSale(draft, { discount: draft.discount, taxPercent: 15, taxIncluded: true });
  const sale = buildSale(
    { id: REQUEST, invoiceNumber: offlineInvoiceNumber("AB12", 7), soldAt: "2026-12-19T10:00:00.000Z", cashierName: "Cashier" },
    draft.customer,
    priced,
    settlePayment(priced.totals.total, { method, tendered }),
    "SAR",
  );
  return toOfflineSale(REQUEST, sale, priced.discounts);
}
const NOW = new Date("2026-12-19T12:00:00.000Z");

describe("sales made without internet", () => {
  it("numbers a sale with the device's code and its own count", () => {
    expect(offlineInvoiceNumber("AB12", 7)).toBe("OFF-AB12-000007");
    expect(offlineInvoiceNumber(newDeviceCode(), 1)).toMatch(/^OFF-[A-Z0-9]{4}-000001$/);
  });

  it("is accepted as sold: 110.00 less 10.00 discount, paid with 150.00 cash, 50.00 change", () => {
    const sale = offlineSale();
    expect(sale.total).toBe(100);
    expect(sale.payment).toMatchObject({ method: "cash", amount: 100, tendered: 150, change: 50 });
    expect(offlineSaleProblem(sale, NOW)).toBeNull();
    expect(saleFromOffline(sale, "Cashier")).toMatchObject({ invoiceNumber: "OFF-AB12-000007", total: 100, discounts: [{ name: "Family and Friends", amount: 10 }] });
  });

  it("is refused when its figures do not add up", () => {
    expect(offlineSaleProblem({ ...offlineSale(), total: 90 }, NOW)).not.toBeNull();
    expect(offlineSaleProblem({ ...offlineSale(), subtotal: 100 }, NOW)).not.toBeNull();
    const sale = offlineSale();
    expect(offlineSaleProblem({ ...sale, payment: sale.payment && { ...sale.payment, tendered: 80, change: 0 } }, NOW)).not.toBeNull();
  });

  it("is refused with a branch invoice number, a future time or Customer balance", () => {
    expect(offlineSaleProblem({ ...offlineSale(), invoiceNumber: "INV-000007" }, NOW)).not.toBeNull();
    expect(offlineSaleProblem({ ...offlineSale(), soldAt: "2026-12-20T10:00:00.000Z" }, NOW)).not.toBeNull();
    expect(offlineSaleProblem(offlineSale("prepaid_balance", 100), NOW)).not.toBeNull();
  });
});

describe("slip totals", () => {
  it("adds all discounts into one Discount amount and all offers into one Offers amount", async () => {
    const { slipReductions } = await import("@/pos/receipt");
    expect(slipReductions([{ amount: 5, offer: true }, { amount: 10 }, { amount: 2.5, offer: true }, { amount: 4 }])).toEqual({ discount: 14, offers: 7.5 });
    expect(slipReductions([])).toEqual({ discount: 0, offers: 0 });
  });
});
