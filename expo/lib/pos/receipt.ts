// What a printer is asked to print for each printout, one block per printed line or gap, laid out like the
// website's print templates (src/pos/receipt.ts). Pure, so the layout is tested without a printer; `printer.ts`
// turns the blocks into the printer's own commands.
import { WORDS } from "../i18n-ar";

import { formatMoney, paymentLabel } from "./money";
import type { PrintTemplate, Sale } from "./types";

export type PrintBlock =
  | { kind: "text"; text: string; align: "left" | "center"; bold?: boolean; large?: boolean }
  /** A label on the left with its value on the right. */
  | { kind: "row"; left: string; right: string; bold?: boolean }
  /** Quantity, item name, line amount. */
  | { kind: "item"; quantity: string; name: string; amount: string }
  | { kind: "rule" }
  /** One empty line. */
  | { kind: "space" }
  /** A QR code. `problem` says why it cannot be printed; the printout is then refused, never printed without it. */
  | { kind: "qr"; data: string; problem?: string }
  /** The company's logo, centred above its name. A logo that cannot be loaded is left out; the printout still prints. */
  | { kind: "logo"; uri: string }
  | { kind: "feed" };

/** Who the printout is from: the company and branch, with the VAT details the tax QR code needs. */
export interface PrintPlace {
  companyName: string;
  branchName: string;
  vatRegistrationNumber: string;
  vatRegistrationName: string;
  /** Where the company's logo is read from; absent when the company has none. */
  logo?: string | undefined;
  /** An item's Arabic name by its English one, for printouts that print Arabic; empty when it has none. */
  arabicName?: ((name: string) => string) | undefined;
}

/** A label as a printout shows it: with its Arabic beside it when the template prints Arabic. */
function both(label: string, template: PrintTemplate): string {
  const arabic = template.printArabic ? WORDS[label] : undefined;
  return arabic ? `${label} / ${arabic}` : label;
}

/** The date as the website prints it: 19 Dec 2026, 20:07. */
export function receiptDate(date: Date): string {
  return date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Sale time as the device's local `yyyy-MM-ddTHH:mm:ss`, the format the tax QR code carries. */
export function qrTimestamp(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(bytes: number[]): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    text += B64.charAt(a >> 2) + B64.charAt(((a & 3) << 4) | ((b ?? 0) >> 4));
    text += b === undefined ? "=" : B64.charAt(((b & 15) << 2) | ((c ?? 0) >> 6));
    text += c === undefined ? "=" : B64.charAt(c & 63);
  }
  return text;
}
/** Text as UTF-8 bytes, so Arabic seller names are carried correctly. */
function utf8(text: string): number[] {
  const bytes: number[] = [];
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 63;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytes;
}

/**
 * The tax invoice QR code, the same five fields the website prints: seller (the VAT Registration Name, never the
 * company name), VAT number, sale time, Net Total and tax. Not a signed Phase 2 e-invoice.
 */
export function taxQr(place: PrintPlace, soldAt: Date, total: number, tax: number): { data: string } | { problem: string } {
  const seller = place.vatRegistrationName.trim();
  const vat = place.vatRegistrationNumber.trim();
  if (!vat) return { problem: "Add the company's VAT registration number in Company before printing a tax QR code." };
  if (!seller) return { problem: "Add the company's VAT Registration Name in Company before printing a tax QR code." };
  if (Number.isNaN(soldAt.getTime()) || !Number.isFinite(total) || !Number.isFinite(tax)) return { problem: "The tax invoice QR details are incomplete." };
  const bytes: number[] = [];
  for (const [index, field] of [seller, vat, qrTimestamp(soldAt), total.toFixed(2), tax.toFixed(2)].entries()) {
    const value = utf8(field);
    if (value.length > 255) return { problem: "A tax QR field is too long (maximum 255 UTF-8 bytes)." };
    bytes.push(index + 1, value.length, ...value);
  }
  const data = base64(bytes);
  return data.length > 700 ? { problem: "The tax invoice QR data is too long." } : { data };
}

/** Puts the template's footer and tax QR code around a printout's lines, then the feed that ends it. */
function finish(lines: PrintBlock[], template: PrintTemplate, place: PrintPlace, sale: Pick<Sale, "soldAt" | "total" | "tax">): PrintBlock[] {
  const body: PrintBlock[] = [...lines];
  if (template.footer.trim()) body.push({ kind: "space" }, { kind: "text", text: template.footer.trim(), align: "center" });
  if (template.printQrCode) {
    const qr = taxQr(place, sale.soldAt, sale.total, sale.tax);
    const block: PrintBlock = "data" in qr ? { kind: "qr", data: qr.data } : { kind: "qr", data: "", problem: qr.problem };
    if (template.qrCodePlace === "top") body.unshift(block);
    else body.push(block);
  }
  return [...body, { kind: "feed" }];
}

function header(template: PrintTemplate, place: PrintPlace): PrintBlock[] {
  return [
    ...logo(template, place),
    { kind: "text", text: place.companyName, align: "center", bold: true },
    ...(place.branchName ? [{ kind: "text" as const, text: place.branchName, align: "center" as const }] : []),
    ...(place.vatRegistrationNumber.trim() ? [{ kind: "text" as const, text: `${template.printArabic ? "VAT No / الرقم الضريبي" : "VAT No"}: ${place.vatRegistrationNumber.trim()}`, align: "center" as const }] : []),
    ...(template.heading.trim() ? [{ kind: "text" as const, text: template.heading.trim(), align: "center" as const, bold: true }] : []),
    { kind: "rule" },
  ];
}

/** A sold item as it prints: its name with the amount on one line, then the quantity and unit price below. */
function itemBlocks(line: Sale["lines"][number], place: PrintPlace, template: PrintTemplate): PrintBlock[] {
  const arabic = template.printArabic ? (place.arabicName?.(line.name) ?? "") : "";
  return [
    { kind: "row", left: line.name, right: (line.total + line.discount).toFixed(2), bold: true },
    ...(arabic ? [{ kind: "text" as const, text: arabic, align: "left" as const, bold: true }] : []),
    { kind: "text", text: `${line.quantity} x ${line.unitPrice.toFixed(2)}`, align: "left" },
  ];
}

const service = (sale: Sale, template: PrintTemplate) => (sale.service === "Takeaway" ? both("Takeaway", template) : `${both("Table", template)}: ${sale.service || "-"}`);
const customer = (sale: Sale, template: PrintTemplate) => `${both("Customer", template)}: ${sale.customerName.trim() || both("Walk-in Customer", template)}`;
const mobile = (sale: Sale, template: PrintTemplate) => `${template.printArabic ? "Mobile / الجوال" : "Mobile"}: ${sale.customerMobile}`;

/** What a slip takes off under Total: everything from discounts, and everything from item offers. */
export function slipReductions(discounts: Sale["discounts"]): { discount: number; offers: number } {
  const sum = (offer: boolean) => discounts.filter((item) => (item.offer === true) === offer).reduce((cents, item) => cents + Math.round(item.amount * 100), 0) / 100;
  return { discount: sum(false), offers: sum(true) };
}

/** An item as the kitchen and delivery printouts show it: quantity and name, never a price. */
function unpricedItem(line: Pick<Sale["lines"][number], "name" | "quantity">, place: PrintPlace, template: PrintTemplate): PrintBlock[] {
  const arabic = template.printArabic ? (place.arabicName?.(line.name) ?? "") : "";
  return [
    { kind: "item", quantity: String(line.quantity), name: line.name, amount: "" },
    ...(arabic ? [{ kind: "text" as const, text: arabic, align: "left" as const, bold: true }] : []),
  ];
}

const logo = (template: PrintTemplate, place: PrintPlace): PrintBlock[] => (template.showLogo && place.logo ? [{ kind: "logo", uri: place.logo }] : []);

/**
 * The POS receipt of a saved sale, laid out like the website's. Its bottom reads Total, Discount, Offers, Tax and
 * Net Total, with Discount, Offers and Tax printed only when the sale has them.
 */
export function receiptBlocks(sale: Sale, place: PrintPlace, template: PrintTemplate): PrintBlock[] {
  const money = (value: number) => formatMoney(value, sale.currency);
  const taken = slipReductions(sale.discounts);
  return finish(
    [
      ...header(template, place),
      { kind: "row", left: both("Invoice", template), right: sale.invoiceNumber, bold: true },
      { kind: "row", left: both("Date", template), right: receiptDate(sale.soldAt) },
      { kind: "row", left: both("Cashier", template), right: sale.cashierName },
      { kind: "text", text: service(sale, template), align: "left" },
      { kind: "text", text: customer(sale, template), align: "left" },
      ...(sale.customerMobile ? [{ kind: "text" as const, text: mobile(sale, template), align: "left" as const }] : []),
      { kind: "rule" },
      ...sale.lines.flatMap((line) => itemBlocks(line, place, template)),
      { kind: "rule" },
      { kind: "row", left: both("Total", template), right: money(sale.subtotal) },
      ...(taken.discount > 0 ? [{ kind: "row" as const, left: both("Discount", template), right: `-${money(taken.discount)}` }] : []),
      ...(taken.offers > 0 ? [{ kind: "row" as const, left: both("Offers", template), right: `-${money(taken.offers)}` }] : []),
      ...(sale.tax > 0 ? [{ kind: "row" as const, left: template.printArabic ? `Tax ${sale.taxPercent}% / الضريبة` : `Tax ${sale.taxPercent}%`, right: money(sale.tax) }] : []),
      { kind: "row", left: both("Net Total", template), right: money(sale.total), bold: true },
      ...sale.payments.flatMap((payment) => [
        { kind: "row" as const, left: both(paymentLabel(payment), template), right: money(payment.tendered) },
        ...(payment.method === "cash" ? [{ kind: "row" as const, left: both("Change", template), right: money(payment.change) }] : []),
        ...(payment.reference ? [{ kind: "row" as const, left: both("Reference", template), right: payment.reference }] : []),
      ]),
      ...(sale.pending ? [{ kind: "space" as const }, { kind: "text" as const, text: both("Made without internet", template), align: "center" as const }] : []),
    ],
    template,
    place,
    sale,
  );
}

/** What the kitchen needs to make the order: where it goes and each item with its quantity, without prices. */
export function kitchenBlocks(sale: Sale, place: PrintPlace, template: PrintTemplate): PrintBlock[] {
  return finish(
    [
      ...logo(template, place),
      ...(template.heading.trim() ? [{ kind: "text" as const, text: template.heading.trim(), align: "center" as const, bold: true, large: true }] : []),
      { kind: "text", text: service(sale, template), align: "center", bold: true, large: true },
      { kind: "rule" },
      { kind: "row", left: both("Invoice", template), right: sale.invoiceNumber, bold: true },
      { kind: "row", left: both("Date", template), right: receiptDate(sale.soldAt) },
      { kind: "row", left: both("Cashier", template), right: sale.cashierName },
      { kind: "text", text: customer(sale, template), align: "left" },
      { kind: "rule" },
      ...sale.lines.flatMap((line) => unpricedItem(line, place, template)),
      { kind: "rule" },
      { kind: "row", left: both("Items", template), right: String(sale.itemCount), bold: true },
    ],
    template,
    place,
    sale,
  );
}

/** What goes with a delivered order: who it is for, how to reach them and the items, without prices. */
export function deliveryBlocks(sale: Sale, place: PrintPlace, template: PrintTemplate): PrintBlock[] {
  return finish(
    [
      ...header(template, place),
      { kind: "row", left: both("Invoice", template), right: sale.invoiceNumber, bold: true },
      { kind: "row", left: both("Date", template), right: receiptDate(sale.soldAt) },
      { kind: "text", text: customer(sale, template), align: "left", bold: true },
      ...(sale.customerMobile ? [{ kind: "text" as const, text: mobile(sale, template), align: "left" as const, bold: true }] : []),
      { kind: "rule" },
      ...sale.lines.flatMap((line) => unpricedItem(line, place, template)),
      { kind: "rule" },
      { kind: "row", left: both("Items", template), right: String(sale.itemCount), bold: true },
      ...sale.payments.map((payment) => ({ kind: "row" as const, left: both("Paid by", template), right: both(paymentLabel(payment), template) })),
    ],
    template,
    place,
    sale,
  );
}

/**
 * A page that shows a template on its printer, with sample values only: the heading, a sample item, the footer
 * and, when the template prints one, the tax QR code of a sample sale in its chosen place. Only the POS receipt
 * shows prices, as on a real printout.
 */
export function testBlocks(place: PrintPlace, template: PrintTemplate, now: Date, printout: "receipt" | "kitchen" | "delivery" = "receipt"): PrintBlock[] {
  const sample = template.printArabic ? [{ kind: "text" as const, text: "صنف تجريبي", align: "left" as const, bold: true }] : [];
  const top: PrintBlock[] =
    printout === "kitchen"
      ? [...logo(template, place), ...(template.heading.trim() ? [{ kind: "text" as const, text: template.heading.trim(), align: "center" as const, bold: true, large: true }] : []), { kind: "rule" }]
      : header(template, place);
  const body: PrintBlock[] =
    printout === "receipt"
      ? [
          { kind: "row", left: "Sample item", right: "10.00", bold: true },
          ...sample,
          { kind: "text", text: "1 x 10.00", align: "left" },
          { kind: "rule" },
          { kind: "row", left: both("Total", template), right: "10.00" },
          { kind: "row", left: template.printArabic ? "Tax 15% / الضريبة" : "Tax 15%", right: "1.30" },
          { kind: "row", left: both("Net Total", template), right: "10.00", bold: true },
        ]
      : [{ kind: "item", quantity: "1", name: "Sample item", amount: "" }, ...sample, { kind: "rule" }, { kind: "row", left: both("Items", template), right: "1", bold: true }];
  return finish(
    [
      ...top,
      { kind: "text", text: "Test print - not a sale", align: "center" },
      { kind: "row", left: both("Invoice", template), right: "INV-000000", bold: true },
      { kind: "row", left: both("Date", template), right: receiptDate(now) },
      { kind: "rule" },
      ...body,
    ],
    template,
    place,
    { soldAt: now, total: 10, tax: 1.3 },
  );
}
