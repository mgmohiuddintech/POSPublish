// What the Report adds up beside the sales: the returns and the purchases of the same period.
export interface ReportReturn {
  id: string;
  branchId: string;
  returnNumber: string;
  returnedAt: Date;
  invoiceNumber: string;
  cashierName: string;
  reason: string;
  total: number;
  refunds: { name: string; amount: number }[];
}
export interface ReportPurchase {
  id: string;
  branchId: string;
  purchaseNumber: string;
  /** The purchase's own date, YYYY-MM-DD. */
  purchaseDate: string;
  supplierName: string;
  total: number;
  paid: number;
}

const cents = (value: number) => Math.round(value * 100);

/** The period's first and last calendar day on this device; `to` is the moment the period ends, not part of it. */
export function reportDays(range: { from: Date; to: Date }): { fromDay: string; toDay: string } {
  const key = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const last = new Date(Math.max(range.from.getTime(), range.to.getTime() - 1));
  return { fromDay: key(range.from), toDay: key(last) };
}

/**
 * Returns come off the sales; purchases are money spent and stay apart from the sales figure.
 * `refunds` is the money given back, by how it was paid.
 */
export function reportFigures(salesTotal: number, returns: Pick<ReportReturn, "total" | "refunds">[], purchases: Pick<ReportPurchase, "total" | "paid">[]) {
  const returned = returns.reduce((sum, item) => sum + cents(item.total), 0);
  const byName = new Map<string, number>();
  for (const item of returns) for (const refund of item.refunds) byName.set(refund.name, (byName.get(refund.name) ?? 0) + cents(refund.amount));
  const bought = purchases.reduce((sum, item) => sum + cents(item.total), 0);
  const due = purchases.reduce((sum, item) => sum + Math.max(0, cents(item.total) - cents(item.paid)), 0);
  return {
    returnsTotal: returned / 100,
    netSales: (cents(salesTotal) - returned) / 100,
    refunds: [...byName].map(([name, amount]) => ({ name, amount: amount / 100 })),
    purchasesTotal: bought / 100,
    purchasesPaid: (bought - due) / 100,
    purchasesDue: due / 100,
  };
}
