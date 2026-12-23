// Turns receipt blocks into the bytes a standard receipt printer (ESC/POS) understands, for printers reached over
// the network or Bluetooth. Pure, so the layout is tested without a printer.
import type { PrintBlock } from "./receipt";

export type Paper = 58 | 80;
/** Characters that fit across the paper in the printer's normal letter size. */
export const paperColumns = (paper: Paper) => (paper === 58 ? 32 : 48);

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;
const AMOUNT_WIDTH = 9;
const QUANTITY_WIDTH = 3;

/** Receipt printers print plain Latin letters reliably; anything else becomes "?" rather than a random symbol. */
function letters(text: string): number[] {
  return Array.from(text, (letter) => {
    const code = letter.codePointAt(0) ?? 63;
    return code >= 32 && code < 127 ? code : 63;
  });
}

/** Breaks text into lines no wider than `width`, at spaces where it can. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    while (rest.length > width) {
      if (line) {
        lines.push(line);
        line = "";
      }
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (!line) line = rest;
    else if (line.length + 1 + rest.length <= width) line += ` ${rest}`;
    else {
      lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** The printed lines of one block, each exactly as wide as the paper or shorter. */
export function blockLines(block: PrintBlock, columns: number): string[] {
  if (block.kind === "text") return wrap(block.text, columns);
  if (block.kind === "rule") return ["-".repeat(columns)];
  if (block.kind === "feed" || block.kind === "qr" || block.kind === "logo") return [];
  if (block.kind === "space") return [""];
  if (block.kind === "row") {
    // A value too long to share the line with its label goes on the line below, at the right.
    if (block.left.length + 1 + block.right.length <= columns) return [block.left + block.right.padStart(columns - block.left.length)];
    return [...wrap(block.left, columns), ...wrap(block.right, columns).map((line) => line.padStart(columns))];
  }
  const nameWidth = columns - QUANTITY_WIDTH - AMOUNT_WIDTH - 1;
  const names = wrap(block.name, nameWidth);
  return names.map((name, index) =>
    index === 0
      ? block.quantity.padEnd(QUANTITY_WIDTH).slice(0, QUANTITY_WIDTH) + name.padEnd(nameWidth) + block.amount.padStart(AMOUNT_WIDTH + 1)
      : " ".repeat(QUANTITY_WIDTH) + name,
  );
}

/** A picture as the printer's dots: one bit per dot, each row padded to whole bytes, a set bit prints black. */
export interface PrintImage {
  width: number;
  height: number;
  bits: Uint8Array;
}

/** True for text a receipt printer cannot print with its own letters, such as Arabic. */
export const beyondLatin = (text: string) => /[^\u0020-\u007e]/.test(text);

/**
 * A block that must be drawn as a picture because it carries such text: what goes at the left and at the right,
 * and how it is set. Null for a block the printer prints by itself.
 */
export function pictureLine(block: PrintBlock): { left: string; right: string; center: boolean; bold: boolean; size: number } | null {
  if (block.kind === "text") return beyondLatin(block.text) ? { left: block.text, right: "", center: block.align === "center", bold: Boolean(block.bold), size: block.large ? 34 : 24 } : null;
  if (block.kind === "row") return beyondLatin(block.left + block.right) ? { left: block.left, right: block.right, center: false, bold: Boolean(block.bold), size: 24 } : null;
  if (block.kind === "item") return beyondLatin(block.name) ? { left: `${block.quantity}  ${block.name}`, right: block.amount, center: false, bold: false, size: 24 } : null;
  return null;
}

/** How many printer dots fit across the paper. */
export const paperDots = (paper: Paper) => (paper === 58 ? 384 : 576);

/**
 * Two column widths in printer dots that together fill the paper, the left one taking `share` of it. A till's
 * built-in printer reads widths either as dots or as shares of the paper; widths that add up to the paper mean
 * the same either way, so a column is never a few dots wide.
 */
export function columnDots(paper: Paper, share: number): [number, number] {
  const left = Math.round(paperDots(paper) * share);
  return [left, paperDots(paper) - left];
}

/** How wide the logo prints, in printer dots: about two fifths of the paper, as on the website's receipt. */
export const logoDots = (paper: Paper) => (paper === 58 ? 176 : 240);

/**
 * Turns a picture's pixels (red, green, blue, alpha for each) into printer dots. See-through parts are white
 * paper, and anything darker than mid grey prints black.
 */
export function rasterOf(rgba: Uint8Array, width: number, height: number): PrintImage {
  const rowBytes = Math.ceil(width / 8);
  const bits = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const alpha = (rgba[at + 3] ?? 255) / 255;
      const light = 0.299 * (rgba[at] ?? 255) + 0.587 * (rgba[at + 1] ?? 255) + 0.114 * (rgba[at + 2] ?? 255);
      if (light * alpha + 255 * (1 - alpha) < 160) bits[y * rowBytes + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return { width: rowBytes * 8, height, bits };
}

/** The dots as a black and white BMP picture, the form an iMin till's printer takes. */
export function bmpBytes(image: PrintImage): Uint8Array {
  const rowBytes = image.width / 8;
  const stride = Math.ceil(rowBytes / 4) * 4;
  const start = 14 + 40 + 8;
  const out = new Uint8Array(start + stride * image.height);
  const view = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  view.setUint32(2, out.length, true);
  view.setUint32(10, start, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, image.width, true);
  view.setInt32(22, image.height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 1, true);
  view.setUint32(34, stride * image.height, true);
  view.setUint32(46, 2, true);
  // Colour 0 is white paper, colour 1 is black, so the dots are used as they are.
  out.set([255, 255, 255, 0, 0, 0, 0, 0], 54);
  // A BMP keeps its rows from the bottom up.
  for (let y = 0; y < image.height; y += 1) out.set(image.bits.subarray(y * rowBytes, (y + 1) * rowBytes), start + (image.height - 1 - y) * stride);
  return out;
}

/** Base64 text back to bytes. */
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let at = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const [a, b, c, d] = [0, 1, 2, 3].map((step) => B64.indexOf(clean.charAt(i + step)));
    if (at < out.length) out[at++] = ((a ?? 0) << 2) | ((b ?? 0) >> 4);
    if ((c ?? -1) >= 0 && at < out.length) out[at++] = (((b ?? 0) & 15) << 4) | ((c ?? 0) >> 2);
    if ((d ?? -1) >= 0 && at < out.length) out[at++] = (((c ?? 0) & 3) << 6) | (d ?? 0);
  }
  return out.subarray(0, at);
}

/**
 * The whole print job: start the printer fresh, print each block, then feed and cut at the end. `logo` is the
 * company's logo as dots; without it the logo block prints nothing. `pictures` are the lines drawn as dots (Arabic),
 * by their place among the blocks; such a line prints as its picture instead of as letters.
 */
export function escposBytes(blocks: PrintBlock[], paper: Paper, logo: PrintImage | null = null, pictures: Map<number, PrintImage> = new Map()): Uint8Array {
  const columns = paperColumns(paper);
  const out: number[] = [ESC, 0x40];
  for (const [index, block] of blocks.entries()) {
    const picture = pictures.get(index);
    if (picture) {
      const rowBytes = picture.width / 8;
      out.push(ESC, 0x61, 0, GS, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, picture.height & 0xff, picture.height >> 8);
      for (const byte of picture.bits) out.push(byte);
      continue;
    }
    if (block.kind === "feed") {
      // Feed past the tear bar, then cut; a printer without a cutter ignores the cut.
      out.push(ESC, 0x64, 4, GS, 0x56, 66, 0);
      continue;
    }
    if (block.kind === "logo") {
      if (!logo) continue;
      // Centred, as one picture of dots, then a small gap before the company's name.
      const rowBytes = logo.width / 8;
      out.push(ESC, 0x61, 1, GS, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, logo.height & 0xff, logo.height >> 8);
      for (const byte of logo.bits) out.push(byte);
      out.push(LF);
      continue;
    }
    if (block.kind === "qr") {
      // Centre it, pick the usual QR model, a dot size that fits the paper and medium error correction, load the
      // text, then print it.
      const data = letters(block.data);
      const length = data.length + 3;
      out.push(ESC, 0x61, 1);
      out.push(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0);
      out.push(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, paper === 58 ? 4 : 6);
      out.push(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31);
      out.push(GS, 0x28, 0x6b, length & 0xff, length >> 8, 0x31, 0x50, 0x30, ...data);
      out.push(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30, LF);
      continue;
    }
    const centered = block.kind === "text" && block.align === "center";
    const bold = (block.kind === "text" || block.kind === "row") && Boolean(block.bold);
    const large = block.kind === "text" && Boolean(block.large);
    out.push(ESC, 0x61, centered ? 1 : 0, ESC, 0x45, bold ? 1 : 0, GS, 0x21, large ? 0x01 : 0x00);
    for (const line of blockLines(block, columns)) out.push(...letters(line), LF);
  }
  out.push(ESC, 0x61, 0, ESC, 0x45, 0, GS, 0x21, 0);
  return Uint8Array.from(out);
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Bytes as base64 text, the form the Bluetooth printer software takes. */
export function toBase64(bytes: Uint8Array): string {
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

/** Which printer this device prints on. Kept on the device, because the printer belongs to the device. */
export type PrinterChoice =
  | { kind: "none" }
  /** `paper` is the width of the till's own paper roll; 80 mm unless set. */
  | { kind: "builtin"; paper?: Paper }
  | { kind: "network"; host: string; port: number; paper: Paper }
  | { kind: "bluetooth"; address: string; name: string; paper: Paper };

export const DEFAULT_PORT = 9100;

/** Reads "192.168.1.50" or "192.168.1.50:9100" as a network printer's address, or null when it is not one. */
export function parsePrinterAddress(text: string): { host: string; port: number } | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/.exec(text.trim());
  if (!match) return null;
  const parts = match.slice(1, 5).map(Number);
  if (parts.some((part) => part > 255) || parts[0] === 0) return null;
  const port = match[5] === undefined ? DEFAULT_PORT : Number(match[5]);
  if (port < 1 || port > 65535) return null;
  return { host: parts.join("."), port };
}

/** A saved choice read back from the device; anything unreadable counts as no choice. */
export function readChoice(saved: string | null): PrinterChoice | null {
  if (!saved) return null;
  try {
    const value = JSON.parse(saved) as Record<string, unknown>;
    const paper: Paper = value.paper === 58 ? 58 : 80;
    if (value.kind === "none") return { kind: "none" };
    if (value.kind === "builtin") return value.paper === 58 ? { kind: "builtin", paper: 58 } : { kind: "builtin" };
    if (value.kind === "network" && typeof value.host === "string") {
      const address = parsePrinterAddress(`${value.host}:${typeof value.port === "number" ? value.port : DEFAULT_PORT}`);
      return address ? { kind: "network", ...address, paper } : null;
    }
    if (value.kind === "bluetooth" && typeof value.address === "string" && value.address) {
      return { kind: "bluetooth", address: value.address, name: typeof value.name === "string" ? value.name : value.address, paper };
    }
  } catch {
    // Falls through: an unreadable choice is no choice.
  }
  return null;
}

/** The three printouts; each has its own printer on a device. */
export type Template = "receipt" | "kitchen" | "delivery";
/** `destination` is the name the branch's print template is saved under, shared with the website. */
export const TEMPLATES: { id: Template; label: string; destination: "pos" | "kitchen" | "delivery" }[] = [
  { id: "receipt", label: "POS Receipt", destination: "pos" },
  { id: "kitchen", label: "Kitchen", destination: "kitchen" },
  { id: "delivery", label: "Delivery", destination: "delivery" },
];

/**
 * Whether a printout is in use at the branch. Kitchen and Delivery can be switched off in Settings; the POS
 * receipt is always on. A copy of `printoutOn` in src/pos/printing.ts.
 */
export function templateOn(template: Template, printing: { kitchen: { enabled: boolean }; delivery: { enabled: boolean } }): boolean {
  return template === "receipt" || printing[template].enabled;
}

/** A printer that can be picked for a template. */
export type ListedPrinter = Exclude<PrinterChoice, { kind: "none" }>;
/** What a device remembers about printing: the printers found or added on it, and the printer of each template. */
export interface PrinterSetup {
  /** Printers the last Find printers turned up. */
  found: ListedPrinter[];
  /** Network printers added by typing their address. */
  added: ListedPrinter[];
  templates: Record<Template, PrinterChoice>;
}
export const NO_SETUP: PrinterSetup = { found: [], added: [], templates: { receipt: { kind: "none" }, kitchen: { kind: "none" }, delivery: { kind: "none" } } };

/** One text per physical printer, so the same printer is never listed twice. */
export function printerKey(choice: PrinterChoice): string {
  if (choice.kind === "network") return `network:${choice.host}:${choice.port}`;
  if (choice.kind === "bluetooth") return `bluetooth:${choice.address}`;
  return choice.kind;
}

/** The printers a template's dropdown offers: found and added ones, plus the template's own printer if neither lists it. */
export function listedPrinters(setup: PrinterSetup, builtIn: boolean): ListedPrinter[] {
  const all: ListedPrinter[] = [...(builtIn ? [{ kind: "builtin" as const }] : []), ...setup.found, ...setup.added];
  for (const { id } of TEMPLATES) {
    const picked = setup.templates[id];
    if (picked.kind !== "none") all.push(picked);
  }
  const seen = new Set<string>();
  return all.filter((item) => {
    const key = printerKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function readList(value: unknown): ListedPrinter[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const choice = readChoice(JSON.stringify(item));
    return choice && choice.kind !== "none" ? [choice] : [];
  });
}

/** The saved setup read back from the device. `earlier` is the single printer an older copy of the app kept. */
export function readSetup(saved: string | null, earlier: string | null = null): PrinterSetup {
  const first = readChoice(earlier);
  const setup: PrinterSetup = { found: [], added: [], templates: { ...NO_SETUP.templates, ...(first ? { receipt: first } : {}) } };
  if (!saved) return setup;
  try {
    const value = JSON.parse(saved) as { found?: unknown; added?: unknown; templates?: Record<string, unknown> };
    setup.found = readList(value.found);
    setup.added = readList(value.added);
    for (const { id } of TEMPLATES) {
      const choice = readChoice(JSON.stringify(value.templates?.[id] ?? null));
      if (choice) setup.templates[id] = choice;
    }
  } catch {
    // An unreadable setup is an empty one.
  }
  return setup;
}

/**
 * The other addresses on this device's own network, where a printer could be. Only private shop networks are
 * searched (10.x, 172.16-31.x, 192.168.x); anything else gives none.
 */
export function networkNeighbours(ip: string): string[] {
  const own = parsePrinterAddress(ip);
  if (!own) return [];
  const [a, b, c, d] = own.host.split(".").map(Number) as [number, number, number, number];
  const shop = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  if (!shop) return [];
  const hosts: string[] = [];
  for (let last = 1; last <= 254; last += 1) if (last !== d) hosts.push(`${a}.${b}.${c}.${last}`);
  return hosts;
}
