import type { Company, SalesReport } from "@/integrations/beanz/types";
import { paymentLabel } from "./reports";

export type InvoiceExportKind = "invoices" | "items" | "payments";
type Cell = string | number;
/** Quote text and neutralize spreadsheet formulas, including leading whitespace/control characters. */
export function csvCell(value: Cell): string {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function invoiceExportRows(company: Company, report: SalesReport, kind: InvoiceExportKind): Cell[][] {
  if (company.role !== "admin") throw new Error("Only a company admin can export invoices.");
  const branch = (id: string) => report.branches.find((b) => b.id === id)?.name ?? id;
  const common = ["Company", "Branch", "Invoice ID", "Invoice number", "Sold at (ISO)", "Cashier", "Currency"];
  const identity = (s: SalesReport["sales"][number]): Cell[] => [company.name, branch(s.branchId), s.id, s.invoiceNumber, s.soldAt, s.cashierName, s.currency];
  if (kind === "invoices") return [
    [...common, "Customer name", "Customer mobile", "Order type", "Table", "Total", "Discount", "Tax %", "Tax", "Net Total", "Returned total", "Payments", "Payment amount", "Note"],
    ...report.sales.map((s) => [...identity(s), s.customerName || "Walk-in Customer", s.customerMobile ?? "", s.orderType ?? "", s.tableName ?? "",
      s.subtotal, s.discount, s.taxPercent ?? "", s.tax, s.total, s.returned, s.payments.map((p) => paymentLabel(p.name)).join("; "),
      s.payments.reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100, s.note ?? ""]),
  ];
  if (kind === "items") return [
    [...common, "Product ID", "Item", "Code", "Group", "Quantity", "Unit price", "Item discount", "Item tax", "Item total (before order discount and tax)", "Item note"],
    ...report.sales.flatMap((s) => s.items.map((item) => [...identity(s), item.productId, item.name, item.code ?? "", item.group ?? "",
      item.quantity, item.unitPrice ?? "", item.discount ?? "", item.tax ?? "", item.total, item.note ?? ""])),
  ];
  return [
    [...common, "Payment method / Platform", "Amount", "Tendered", "Change", "Reference"],
    ...report.sales.flatMap((s) => s.payments.map((p) => [...identity(s), paymentLabel(p.name), p.amount, p.tendered ?? "", p.change ?? "", p.reference ?? ""])),
  ];
}
export function invoiceExportCsv(company: Company, report: SalesReport, kind: InvoiceExportKind) {
  return "\uFEFF" + invoiceExportRows(company, report, kind).map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
/** Called directly from a user click; iOS can use Save to Files in the share sheet. */
export async function deliverInvoiceFile(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; }
    catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Explicit string cells keep phone numbers intact and never interpret user text as formulas. */
export async function invoiceExportWorkbook(company: Company, report: SalesReport): Promise<Blob> {
  if (company.role !== "admin") throw new Error("Only a company admin can export invoices.");
  const { default: writeExcelFile } = await import("write-excel-file/universal-single-thread");
  const kinds = ["invoices", "items", "payments"] as const;
  const sheets = kinds.map((kind) => {
    const rows = invoiceExportRows(company, report, kind);
    return {
      sheet: kind === "invoices" ? "Invoices" : kind === "items" ? "Items" : "Payments",
      columns: (rows[0] ?? []).map((header) => ({ width: header === "Invoice ID" ? 38 : header === "Sold at (ISO)" ? 26 : 22 })),
      data: rows.map((row, index) => row.map((value) => typeof value === "number"
        ? { type: Number, value, format: "#,##0.00;(#,##0.00);-" }
        : { type: String, value, ...(index === 0 ? { fontWeight: "bold" as const, backgroundColor: "#17324D", color: "#FFFFFF" } : {}) })),
    };
  });
  return writeExcelFile(sheets, { fontFamily: "Arial", fontSize: 11 }).toBlob();
}
