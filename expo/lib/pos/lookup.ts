// Finding an item by what is typed or scanned: its code, barcode, international code or QR code.
// A copy of src/pos/lookup.ts; change both together.

/** A pharmacy sells by code: its till shows a code box instead of the item list. */
export function isPharmacy(businessType: string | undefined | null): boolean {
  return (businessType ?? "").trim().toLowerCase() === "pharmacy";
}

export interface Findable {
  name: string;
  nameAr?: string;
  code?: string;
  barcode?: string;
  internationalCode?: string;
  qrCode?: string;
}

/** What a scanner sends, without its own marks: the code-type prefix, brackets and separators. */
function plain(text: string): string {
  return text
    .trim()
    .replace(/^\][A-Za-z]\d/, "")
    .replace(/[()\u001d\s]/g, "")
    .toLowerCase();
}

const withoutZeros = (digits: string) => digits.replace(/^0+/, "");

/**
 * The product number inside a pack's QR code. A pack code starts with 01 and the 14-digit product number,
 * followed by that one pack's batch, expiry and serial; two packs of one product share only the number.
 */
export function packNumber(scan: string): string | null {
  const found = /^01(\d{14})/.exec(plain(scan));
  return found?.[1] ? withoutZeros(found[1]) : null;
}

function same(saved: string | undefined, typed: string): boolean {
  const value = plain(saved ?? "");
  if (!value) return false;
  if (value === typed) return true;
  // A number saved without its leading zeros is still the same number.
  return /^\d+$/.test(value) && /^\d+$/.test(typed) && withoutZeros(value) === withoutZeros(typed);
}

export interface Found<T> {
  /** True when a code matched; false when the items were found by name only. */
  byCode: boolean;
  items: T[];
}

/** Longest list shown for one search. */
export const FIND_LIMIT = 50;

/**
 * The items a typed or scanned text finds. A code, barcode, international code or QR code that matches wins;
 * a scanned pack finds its product by the product number inside it; otherwise items are found by name.
 */
export function findItems<T extends Findable>(items: readonly T[], text: string, limit = FIND_LIMIT): Found<T> {
  const typed = plain(text);
  if (!typed) return { byCode: false, items: [] };
  const exact = items.filter(
    (item) => same(item.code, typed) || same(item.barcode, typed) || same(item.internationalCode, typed) || same(item.qrCode, typed),
  );
  if (exact.length > 0) return { byCode: true, items: exact.slice(0, limit) };
  const pack = packNumber(typed);
  if (pack) {
    const ofPack = items.filter(
      (item) =>
        packNumber(item.qrCode ?? "") === pack ||
        same(item.internationalCode, pack) ||
        same(item.barcode, pack),
    );
    if (ofPack.length > 0) return { byCode: true, items: ofPack.slice(0, limit) };
  }
  if (typed.length < 2) return { byCode: false, items: [] };
  const words = text.trim().toLowerCase();
  const byName: T[] = [];
  for (const item of items) {
    if (item.name.toLowerCase().includes(words) || (item.nameAr ?? "").includes(text.trim())) {
      byName.push(item);
      if (byName.length === limit) break;
    }
  }
  return { byCode: false, items: byName };
}

/** The one item to add at once when Enter is pressed or a scan ends; null when a choice is needed. */
export function oneFound<T>(found: Found<T>): T | null {
  return found.byCode && found.items.length === 1 ? (found.items[0] ?? null) : null;
}

/** One scanned pack on an order line: its batch number and expiry date (YYYY-MM-DD), each empty when not read. */
export interface Pack {
  batch: string;
  expiry: string;
}

/** A pack code's date, YYMMDD; day 00 means the month's last day. Null when it is not a date. */
function packDate(digits: string): string | null {
  if (!/^\d{6}$/.test(digits)) return null;
  const year = 2000 + Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  let day = Number(digits.slice(4, 6));
  if (month < 1 || month > 12 || day > 31) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day === 0) day = last;
  if (day > last) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

type Parts = { batch?: string; expiry?: string };

/**
 * Reads the parts after the product number: 10 batch, 17 expiry, 21 serial, 11 made on, 15 best before.
 * Batch and serial have no fixed length. A scanner marks their end with a separator; a code typed or saved
 * without one is split at the shortest batch or serial that lets the rest still read as a whole.
 */
function readParts(rest: string, parts: Parts): Parts | null {
  if (rest === "") return parts;
  if (rest.startsWith("\u001d")) return readParts(rest.slice(1), parts);
  const kind = rest.slice(0, 2);
  const body = rest.slice(2);
  if (kind === "17" || kind === "11" || kind === "15") {
    const date = packDate(body.slice(0, 6));
    if (!date) return null;
    return readParts(body.slice(6), kind === "17" ? { ...parts, expiry: date } : parts);
  }
  if (kind === "10" || kind === "21") {
    const keep = (value: string): Parts => (kind === "10" ? { ...parts, batch: value } : parts);
    const mark = body.indexOf("\u001d");
    if (mark >= 0) return mark === 0 ? null : readParts(body.slice(mark + 1), keep(body.slice(0, mark)));
    for (let length = 1; length <= Math.min(20, body.length); length += 1) {
      const read = readParts(body.slice(length), keep(body.slice(0, length)));
      if (read) return read;
    }
  }
  return null;
}

/** The batch and expiry a scanned pack carries; null when the text is not a pack code or carries neither. */
export function packDetails(scan: string): Pack | null {
  const text = scan
    .trim()
    .replace(/^\][A-Za-z]\d/, "")
    .replace(/[()\s]/g, "");
  if (!/^01\d{14}/.test(text)) return null;
  const parts = readParts(text.slice(16), {});
  if (!parts || (!parts.batch && !parts.expiry)) return null;
  return { batch: parts.batch ?? "", expiry: parts.expiry ?? "" };
}

/** True when the pack's expiry date has passed on `today` (YYYY-MM-DD). */
export function packExpired(pack: Pack, today: string): boolean {
  return pack.expiry !== "" && pack.expiry < today;
}

/** A pack as shown on an order line: "Batch xc0141 · Exp 03/2022". */
export function packLabel(pack: Pack): string {
  const [year, month] = pack.expiry.split("-");
  return [pack.batch ? `Batch ${pack.batch}` : "", pack.expiry ? `Exp ${month}/${year}` : ""].filter(Boolean).join(" · ");
}

/** Most packs kept on one line, and the longest batch number kept. */
export const PACKS_MAX = 200;
export const BATCH_MAX = 40;

/** Packs as safe to save: only well-formed ones, never more than the line's quantity. */
export function cleanPacks(value: unknown, quantity: number): Pack[] {
  if (!Array.isArray(value)) return [];
  const packs: Pack[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const { batch, expiry } = item as { batch?: unknown; expiry?: unknown };
    const date = typeof expiry === "string" && /^\d{4}-\d{2}-\d{2}$/.test(expiry) ? expiry : "";
    const number = typeof batch === "string" ? batch.trim().slice(0, BATCH_MAX) : "";
    if (number || date) packs.push({ batch: number, expiry: date });
  }
  return packs.slice(0, Math.max(0, Math.min(PACKS_MAX, Math.floor(quantity))));
}

/** A line at a new quantity; it never keeps more scanned packs than pieces. */
export function withQuantity<T extends { quantity: number; packs?: Pack[] }>(line: T, quantity: number): T {
  const { packs, ...rest } = line;
  const kept = (packs ?? []).slice(0, Math.max(0, Math.floor(quantity)));
  return { ...rest, quantity, ...(kept.length > 0 ? { packs: kept } : {}) } as T;
}
