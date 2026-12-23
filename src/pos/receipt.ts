import { taxQrLines } from "@/pos/print-qr";
import type { Branch, Company, PrintProfile, Sale } from "@/integrations/beanz/types";
import { customerLabel } from "@/pos/cart";
import { paymentLabel } from "@/pos/checkout";
import type { PrintLine } from "@/pos/print-helper";
import { formatMoney } from "@/pos/settings";

export function receiptDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** What a slip takes off under Total: everything from discounts, and everything from item offers. */
export function slipReductions(discounts: readonly { amount: number; offer?: boolean }[]): { discount: number; offers: number } {
  const sum = (offer: boolean) => discounts.filter((item) => (item.offer === true) === offer).reduce((cents, item) => cents + Math.round(item.amount * 100), 0) / 100;
  return { discount: sum(false), offers: sum(true) };
}

/** The POS receipt of a saved sale: one snapshot for the preview, the Windows job and the mobile apps. */
export function saleReceiptLines(profile: PrintProfile, company: Company, branch: Branch, sale: Sale): PrintLine[] {
  const money = (amount: number) => formatMoney(amount, sale.currency);
  const lines: PrintLine[] = [
    { type: "text", text: company.name, align: "center", bold: true },
    { type: "text", text: branch.name, align: "center" },
  ];
  if (company.vatRegistrationNumber?.trim()) {
    lines.push({ type: "text", text: `VAT No: ${company.vatRegistrationNumber.trim()}`, align: "center" });
  }
  lines.push(
    { type: "text", text: profile.heading, align: "center", bold: true },
    { type: "rule" },
    { type: "columns", cells: ["Invoice", sale.invoiceNumber], bold: true },
    { type: "columns", cells: ["Date", receiptDate(sale.soldAt)] },
    { type: "columns", cells: ["Cashier", sale.cashierName] },
    { type: "text", text: sale.customer.takeaway ? "Takeaway" : `Table: ${sale.customer.table || "-"}` },
    { type: "text", text: `Customer: ${customerLabel(sale.customer)}` },
  );
  if (sale.customer.mobile) lines.push({ type: "text", text: `Mobile: ${sale.customer.mobile}` });
  lines.push({ type: "rule" });
  for (const item of sale.lines) {
    // The item with its amount on one line, then its quantity and unit price below.
    lines.push({ type: "columns", cells: [item.name, (item.total + item.discount).toFixed(2)], bold: true });
    lines.push({ type: "text", text: `${item.quantity} x ${item.unitPrice.toFixed(2)}` });
  }
  lines.push({ type: "rule" }, { type: "columns", cells: ["Total", money(sale.subtotal)] });
  // One line for all discounts and one for all offers, each only when the sale has any.
  const taken = slipReductions(sale.discounts);
  if (taken.discount > 0) lines.push({ type: "columns", cells: ["Discount", `-${money(taken.discount)}`] });
  if (taken.offers > 0) lines.push({ type: "columns", cells: ["Offers", `-${money(taken.offers)}`] });
  if (sale.tax > 0) lines.push({ type: "columns", cells: [`Tax ${sale.taxPercent}%`, money(sale.tax)] });
  lines.push({ type: "columns", cells: ["Net Total", money(sale.total)], bold: true });
  if (sale.payment) {
    lines.push({ type: "columns", cells: [paymentLabel(sale.payment), money(sale.payment.tendered)] });
    if (sale.payment.method === "cash") lines.push({ type: "columns", cells: ["Change", money(sale.payment.change)] });
    if (sale.payment.reference) lines.push({ type: "columns", cells: ["Reference", sale.payment.reference] });
  }
  if (profile.footer.trim()) lines.push({ type: "space" }, { type: "text", text: profile.footer, align: "center" });
  return taxQrLines(lines, profile, company, sale.soldAt, sale.total, sale.tax);
}
