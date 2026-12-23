import { expect, test } from "bun:test";

import { orderTotals } from "./money";
import { newDeviceCode, offlineInvoiceNumber, offlineSale } from "./offline";

test("an offline sale is numbered with the phone's code and its own count", () => {
  expect(offlineInvoiceNumber("AB12", 7)).toBe("OFF-AB12-000007");
  expect(offlineInvoiceNumber(newDeviceCode(), 1)).toMatch(/^OFF-[A-Z0-9]{4}-000001$/);
});

test("an offline sale keeps the totals the cashier saw: 110 less 10 discount, 150 cash, 50 change", () => {
  const lines = [{ id: "a", name: "Latte", quantity: 2, unitPrice: 55, taxIncluded: true }];
  const totals = orderTotals(lines, { discount: { id: "d", name: "Family and Friends", type: "amount", value: 10 }, taxPercent: 15, taxIncluded: true });
  const { sale, payload } = offlineSale({
    requestId: "r",
    invoiceNumber: "OFF-AB12-000007",
    soldAt: new Date("2026-12-19T10:00:00.000Z"),
    branchId: "b",
    cashierName: "Cashier",
    currency: "SAR",
    customer: { mobile: "", name: "", takeaway: true },
    lines,
    totals,
    discountName: "Family and Friends",
    payment: { method: "cash", tendered: 150, change: 50, reference: "" },
  });
  expect(sale).toMatchObject({ invoiceNumber: "OFF-AB12-000007", total: 100, service: "Takeaway", pending: true });
  expect(payload).toMatchObject({ subtotal: 110, discountTotal: 10, total: 100, soldAt: "2026-12-19T10:00:00.000Z" });
  expect(payload.discounts).toEqual([{ source: "order_discount", name: "Family and Friends", amount: 10 }]);
  expect(payload.payment).toEqual({ method: "cash", amount: 100, tendered: 150, change: 50 });
  expect(payload.lines).toEqual([{ id: "a", name: "Latte", quantity: 2, unitPrice: 55, discount: 0, total: 110 }]);
});
