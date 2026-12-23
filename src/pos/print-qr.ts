import type { Company, PrintProfile } from "@/integrations/beanz/types";
import type { PrintLine } from "@/pos/print-helper";

/** Sale time as the device's local `yyyy-MM-ddTHH:mm:ss`, the format the user's ZATCA QR uses. */
export function qrTimestamp(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

/** ZATCA tax-invoice QR: TLV fields 1–5 as base64; not a signed Phase 2 e-invoice. */
export function taxInvoiceQr(company: Pick<Company, "name" | "vatRegistrationNumber" | "vatRegistrationName">, soldAt: string, total: number, tax: number): string {
  const seller = company.vatRegistrationName?.trim();
  const vat = company.vatRegistrationNumber?.trim();
  if (!vat) throw new Error("Add the company's VAT registration number in Company before printing a tax QR code.");
  if (!seller) throw new Error("Add the company's VAT Registration Name in Company before printing a tax QR code.");
  const date = new Date(soldAt);
  if (!seller || Number.isNaN(date.getTime()) || !Number.isFinite(total) || !Number.isFinite(tax)) throw new Error("The tax invoice QR details are incomplete.");
  const fields = [seller, vat, qrTimestamp(date), total.toFixed(2), tax.toFixed(2)];
  const bytes: number[] = [];
  fields.forEach((field, index) => {
    const value = new TextEncoder().encode(field);
    if (value.length > 255) throw new Error("A tax QR field is too long (maximum 255 UTF-8 bytes).");
    bytes.push(index + 1, value.length, ...value);
  });
  const result = btoa(String.fromCharCode(...bytes));
  if (result.length > 700) throw new Error("The tax invoice QR data is too long.");
  return result;
}

export function placePrintQr<T>(lines: T[], profile: PrintProfile, qr: T): T[] {
  if (!profile.printQrCode) return lines;
  return profile.qrCodePlace === "top" ? [qr, ...lines] : [...lines, qr];
}

export function taxQrLines(lines: PrintLine[], profile: PrintProfile, company: Pick<Company, "name" | "vatRegistrationNumber" | "vatRegistrationName">, soldAt: string, total: number, tax: number): PrintLine[] {
  if (!profile.printQrCode) return lines;
  try {
    return placePrintQr(lines, profile, { type: "qr", text: taxInvoiceQr(company, soldAt, total, tax) });
  } catch (error) {
    return placePrintQr(lines, profile, { type: "qr", text: "", error: error instanceof Error ? error.message : "Tax QR unavailable." });
  }
}

export async function qrImageData(text: string): Promise<string> {
  const { toDataURL } = await import("qrcode");
  return toDataURL(text, { errorCorrectionLevel: "M", margin: 4, width: 256 });
}

export async function prepareQrLines(lines: readonly PrintLine[]): Promise<PrintLine[]> {
  return Promise.all(lines.map(async (line): Promise<PrintLine> => {
    if (line.type !== "qr") return line;
    if (line.error || !line.text) throw new Error(line.error || "Tax QR unavailable.");
    return { type: "image", data: await qrImageData(line.text) };
  }));
}
