import type { PrintDestination, PrintingSettings } from "@/integrations/beanz/types";

export const PRINT_DESTINATIONS: { key: PrintDestination; printer: string; template: string }[] = [
  { key: "pos", printer: "POS Printer", template: "POS Receipt" },
  { key: "kitchen", printer: "Kitchen Printer", template: "Kitchen Order" },
  { key: "delivery", printer: "Delivery Printer", template: "Delivery Note" },
];

export const DEFAULT_PRINTING: PrintingSettings = {
  pos: { printerName: "", paperWidth: "80mm", heading: "POS Receipt", footer: "Thank you for your visit", showLogo: true, printPreview: false, printQrCode: false, qrCodePlace: "bottom" },
  kitchen: { printerName: "", paperWidth: "80mm", heading: "Kitchen Order", footer: "", showLogo: false, printPreview: false, printQrCode: false, qrCodePlace: "bottom" },
  delivery: { printerName: "", paperWidth: "A4", heading: "Delivery Note", footer: "", showLogo: true, printPreview: false, printQrCode: false, qrCodePlace: "bottom" },
};

/**
 * Whether a printout is in use at the branch. Kitchen and Delivery can be switched off in Settings;
 * the POS receipt is always on. Copied as `templateOn` in expo/lib/pos/escpos.ts.
 */
export function printoutOn(destination: PrintDestination, printing: PrintingSettings | undefined): boolean {
  return destination === "pos" || (printing ?? DEFAULT_PRINTING)[destination].enabled !== false;
}

/** The printouts Settings can switch off. */
export const SWITCHABLE_PRINTOUTS = ["kitchen", "delivery"] as const satisfies readonly PrintDestination[];

/** Copy each profile so draft edits and returned sample settings never share nested objects. */
export function copyPrinting(value: PrintingSettings = DEFAULT_PRINTING): PrintingSettings {
  return { pos: { ...value.pos }, kitchen: { ...value.kitchen }, delivery: { ...value.delivery } };
}

/** Open only a printer's HTTP(S) page, never script URLs or embedded credentials. */
export function printerWebUrl(address: string): string | null {
  const text = address.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(text.includes("://") ? text : `http://${text}`);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}