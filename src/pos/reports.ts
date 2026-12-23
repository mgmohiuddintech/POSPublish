import { addDays, format, isValid, parseISO, startOfDay } from "date-fns";
import type { ReportSale } from "@/integrations/beanz/types";

/** Calendar days use the device's local time; the end day is inclusive. */
export function reportRange(period: string, from?: string, to?: string, now = new Date()) {
  const today = startOfDay(now);
  const start = period === "custom" ? parseISO(from ?? "") : period === "yesterday" ? addDays(today, -1) : today;
  const end = period === "custom" ? parseISO(to ?? "") : start;
  if (!isValid(start) || !isValid(end) || start > end) return null;
  return { from: startOfDay(start).toISOString(), to: addDays(startOfDay(end), 1).toISOString() };
}
export function dateKey(date: Date) { return format(date, "yyyy-MM-dd"); }
export function reportSummary(sales: ReportSale[]) {
  const sum = (key: "subtotal" | "discount" | "tax" | "total" | "returned") =>
    sales.reduce((total, sale) => total + Math.round(sale[key] * 100), 0) / 100;
  return { count: sales.length, subtotal: sum("subtotal"), discount: sum("discount"), tax: sum("tax"), total: sum("total"), returned: sum("returned") };
}
export function paymentLabel(name: string) {
  return ({ cash: "Cash", visa: "VISA Card", mastercard: "MasterCard", card: "Card", bank_transfer: "Mada", prepaid_balance: "Customer balance" } as Record<string, string>)[name] ?? name;
}
export function reportPayments(sales: ReportSale[]) {
  const totals = new Map<string, number>();
  for (const sale of sales) for (const payment of sale.payments) {
    const name = paymentLabel(payment.name);
    totals.set(name, (totals.get(name) ?? 0) + Math.round(payment.amount * 100));
  }
  return [...totals].map(([name, cents]) => ({ name, amount: cents / 100 }));
}
export function reportItems(sales: ReportSale[]) {
  const grouped = new Map<string, { name: string; branchId: string; currency: ReportSale["currency"]; quantity: number; cents: number }>();
  for (const sale of sales) for (const item of sale.items) {
    const key = JSON.stringify([sale.branchId, sale.currency, item.productId]);
    const row = grouped.get(key) ?? { name: item.name, branchId: sale.branchId, currency: sale.currency, quantity: 0, cents: 0 };
    row.quantity += item.quantity;
    row.cents += Math.round(item.total * 100);
    grouped.set(key, row);
  }
  return [...grouped.values()].map(({ cents, ...row }) => ({ ...row, total: cents / 100 })).sort((a, b) => b.total - a.total);
}

/**
 * Top selling items: the item rows of a report merged by item name and currency across branches,
 * most pieces sold first (the higher total wins a tie), cut to `limit` rows.
 */
export function topSellingItems<T extends { name: string; currency: string; quantity: number; total: number }>(items: T[], limit = 20) {
  const merged = new Map<string, { name: string; currency: T["currency"]; quantity: number; cents: number }>();
  for (const item of items) {
    const key = JSON.stringify([item.currency, item.name]);
    const row = merged.get(key) ?? { name: item.name, currency: item.currency, quantity: 0, cents: 0 };
    row.quantity += item.quantity;
    row.cents += Math.round(item.total * 100);
    merged.set(key, row);
  }
  return [...merged.values()]
    .map(({ cents, ...row }) => ({ ...row, total: cents / 100 }))
    .sort((a, b) => b.quantity - a.quantity || b.total - a.total)
    .slice(0, limit);
}

/**
 * Customer Sales: the invoices of a report added up per customer (by mobile, else by name) and
 * currency, biggest total first. Invoices with no customer come last, as one "No customer" row.
 */
export function customerSales(sales: ReportSale[]) {
  const grouped = new Map<string, { name: string; mobile: string; currency: ReportSale["currency"]; invoices: number; cents: number; known: boolean }>();
  for (const sale of sales) {
    const name = sale.customerName?.trim() ?? "";
    const mobile = sale.customerMobile?.trim() ?? "";
    const known = name !== "" || mobile !== "";
    const key = JSON.stringify([sale.currency, known ? mobile || name.toLowerCase() : ""]);
    const row = grouped.get(key) ?? { name: known ? name : "No customer", mobile, currency: sale.currency, invoices: 0, cents: 0, known };
    if (!row.name && name) row.name = name;
    row.invoices += 1;
    row.cents += Math.round(sale.total * 100);
    grouped.set(key, row);
  }
  return [...grouped.values()]
    .sort((a, b) => Number(b.known) - Number(a.known) || b.cents - a.cents)
    .map(({ cents, known: _known, ...row }) => ({ ...row, total: cents / 100 }));
}

/** Dashboard: net sales and invoice count for each of the given local days (`yyyy-MM-dd`), in that order; a day with no sale is zero. */
export function salesByDay(sales: Pick<ReportSale, "soldAt" | "total">[], days: string[]) {
  const rows = new Map(days.map((day) => [day, { day, invoices: 0, cents: 0 }]));
  for (const sale of sales) {
    const row = rows.get(dateKey(parseISO(sale.soldAt)));
    if (!row) continue;
    row.invoices += 1;
    row.cents += Math.round(sale.total * 100);
  }
  return [...rows.values()].map(({ cents, ...row }) => ({ ...row, total: cents / 100 }));
}

/** Dashboard: net sales of one local day for each hour from the first sale's hour to the last. */
export function salesByHour(sales: Pick<ReportSale, "soldAt" | "total">[], day: string) {
  const cents = new Map<number, number>();
  for (const sale of sales) {
    const at = parseISO(sale.soldAt);
    if (dateKey(at) !== day) continue;
    cents.set(at.getHours(), (cents.get(at.getHours()) ?? 0) + Math.round(sale.total * 100));
  }
  if (cents.size === 0) return [];
  const hours = [...cents.keys()];
  const rows = [];
  for (let hour = Math.min(...hours); hour <= Math.max(...hours); hour += 1) rows.push({ hour, label: `${String(hour).padStart(2, "0")}:00`, total: (cents.get(hour) ?? 0) / 100 });
  return rows;
}
