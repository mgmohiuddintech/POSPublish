import type { Company, PrintProfile, ReportSale } from "@/integrations/beanz/types";
import type { PrintLine } from "@/pos/print-helper";
import { taxQrLines } from "@/pos/print-qr";
import { receiptDate } from "@/pos/receipt";
import { paymentLabel } from "@/pos/reports";
import type { SaleReturn } from "@/pos/returns";
import { formatMoney } from "@/pos/settings";

/** The most rows the Sales and Sales Return lists draw; the dates and the search narrow a longer list. */
export const INVOICE_LIST_LIMIT = 200;

/** Invoices whose number, customer, mobile or cashier holds every typed word. */
export function matchesInvoice(row: { invoiceNumber: string; cashierName: string; customerName?: string; customerMobile?: string; returnNumber?: string }, typed: string): boolean {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [row.invoiceNumber, row.returnNumber, row.customerName, row.customerMobile, row.cashierName].filter(Boolean).join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
}

/** How the order was served, in words. */
export function orderTypeLabel(orderType: string | undefined): string {
  return orderType === "takeaway" ? "Takeaway" : orderType === "dine_in" ? "Dine in" : (orderType ?? "");
}

/** A printed copy of a saved invoice, from the figures saved with the sale; marked as a copy. */
export function invoiceCopyLines(profile: PrintProfile, company: Company, branchName: string, sale: ReportSale): PrintLine[] {
  const money = (amount: number) => formatMoney(amount, sale.currency);
  const lines: PrintLine[] = [
    { type: "text", text: company.name, align: "center", bold: true },
    { type: "text", text: branchName, align: "center" },
  ];
  if (company.vatRegistrationNumber?.trim()) lines.push({ type: "text", text: `VAT No: ${company.vatRegistrationNumber.trim()}`, align: "center" });
  lines.push(
    { type: "text", text: profile.heading, align: "center", bold: true },
    { type: "text", text: "COPY", align: "center", bold: true },
    { type: "rule" },
    { type: "columns", cells: ["Invoice", sale.invoiceNumber], bold: true },
    { type: "columns", cells: ["Date", receiptDate(sale.soldAt)] },
    { type: "columns", cells: ["Cashier", sale.cashierName] },
  );
  if (sale.orderType) lines.push({ type: "text", text: sale.tableName ? `${orderTypeLabel(sale.orderType)} · Table: ${sale.tableName}` : orderTypeLabel(sale.orderType) });
  lines.push({ type: "text", text: `Customer: ${sale.customerName || "Walk-in Customer"}` });
  if (sale.customerMobile) lines.push({ type: "text", text: `Mobile: ${sale.customerMobile}` });
  lines.push({ type: "rule" });
  for (const item of sale.items) {
    lines.push({ type: "columns", cells: [item.name, (item.total + (item.discount ?? 0)).toFixed(2)], bold: true });
    lines.push({ type: "text", text: item.unitPrice === undefined ? `${item.quantity} x` : `${item.quantity} x ${item.unitPrice.toFixed(2)}` });
  }
  lines.push({ type: "rule" }, { type: "columns", cells: ["Total", money(sale.subtotal)] });
  if (sale.discount > 0) lines.push({ type: "columns", cells: ["Discount", `-${money(sale.discount)}`] });
  if (sale.tax > 0) lines.push({ type: "columns", cells: [sale.taxPercent === undefined ? "Tax" : `Tax ${sale.taxPercent}%`, money(sale.tax)] });
  lines.push({ type: "columns", cells: ["Net Total", money(sale.total)], bold: true });
  for (const payment of sale.payments) {
    lines.push({ type: "columns", cells: [paymentLabel(payment.name), money(payment.tendered ?? payment.amount)] });
    if (payment.change) lines.push({ type: "columns", cells: ["Change", money(payment.change)] });
    if (payment.reference) lines.push({ type: "columns", cells: ["Reference", payment.reference] });
  }
  if (sale.returned > 0) lines.push({ type: "columns", cells: ["Returned", `-${money(sale.returned)}`] });
  if (profile.footer.trim()) lines.push({ type: "space" }, { type: "text", text: profile.footer, align: "center" });
  return taxQrLines(lines, profile, company, sale.soldAt, sale.total, sale.tax);
}

/** A printed copy of a saved sales return. */
export function returnCopyLines(company: Company, branchName: string, ret: SaleReturn): PrintLine[] {
  const money = (amount: number) => `${ret.currency} ${amount.toFixed(2)}`;
  const lines: PrintLine[] = [
    { type: "text", text: company.name, align: "center", bold: true },
    { type: "text", text: branchName, align: "center" },
    { type: "text", text: "Sales Return", align: "center", bold: true },
    { type: "text", text: "COPY", align: "center", bold: true },
    { type: "rule" },
    { type: "columns", cells: ["Return", ret.returnNumber], bold: true },
    { type: "columns", cells: ["Date", receiptDate(ret.returnedAt)] },
    { type: "columns", cells: ["Invoice", ret.invoiceNumber] },
    { type: "columns", cells: ["Cashier", ret.cashierName] },
    { type: "text", text: `Reason: ${ret.reason}` },
  ];
  if (ret.note.trim()) lines.push({ type: "text", text: `Note: ${ret.note.trim()}` });
  lines.push({ type: "rule" });
  for (const item of ret.lines) lines.push({ type: "columns", cells: [`${item.quantity} x ${item.name}`, item.total.toFixed(2)] });
  lines.push({ type: "rule" }, { type: "columns", cells: ["Money given back", money(ret.total)], bold: true });
  for (const refund of ret.refunds) lines.push({ type: "columns", cells: [`By ${refund.name}`, money(refund.amount)] });
  return lines;
}

/** The country calling code a local mobile number belongs to, by the currency the invoice was sold in. */
const DIAL: Record<string, string> = { SAR: "966", INR: "91", USD: "1" };

/**
 * The number WhatsApp needs: digits only, with the country code. A number typed with + or 00 already
 * has it; a local one (05…, 5…) gets the code of the invoice's currency. Null when it cannot be told.
 */
export function whatsappNumber(mobile: string | undefined, currency: string): string | null {
  const typed = (mobile ?? "").trim();
  let digits = typed.replace(/\D/g, "");
  if (!digits) return null;
  const dial = DIAL[currency];
  if (typed.startsWith("+")) { /* already international */ }
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) {
    if (!dial) return null;
    digits = dial + digits.slice(1);
  } else if (digits.length <= 10) {
    if (!dial) return null;
    digits = dial + digits;
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/** The invoice as a WhatsApp message. */
export function invoiceMessage(company: Company, branchName: string, sale: ReportSale): string {
  const money = (amount: number) => formatMoney(amount, sale.currency);
  const rows = [
    `*${company.name}* · ${branchName}`,
    `Invoice ${sale.invoiceNumber}`,
    receiptDate(sale.soldAt),
    "",
    ...sale.items.map((item) => `${item.quantity} x ${item.name} — ${item.total.toFixed(2)}`),
    "",
    `Total: ${money(sale.subtotal)}`,
  ];
  if (sale.discount > 0) rows.push(`Discount: -${money(sale.discount)}`);
  if (sale.tax > 0) rows.push(`Tax: ${money(sale.tax)}`);
  rows.push(`*Net Total: ${money(sale.total)}*`);
  if (sale.payments.length > 0) rows.push(`Paid by ${sale.payments.map((payment) => paymentLabel(payment.name)).join(", ")}`);
  if (company.vatRegistrationNumber?.trim()) rows.push(`VAT No: ${company.vatRegistrationNumber.trim()}`);
  rows.push("", "Thank you.");
  return rows.join("\n");
}

/** The link that opens WhatsApp on the customer's chat with the invoice typed in; null without a usable number. */
export function whatsappLink(company: Company, branchName: string, sale: ReportSale): string | null {
  const number = whatsappNumber(sale.customerMobile, sale.currency);
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(invoiceMessage(company, branchName, sale))}` : null;
}
