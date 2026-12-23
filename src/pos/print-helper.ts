import { taxQrLines } from "@/pos/print-qr";
import type { Company, PrintDestination, PrintProfile } from "@/integrations/beanz/types";
import { PRINT_DESTINATIONS } from "@/pos/printing";

/** The BeanzPOS Printer Helper runs on the same Windows device and answers only there. */
export const PRINT_HELPER_URL = "http://localhost:17817";
export const PRINT_HELPER_DOWNLOAD = "/downloads/beanzpos-printer-helper.zip";

export interface DevicePrinter {
  name: string;
  isDefault: boolean;
  isNetwork: boolean;
}

export type PrintLine =
  | { type: "text"; text: string; align?: "left" | "center" | "right"; bold?: boolean; size?: "large" }
  | { type: "columns"; cells: string[]; bold?: boolean }
  | { type: "rule" }
  | { type: "space" }
  | { type: "qr"; text: string; error?: string }
  | { type: "image"; data: string };

export interface PrintJob {
  printer: string;
  paperWidth: PrintProfile["paperWidth"];
  title: string;
  lines: PrintLine[];
  logo?: string;
}

export type PrintDevice = "windows" | "android" | "ios" | "other";

/** iPadOS may identify as a Mac when requesting desktop websites. */
export function detectPrintDevice(userAgent: string, maxTouchPoints: number): PrintDevice {
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) return "ios";
  if (/Windows/i.test(userAgent)) return "windows";
  return "other";
}

export function currentPrintDevice(): PrintDevice {
  if (typeof navigator === "undefined") return "other";
  return detectPrintDevice(navigator.userAgent, navigator.maxTouchPoints);
}

export type PrintHelperProblem = "unsupported_device" | "not_running" | "site_not_allowed" | "printer_not_found" | "failed";

export class PrintHelperError extends Error {
  constructor(readonly problem: PrintHelperProblem) {
    super(problem);
    this.name = "PrintHelperError";
  }
}

export function printHelperMessage(error: unknown): string {
  const problem = error instanceof PrintHelperError ? error.problem : "failed";
  if (problem === "unsupported_device") return "Direct printing through the BeanzPOS Printer Helper is available only on Windows. Use the browser print window on this device; fixed direct printing needs a compatible printer connection.";
  if (problem === "not_running") return "The printer helper is not running on this device. Start “BeanzPOS Printer Helper”, then try again.";
  if (problem === "site_not_allowed") return "The printer helper does not allow this address yet. Add it to allowed-sites.txt in the helper folder, then try again.";
  if (problem === "printer_not_found") return "That printer is not installed on this device. Choose another printer and save.";
  return "The printer helper could not finish. Please try again.";
}

async function call(path: string, init?: RequestInit): Promise<unknown> {
  if (currentPrintDevice() !== "windows") throw new PrintHelperError("unsupported_device");
  let response: Response;
  try {
    response = await fetch(`${PRINT_HELPER_URL}${path}`, { ...init, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new PrintHelperError("not_running");
  }
  if (response.ok) return response.json().catch(() => { throw new PrintHelperError("failed"); });
  if (response.status === 403) throw new PrintHelperError("site_not_allowed");
  if (response.status === 404 && path === "/print") throw new PrintHelperError("printer_not_found");
  throw new PrintHelperError("failed");
}

/** Printers installed on this device (local and network), as Windows reports them. */
export async function listDevicePrinters(): Promise<DevicePrinter[]> {
  const body = await call("/printers");
  const printers = typeof body === "object" && body !== null && "printers" in body ? body.printers : null;
  if (!Array.isArray(printers)) throw new PrintHelperError("failed");
  return printers.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null || !("name" in item) || typeof item.name !== "string" || !item.name) return [];
    return [{
      name: item.name,
      isDefault: "isDefault" in item && item.isDefault === true,
      isNetwork: "isNetwork" in item && item.isNetwork === true,
    }];
  });
}

/** Send a document straight to its fixed printer; no print window opens. */
export async function printDirect(job: PrintJob): Promise<void> {
  if (!job.printer.trim()) throw new PrintHelperError("printer_not_found");
  await call("/print", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(job) });
}

export const MAX_PRINT_IMAGE_BYTES = 1024 * 1024;
const SUPPORTED_PRINT_IMAGE = /^image\/(png|jpeg|webp|gif|bmp)$/;

function blobDataUrl(blob: Blob): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

/** The mobile bridge cannot decode SVG; rasterize it locally and flatten transparency to paper white. */
async function svgToPng(blob: Blob): Promise<Blob | undefined> {
  const source = await blobDataUrl(blob);
  if (!source) return undefined;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("Invalid SVG logo"));
    element.src = source;
  });
  if (!image.naturalWidth || !image.naturalHeight) return undefined;
  const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((png) => resolve(png ?? undefined), "image/png"));
}

/** Embedded print image data in a format the Windows helper and mobile bridge accept. */
export async function loadLogoData(url: string | undefined): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const response = await fetch(url);
    if (!response.ok) return undefined;
    const blob = await response.blob();
    if (blob.size > MAX_PRINT_IMAGE_BYTES) return undefined;
    const image = blob.type === "image/svg+xml" ? await svgToPng(blob) : SUPPORTED_PRINT_IMAGE.test(blob.type) ? blob : undefined;
    if (!image || image.size > MAX_PRINT_IMAGE_BYTES) return undefined;
    return await blobDataUrl(image);
  } catch {
    return undefined;
  }
}

/** Never silently omit a configured logo when its download fails. */
export async function requiredLogoData(profile: PrintProfile, company: Pick<Company, "logoUrl">): Promise<string | undefined> {
  if (!profile.showLogo || !company.logoUrl) return undefined;
  const logo = await loadLogoData(company.logoUrl);
  if (!logo) throw new Error("The company logo could not be loaded. Check your connection and try again; nothing was sent to the printer.");
  return logo;
}

/** The blank template (same rows as the Settings preview) as a test print for its fixed printer. */
export function buildTemplateJob(destination: PrintDestination, profile: PrintProfile, company: Pick<Company, "name" | "vatRegistrationNumber" | "vatRegistrationName">, logo?: string): PrintJob {
  const title = PRINT_DESTINATIONS.find((item) => item.key === destination)?.template ?? "Document";
  const lines: PrintLine[] = [{ type: "text", text: company.name, align: "center", bold: true }];
  if (profile.heading.trim()) lines.push({ type: "text", text: profile.heading, align: "center", size: "large" });
  lines.push({ type: "rule" }, { type: "text", text: "Order: —" }, { type: "text", text: "Date: —" }, { type: "text", text: "Table / Takeaway: —" });
  if (destination !== "kitchen") lines.push({ type: "text", text: "Customer: —" }, { type: "text", text: "Mobile: —" });
  lines.push({ type: "rule" }, { type: "columns", cells: destination === "pos" ? ["Item", "Qty", "Amount"] : ["Item", "Qty"], bold: true }, { type: "rule" }, { type: "space" }, { type: "space" }, { type: "rule" });
  if (destination === "pos") {
    lines.push({ type: "columns", cells: ["Total", "—"] }, { type: "columns", cells: ["Discount", "—"] }, { type: "columns", cells: ["Tax", "—"] }, { type: "columns", cells: ["Net Total", "—"], bold: true });
  } else if (destination === "kitchen") {
    lines.push({ type: "text", text: "Notes: —" });
  } else {
    lines.push({ type: "text", text: "Delivery address: —" }, { type: "text", text: "Received by: —" }, { type: "text", text: "Signature: __________" });
  }
  if (profile.footer.trim()) lines.push({ type: "space" }, { type: "text", text: profile.footer, align: "center" });
  lines.push({ type: "space" }, { type: "text", text: "Test print · Not a sale", align: "center" });
  return { printer: profile.printerName, paperWidth: profile.paperWidth, title, lines: taxQrLines(lines, profile, { ...company, vatRegistrationNumber: company.vatRegistrationNumber || "300000000000003" }, "2026-01-01T00:00:00Z", 115, 15), ...(logo ? { logo } : {}) };
}
