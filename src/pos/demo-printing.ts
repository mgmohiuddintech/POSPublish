import { taxQrLines } from "@/pos/print-qr";
import type { Branch, Company, CurrencyCode, OrderDraft, PrintDestination, PrintProfile } from "@/integrations/beanz/types";
import { customerLabel } from "@/pos/cart";
import { lineAmount, orderTotals, type OrderPricing } from "@/pos/order";
import type { PrintLine } from "@/pos/print-helper";
import type { NativeBlock } from "@/pos/native-printing";
import { formatMoney } from "@/pos/settings";

export function canPrintDemoOrder(demo: boolean, order: OrderDraft): boolean {
  return demo && order.lines.length > 0;
}

/** One snapshot supplies the preview, Windows job and native app blocks. No sale is created. */
export function demoOrderLines(destination: PrintDestination, profile: PrintProfile, company: Company, branch: Branch, order: OrderDraft, pricing: OrderPricing, currency: CurrencyCode): PrintLine[] {
  const totals = orderTotals(order.lines, pricing);
  const money = (amount: number) => formatMoney(amount, currency);
  const lines: PrintLine[] = [
    { type: "text", text: company.name, align: "center", bold: true },
    { type: "text", text: branch.name, align: "center" },
    { type: "text", text: profile.heading, align: "center", bold: true },
    { type: "text", text: "DEMO - NOT A SALE", align: "center", bold: true },
    { type: "rule" },
    { type: "text", text: order.customer.takeaway ? "Takeaway" : `Table: ${order.customer.table || "-"}` },
    { type: "text", text: `Customer: ${customerLabel(order.customer)}` },
    { type: "text", text: `Mobile: ${order.customer.mobile || "-"}` },
    { type: "rule" },
  ];
  for (const item of order.lines) {
    lines.push({ type: "text", text: item.name, bold: true });
    // Only the POS receipt carries prices; the kitchen and delivery printouts show quantities.
    lines.push({ type: "columns", cells: destination === "pos" ? [`${item.quantity} x ${money(item.unitPrice)}`, money(lineAmount(item))] : [`Qty ${item.quantity}`] });
  }
  if (destination === "pos") {
    lines.push({ type: "rule" }, { type: "columns", cells: ["Total", money(totals.subtotal)] });
    const discount = (Math.round(totals.manualDiscount * 100) + Math.round(totals.discount * 100)) / 100;
    const offers = totals.offers.reduce((cents, offer) => cents + Math.round(offer.amount * 100), 0) / 100;
    if (discount > 0) lines.push({ type: "columns", cells: ["Discount", `-${money(discount)}`] });
    if (offers > 0) lines.push({ type: "columns", cells: ["Offers", `-${money(offers)}`] });
    if (totals.tax > 0) lines.push({ type: "columns", cells: [`Tax ${totals.taxPercent}%`, money(totals.tax)] });
    lines.push({ type: "columns", cells: ["Net Total", money(totals.total)], bold: true });
  }
  if (profile.footer.trim()) lines.push({ type: "space" }, { type: "text", text: profile.footer, align: "center" });
  return taxQrLines(lines, profile, company, "2026-01-01T00:00:00Z", totals.total, totals.tax);
}

export function demoNativeBlocks(lines: readonly PrintLine[]): NativeBlock[] {
  const blocks = lines.map((line): NativeBlock => {
    if (line.type === "image") return { type: "image", data: line.data, align: "center", width: 192 };
    if (line.type === "qr") {
      if (line.error || !line.text) throw new Error(line.error || "Tax QR unavailable.");
      return { type: "qr", data: line.text, size: 6, align: "center" };
    }
    if (line.type === "rule") return { type: "divider" };
    if (line.type === "space") return { type: "feed", lines: 1 };
    if (line.type === "columns") return { type: "row", left: line.cells.slice(0, -1).join("   "), right: line.cells.at(-1) ?? "", ...(line.bold ? { bold: true } : {}) };
    return { type: "text", text: line.text, ...(line.align ? { align: line.align } : {}), ...(line.bold ? { bold: true } : {}) };
  });
  if (blocks.at(-1)?.type === "qr") blocks.push({ type: "feed", lines: 2 });
  return blocks;
}