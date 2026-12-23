import { placePrintQr, taxInvoiceQr } from "@/pos/print-qr";
import type { Company, PrintDestination, PrintProfile } from "@/integrations/beanz/types";
import { MAX_PRINT_IMAGE_BYTES, requiredLogoData } from "@/pos/print-helper";

export const NATIVE_PRINT_MAX_BYTES = 2 * 1024 * 1024;
export const NATIVE_PRINT_MAX_IMAGES = 5;
export const NATIVE_PRINT_MAX_BLOCKS = 300;

/**
 * Printing through a BeanzPOS mobile app, which opens this site in a WebView and exposes
 * the JSON bridge in tools/android-printer-bridge.md. An iPad/iPhone app may expose the
 * same bridge. It is absent in a normal browser.
 */
declare global {
  interface Window {
    BeanzNative?: { bridgeVersion?: number; platform?: string; capabilities?: { imageBlocks?: boolean } };
    ReactNativeWebView?: { postMessage(message: string): void };
  }
}

export const NATIVE_TEMPLATES: Record<PrintDestination, string> = { pos: "pos_receipt", kitchen: "kitchen_order", delivery: "delivery_note" };

export interface NativePrinter { id: string; name: string; address?: string; source?: string; builtIn?: boolean }
/** Why a terminal's built-in printer is missing from the list, when the app says so. */
export type BuiltInPrinterProblem = "permission_denied" | "bluetooth_off";
export interface NativeAssignment { printerId: string; printerName: string }
export type NativeAssignments = Record<PrintDestination, NativeAssignment | null>;
export type NativeBlock =
  | { type: "text"; text: string; align?: "left" | "center" | "right"; bold?: boolean; size?: "normal" | "wide" | "tall" | "double" }
  | { type: "row"; left: string; right: string; bold?: boolean }
  | { type: "divider" }
  | { type: "feed"; lines: number }
  | { type: "qr"; data: string; size: number; align: "center" }
  | { type: "image"; data: string; align: "center"; width: number };

export class NativePrintError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "NativePrintError";
  }
}

export function nativePrintMessage(error: unknown): string {
  if (error instanceof Error && !(error instanceof NativePrintError)) return error.message;
  const code = error instanceof NativePrintError ? error.code : "internal_error";
  if (code === "logo_unsupported") return "This version of your BeanzPOS app does not support image printing. Update its printer connection, or turn off Show company logo for text-only printing. Nothing was sent.";
  if (code === "payload_too_large") return "The print request is too large. Keep it under 2 MB, with at most 300 blocks and five images of 1 MB each. Nothing was sent.";
  if (code === "image_unavailable") return "The app could not download an image from BeanzPOS. Check the connection and try again; nothing was printed.";
  if (code === "unsupported_feature") return "The app cannot print this content or image format. Convert SVG to PNG and update the app if needed. Nothing was printed.";
  if (code === "not_in_app") return "Open BeanzPOS inside a BeanzPOS mobile app with the printer bridge to find and use Wi-Fi printers.";
  if (code === "bridge_timeout") return "The BeanzPOS app did not answer. If you were printing, check the printer before printing again.";
  if (code === "no_network") return "This device is not on Wi-Fi or Ethernet. Connect to the printer's network, then try again.";
  if (code === "permission_denied") return "The app was blocked from reaching the printer. Open Printer diagnostics and allow local network and Nearby devices access for BeanzPOS, then try again.";
  if (code === "bluetooth_off") return "Bluetooth is turned off, so the built-in printer cannot be reached. Turn Bluetooth on, then try again. Nothing was printed.";
  if (code === "bluetooth_unavailable") return "This device has no built-in printer. Choose another printer for this template.";
  if (code === "no_secondary_display") return "No second screen is connected. Connect the customer screen, then try again.";
  if (code === "unknown_type") return "Your BeanzPOS app does not support this yet. Update the app, then try again.";
  if (code === "connection_refused") return "That address answered but does not accept print connections. Check the printer's IP address.";
  if (code === "printer_unreachable") return "The printer did not answer. Check that it is on, on the same network, and that its IP address has not changed.";
  if (code === "out_of_paper") return "The printer is out of paper. Nothing was printed.";
  if (code === "cover_open") return "The printer cover is open. Nothing was printed.";
  if (code === "job_uncertain") return "The connection dropped while printing. Part of it may have printed — check the printer before printing again.";
  if (code === "no_assignment") return "Choose a printer for this template first.";
  if (code === "unsupported_paper_width") return "The app prints on 58mm or 80mm paper only. Change this template's paper size.";
  if (code === "invalid_payload") return "The app could not accept that. Check the address and try again.";
  return "The BeanzPOS app could not finish. Please try again.";
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);

export function nativePrintingAvailable(): boolean {
  return typeof window !== "undefined" && !!window.BeanzNative && !!window.ReactNativeWebView;
}

const pending = new Map<string, { resolve: (payload: unknown) => void; reject: (error: NativePrintError) => void; timer: ReturnType<typeof setTimeout> }>();
let listening = false;
let sequence = 0;

function onResponse(event: Event) {
  const detail: unknown = event instanceof CustomEvent ? event.detail : null;
  if (!isRecord(detail)) return;
  const requestId = detail["requestId"];
  const entry = typeof requestId === "string" ? pending.get(requestId) : undefined;
  if (!entry || typeof requestId !== "string") return;
  pending.delete(requestId);
  clearTimeout(entry.timer);
  if (detail["ok"] === true) return entry.resolve(detail["payload"]);
  const failure = detail["error"];
  entry.reject(new NativePrintError((isRecord(failure) ? text(failure["code"]) : undefined) ?? "internal_error"));
}

/** One request, one answer. Never resent: an unanswered print may still have reached the printer. */
function call(type: string, payload: Json, timeoutMs: number): Promise<unknown> {
  const bridge = nativePrintingAvailable() ? window.ReactNativeWebView : undefined;
  if (!bridge) return Promise.reject(new NativePrintError("not_in_app"));
  if (!listening) {
    window.addEventListener("beanz-native-response", onResponse);
    listening = true;
  }
  const requestId = `web-${Date.now()}-${++sequence}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new NativePrintError("bridge_timeout"));
    }, timeoutMs);
    pending.set(requestId, { resolve, reject, timer });
    const message = JSON.stringify({ version: 1, requestId, type, payload });
    if (type === "printers.print" && new TextEncoder().encode(message).length > NATIVE_PRINT_MAX_BYTES) {
      pending.delete(requestId);
      clearTimeout(timer);
      reject(new NativePrintError("payload_too_large"));
      return;
    }
    bridge.postMessage(message);
  });
}

/** New apps advertise image support either directly or in bridge.info's blockTypes list. */
async function nativeImagePrintingSupported(): Promise<boolean> {
  if (window.BeanzNative?.capabilities?.imageBlocks === true) return true;
  try {
    const payload = await call("bridge.info", {}, 8000);
    if (!isRecord(payload)) return false;
    const capabilities = payload["capabilities"];
    const blocks = payload["blockTypes"];
    return (isRecord(capabilities) && capabilities["imageBlocks"] === true)
      || (Array.isArray(blocks) && blocks.some((item) => item === "image" || item === "logo"));
  } catch {
    return false;
  }
}

function embeddedImageBytes(data: string): number {
  const mime = /^data:([^;,]+)/i.exec(data)?.[1]?.toLowerCase();
  if (mime && !["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp"].includes(mime)) {
    throw new Error("That image format cannot be printed. Use PNG, JPEG, WebP, GIF or BMP; convert SVG to PNG first. Nothing was sent.");
  }
  const encoded = (mime ? data.slice(data.indexOf(",") + 1) : data).replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error("The print image is not valid base64 data. Nothing was sent.");
  return Math.max(0, Math.floor(encoded.length * 3 / 4) - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0));
}

function validateNativePrintPayload(payload: Json, blocks: NativeBlock[]): void {
  if (blocks.length > NATIVE_PRINT_MAX_BLOCKS) throw new Error("A receipt can contain at most 300 content blocks. Nothing was sent.");
  if (blocks.some((block) => block.type === "qr" && block.data.length > 500)) throw new Error("The tax QR data is too long for the printer app. Nothing was sent.");
  const images = blocks.filter((block) => block.type === "image");
  if (images.length > NATIVE_PRINT_MAX_IMAGES) throw new Error("A receipt can contain at most five images. Nothing was sent.");
  for (const image of images) {
    if (embeddedImageBytes(image.data) > MAX_PRINT_IMAGE_BYTES) throw new Error("Each print image must be 1 MB or smaller. Use a smaller company logo; nothing was sent.");
  }
  if (new TextEncoder().encode(JSON.stringify(payload)).length > NATIVE_PRINT_MAX_BYTES) {
    throw new Error("The print request must be 2 MB or smaller. Use a smaller company logo; nothing was sent.");
  }
}

function parsePrinter(item: unknown): NativePrinter | null {
  if (!isRecord(item)) return null;
  const id = text(item["id"]);
  if (!id) return null;
  const address = text(item["address"]);
  const source = text(item["source"]);
  const builtIn = item["builtIn"] === true || id.startsWith("bt:");
  return { id, name: text(item["name"]) ?? address ?? id, ...(address ? { address } : {}), ...(source ? { source } : {}), ...(builtIn ? { builtIn } : {}) };
}

function parseAssignments(payload: unknown): NativeAssignments {
  const list = isRecord(payload) ? payload["assignments"] : null;
  if (!isRecord(list)) throw new NativePrintError("internal_error");
  const read = (key: PrintDestination): NativeAssignment | null => {
    const item = list[NATIVE_TEMPLATES[key]];
    const printerId = isRecord(item) ? text(item["printerId"]) : undefined;
    return printerId && isRecord(item) ? { printerId, printerName: text(item["printerName"]) ?? printerId } : null;
  };
  return { pos: read("pos"), kitchen: read("kitchen"), delivery: read("delivery") };
}

/** The app prints on receipt paper only; a terminal's built-in printer (`bt:` id) always uses 80mm. */
export function nativePrinterPaperWidth(printerId: string, width: PrintProfile["paperWidth"]): 58 | 80 | null {
  return printerId.startsWith("bt:") ? 80 : nativePaperWidth(width);
}


export function nativePaperWidth(width: PrintProfile["paperWidth"]): 58 | 80 | null {
  return width === "58mm" ? 58 : width === "80mm" ? 80 : null;
}

export function mergeNativePrinters(first: NativePrinter[], second: NativePrinter[]): NativePrinter[] {
  return [...first, ...second.filter((item) => !first.some((other) => other.id === item.id))];
}

/** Receipt printers the app really detected on this network, plus the ones it cannot print to. */
export async function discoverNativePrinters(): Promise<{ printers: NativePrinter[]; unsupported: string[]; builtInProblem?: BuiltInPrinterProblem }> {
  const payload = await call("printers.discover", { timeoutMs: 8000 }, 25000);
  if (!isRecord(payload) || !Array.isArray(payload["printers"])) throw new NativePrintError("internal_error");
  const others: unknown[] = Array.isArray(payload["unsupported"]) ? payload["unsupported"] : [];
  const builtIn = payload["builtIn"];
  const state = isRecord(builtIn) ? builtIn["state"] : undefined;
  return {
    ...(state === "permission_denied" || state === "bluetooth_off" ? { builtInProblem: state } : {}),
    printers: payload["printers"].flatMap((item: unknown) => parsePrinter(item) ?? []),
    unsupported: others.flatMap((item: unknown) => {
      if (!isRecord(item)) return [];
      const name = text(item["name"]) ?? text(item["address"]);
      const address = text(item["address"]);
      return name ? [address && address !== name ? `${name} (${address})` : name] : [];
    }),
  };
}

/** A printer added by its IP address, after the app really connected to it. */
export async function checkNativeAddress(address: string): Promise<NativePrinter> {
  const payload = await call("printers.manualCheck", { address }, 20000);
  const printer = isRecord(payload) && payload["reachable"] === true ? parsePrinter(payload["printer"]) : null;
  if (!printer) throw new NativePrintError("printer_unreachable");
  return printer;
}

export async function getNativeAssignments(): Promise<NativeAssignments> {
  return parseAssignments(await call("printers.assignments.get", {}, 15000));
}

/** The app keeps the choice on this device, because printer addresses belong to the shop's network. */
export async function setNativeAssignment(destination: PrintDestination, printer: NativePrinter | null, paperWidth: PrintProfile["paperWidth"]): Promise<NativeAssignments> {
  const template = NATIVE_TEMPLATES[destination];
  const payload = printer ? { template, printer: { id: printer.id, name: printer.name }, paperWidth: nativePrinterPaperWidth(printer.id, paperWidth) ?? 80 } : { template, printer: null };
  return parseAssignments(await call("printers.assignments.set", payload, 15000));
}

/** The blank template as plain ASCII rows, so the printer's own fonts are used where the text allows. */
export function buildTemplateBlocks(destination: PrintDestination, profile: PrintProfile, company: Pick<Company, "name">): NativeBlock[] {
  const blocks: NativeBlock[] = [{ type: "text", text: company.name, align: "center", bold: true }];
  if (profile.heading.trim()) blocks.push({ type: "text", text: profile.heading, align: "center", bold: true, size: "tall" });
  blocks.push({ type: "divider" }, { type: "text", text: "Order: -" }, { type: "text", text: "Date: -" }, { type: "text", text: "Table / Takeaway: -" });
  if (destination !== "kitchen") blocks.push({ type: "text", text: "Customer: -" }, { type: "text", text: "Mobile: -" });
  blocks.push({ type: "divider" }, { type: "row", left: "Item", right: destination === "pos" ? "Qty   Amount" : "Qty", bold: true }, { type: "divider" }, { type: "feed", lines: 2 }, { type: "divider" });
  if (destination === "pos") {
    blocks.push({ type: "row", left: "Total", right: "-" }, { type: "row", left: "Discount", right: "-" }, { type: "row", left: "Tax", right: "-" }, { type: "row", left: "Net Total", right: "-", bold: true });
  } else if (destination === "kitchen") {
    blocks.push({ type: "text", text: "Notes: -" });
  } else {
    blocks.push({ type: "text", text: "Delivery address: -" }, { type: "text", text: "Received by: -" }, { type: "text", text: "Signature: __________" });
  }
  if (profile.footer.trim()) blocks.push({ type: "feed", lines: 1 }, { type: "text", text: profile.footer, align: "center" });
  blocks.push({ type: "feed", lines: 1 }, { type: "text", text: "Test print - Not a sale", align: "center" }, { type: "feed", lines: 2 });
  return blocks;
}

/** Send a template straight to its fixed printer. "Sent" means the printer took the data, not that paper came out. */
export async function printNativeTemplate(destination: PrintDestination, profile: PrintProfile, company: Pick<Company, "name" | "logoUrl" | "vatRegistrationNumber" | "vatRegistrationName">, printerId: string): Promise<void> {
  let blocks = buildTemplateBlocks(destination, profile, company);
  if (profile.printQrCode) {
    const text = taxInvoiceQr({ ...company, vatRegistrationNumber: company.vatRegistrationNumber || "300000000000003" }, "2026-01-01T00:00:00Z", 115, 15);
    blocks = placePrintQr<NativeBlock>(blocks, profile, { type: "qr", data: text, size: 6, align: "center" });
    if (profile.qrCodePlace !== "top") blocks.push({ type: "feed", lines: 2 });
  }
  await printNativeBlocks(destination, profile, printerId, blocks, company);
}

/** Sends ready-made blocks to one printer: an explicit Print, or the receipt of a saved sale. */
export async function printNativeBlocks(destination: PrintDestination, profile: PrintProfile, printerId: string, blocks: NativeBlock[], company?: Pick<Company, "logoUrl">): Promise<void> {
  const paperWidth = nativePrinterPaperWidth(printerId, profile.paperWidth);
  if (!paperWidth) throw new NativePrintError("unsupported_paper_width");
  let contentBlocks = blocks;
  const wantsLogo = profile.showLogo && !!company?.logoUrl;
  if ((wantsLogo || blocks.some((block) => block.type === "image")) && !await nativeImagePrintingSupported()) {
    throw new NativePrintError("logo_unsupported");
  }
  if (wantsLogo && company) {
    const logo = await requiredLogoData(profile, company);
    if (logo) contentBlocks = [{ type: "image", data: logo, align: "center", width: paperWidth === 58 ? 128 : 192 }, ...blocks];
  }
  const payload = { template: NATIVE_TEMPLATES[destination], printerId, paperWidth, content: { blocks: contentBlocks } };
  validateNativePrintPayload(payload, contentBlocks);
  await call("printers.print", payload, 30000);
}

export async function openNativeDiagnostics(): Promise<void> {
  await call("app.openDiagnostics", {}, 15000);
}

/** What the app's own customer screen shows; every amount is text already formatted by the POS. */
export interface NativeDisplayLine { label: string; quantity: string; amount: string }
export interface NativeDisplayContent { title: string; message: string; lines: NativeDisplayLine[]; subtotal: string; tax: string; discount: string; total: string; footer: string }

/** Show the current order on the second screen connected to the device. Sent from memory, never stored. */
export async function updateNativeCustomerDisplay(content: NativeDisplayContent): Promise<void> {
  await call("customerDisplay.update", { ...content }, 8000);
}

export async function hideNativeCustomerDisplay(): Promise<void> {
  await call("customerDisplay.hide", {}, 8000);
}
