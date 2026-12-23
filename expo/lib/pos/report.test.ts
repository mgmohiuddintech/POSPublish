import { expect, test } from "bun:test";

import { reportDays, reportFigures } from "./report";

test("returns come off the sales and purchases are added up apart, with what is still due", () => {
  const figures = reportFigures(
    500,
    [
      { total: 23, refunds: [{ name: "Cash", amount: 23 }] },
      { total: 11.5, refunds: [{ name: "Cash", amount: 5 }, { name: "Mada", amount: 6.5 }] },
    ],
    [
      { total: 57.5, paid: 30 },
      { total: 100, paid: 100 },
    ],
  );
  expect(figures.returnsTotal).toBe(34.5);
  expect(figures.netSales).toBe(465.5);
  expect(figures.refunds).toEqual([{ name: "Cash", amount: 28 }, { name: "Mada", amount: 6.5 }]);
  expect(figures.purchasesTotal).toBe(157.5);
  expect(figures.purchasesPaid).toBe(130);
  expect(figures.purchasesDue).toBe(27.5);
});

test("a period with no returns or purchases leaves the sales as they are", () => {
  expect(reportFigures(120.1, [], [])).toEqual({ returnsTotal: 0, netSales: 120.1, refunds: [], purchasesTotal: 0, purchasesPaid: 0, purchasesDue: 0 });
});

test("the purchase days are the period's first and last day; the end moment itself is not a day of it", () => {
  expect(reportDays({ from: new Date(2026, 11, 24), to: new Date(2026, 11, 25) })).toEqual({ fromDay: "2026-12-24", toDay: "2026-12-24" });
  expect(reportDays({ from: new Date(2026, 11, 1), to: new Date(2027, 0, 1) })).toEqual({ fromDay: "2026-12-01", toDay: "2026-12-31" });
});
