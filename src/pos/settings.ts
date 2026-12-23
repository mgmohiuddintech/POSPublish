import type {
  AdsRun,
  AdsSide,
  AdsSize,
  CurrencyCode,
  DisplayLayout,
  BranchAppearance,
  KeyboardMode,
  MenuView,
  PrintProfile,
  PrintingSettings,
  SystemSettings,
} from "@/integrations/beanz/types";
import { BRANCH_PAYMENT_METHODS } from "@/pos/checkout";
import { DEFAULT_PRINTING } from "@/pos/printing";

export const CURRENCIES: { code: CurrencyCode; label: string }[] = [
  { code: "SAR", label: "Saudi Riyal" },
  { code: "USD", label: "US Dollar" },
  { code: "INR", label: "Indian Rupee" },
];

export const MENU_VIEWS: { value: MenuView; label: string; hint: string }[] = [
  {
    value: "groups",
    label: "View groups as cards first",
    hint: "The cashier screen opens on the groups. Tap a group to see its items, then Back.",
  },
  {
    value: "items",
    label: "View items first",
    hint: "The cashier screen opens on all items, with the groups as buttons on top.",
  },
];

/** Used until a branch's settings are loaded, and for a branch that has saved none. */
export const DEFAULT_SETTINGS: SystemSettings = {
  sellNegativeStock: false,
  menuView: "groups",
  currency: "SAR",
  displayLayout: "compact",
  cardsPerRow: 4,
  keyboard: "device",
  enabledPaymentMethods: BRANCH_PAYMENT_METHODS.map((method) => method.value),
  taxPercent: 15,
  taxIncludedInPrices: true,
};

export const ADS_LINK_MAX = 300;

/**
 * The branch's ads page for the customer display: a secure (https) web address, or "" for none.
 * Anything else is no link, so the display never opens an address it should not.
 */
export function adsLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (text === "" || text.length > ADS_LINK_MAX) return "";
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.hostname.includes(".") ? url.toString() : "";
  } catch {
    return "";
  }
}

export const ADS_SIZES: { value: AdsSize; label: string; hint: string }[] = [
  { value: "full", label: "Full screen", hint: "The ads fill the whole customer display." },
  { value: "half", label: "Half screen", hint: "The ads take half of the customer display; the order has the other half." },
];

export const ADS_RUNS: { value: AdsRun; label: string; hint: string }[] = [
  { value: "idle", label: "Run when idle", hint: "The ads show only while no order is open. An open order takes the whole display." },
  { value: "always", label: "Run always", hint: "The ads keep running on half of the display while an order is open." },
];

export const ADS_SIDES: { value: AdsSide; label: string }[] = [
  { value: "left", label: "Ads on the left" },
  { value: "right", label: "Ads on the right" },
];

export type AdsOptions = {
  adsSize?: AdsSize | undefined;
  adsRun?: AdsRun | undefined;
  adsSide?: AdsSide | undefined;
  adsWaitSeconds?: number | undefined;
  thankYou?: boolean | undefined;
};

/** The waits offered before the ads come back after an order ends, in seconds. */
export const ADS_WAITS = [0, 5, 10, 15, 30, 60] as const;

/** One of the offered waits; anything else is no wait. */
export function adsWait(value: unknown): number {
  return ADS_WAITS.find((seconds) => seconds === value) ?? 0;
}

export const THANK_YOU_SECONDS = 5;
/** What the customer display shows after an order ends: the thank-you for a sale, or a pause before the ads. */
export type AfterOrder = "thanks" | "rest";

/** How long that stays: the thank-you at least THANK_YOU_SECONDS, a pause as long as the branch's wait. */
export function afterOrderSeconds(state: AfterOrder, wait: number): number {
  return state === "thanks" ? Math.max(adsWait(wait), THANK_YOU_SECONDS) : adsWait(wait);
}
/** "full": only the ads show. "half": the ads and the order share the display. "hidden": only the order shows. */
export type AdsPlacement = "full" | "half" | "hidden";

/**
 * Where the branch's ads go on the customer display. An open order is always visible, so ads that
 * run always move to half of the display while it has items. `hasItems` is also true during the
 * thank-you and the wait after an order. Copied in expo/lib/pos/customer-screen.ts.
 */
export function adsPlacement(options: AdsOptions | undefined, hasItems: boolean): AdsPlacement {
  if (hasItems) return options?.adsRun === "always" ? "half" : "hidden";
  return options?.adsSize === "half" ? "half" : "full";
}

export const TAX_PERCENT_MAX = 100;

/** A tax rate from 0 to 100 with at most two decimals, or null when it is not one. */
export function parseTaxPercent(value: unknown): number | null {
  const number = typeof value === "string" ? (value.trim() === "" ? NaN : Number(value)) : value;
  if (typeof number !== "number" || !Number.isFinite(number) || number < 0 || number > TAX_PERCENT_MAX) return null;
  return Math.round(number * 100) / 100;
}

/** The customer display's item columns; `columns` is the heading row shown as the preview. */
export const DISPLAY_LAYOUTS: { value: DisplayLayout; label: string; columns: string[] }[] = [
  { value: "item_qty_price", label: "Quantity in the middle", columns: ["Item", "Qty", "Price"] },
  { value: "item_unit_qty_price", label: "With unit price", columns: ["Item", "Unit Price", "Qty", "Price"] },
  { value: "compact", label: "Quantity under the item", columns: ["Item · Qty × Unit Price", "Price"] },
];

export const CARDS_PER_ROW_OPTIONS = [2, 3, 4, 5, 6] as const;

/** A whole number of cards per row within the offered range; anything else falls back to the default. */
export function clampCardsPerRow(value: number): number {
  if (!Number.isInteger(value)) return DEFAULT_SETTINGS.cardsPerRow;
  return Math.min(6, Math.max(2, value));
}

export const KEYBOARD_MODES: { value: KeyboardMode; label: string; hint: string }[] = [
  { value: "device", label: "Keyboard", hint: "Type with the keyboard attached to this device, or the device's own." },
  {
    value: "touch",
    label: "Touch keyboard",
    hint: "An on-screen keyboard appears for the search box and Customer Details.",
  },
];

export const APPEARANCES: { value: BranchAppearance; label: string; hint: string }[] = [
  { value: "system", label: "Same as the system", hint: "Follows the theme chosen for the whole system." },
  { value: "light", label: "Light", hint: "Bright screens at this branch." },
  { value: "dark", label: "Dark", hint: "Dark screens at this branch." },
];

/** The theme a screen shows: the open branch's own choice, otherwise the system's theme. */
export function shownTheme(systemTheme: "light" | "dark", appearance: BranchAppearance | undefined): "light" | "dark" {
  return appearance === "light" || appearance === "dark" ? appearance : systemTheme;
}

/** An amount with its currency, such as "SAR 12.50". The number itself is never converted. */
export function formatMoney(value: number, currency: CurrencyCode): string {
  return `${currency} ${value.toFixed(2)}`;
}

/** How many item pictures a group card shows. */
export const GROUP_IMAGE_COUNT = 4;

export interface MenuGroup {
  name: string;
  itemCount: number;
  /** Pictures of the group's first items, at most GROUP_IMAGE_COUNT. */
  imageUrls: string[];
}

/** The groups of a menu in menu order, each with its item count and pictures of its first items. */
export function menuGroups(
  products: readonly { category: string; imageUrl?: string }[],
): MenuGroup[] {
  const groups = new Map<string, MenuGroup>();
  for (const product of products) {
    let group = groups.get(product.category);
    if (!group) {
      group = { name: product.category, itemCount: 0, imageUrls: [] };
      groups.set(product.category, group);
    }
    group.itemCount += 1;
    if (product.imageUrl && group.imageUrls.length < GROUP_IMAGE_COUNT) {
      group.imageUrls.push(product.imageUrl);
    }
  }
  return [...groups.values()];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((item) => item === value) ?? fallback;
}

const text = (value: unknown, fallback: string, max: number) =>
  typeof value === "string" ? value.slice(0, max) : fallback;

function normalizeProfile(value: unknown, fallback: PrintProfile, switchable = false): PrintProfile {
  const raw = isRecord(value) ? value : {};
  const mode = raw["mode"];
  const address = raw["printerAddress"];
  const preview = raw["printPreview"];
  return {
    printerName: text(raw["printerName"], fallback.printerName, 200),
    paperWidth: oneOf(raw["paperWidth"], ["58mm", "80mm", "A4"] as const, fallback.paperWidth),
    heading: text(raw["heading"], fallback.heading, 500),
    footer: text(raw["footer"], fallback.footer, 500),
    showLogo: typeof raw["showLogo"] === "boolean" ? raw["showLogo"] : fallback.showLogo,
    ...(mode === "direct" || mode === "web" ? { mode } : {}),
    ...(typeof address === "string" ? { printerAddress: address.slice(0, 300) } : {}),
    ...(typeof preview === "boolean" ? { printPreview: preview } : {}),
    ...(raw["printArabic"] === true ? { printArabic: true } : {}),
    printQrCode: raw["printQrCode"] === true,
    qrCodePlace: oneOf(raw["qrCodePlace"], ["top", "bottom"] as const, "bottom"),
    // Only Kitchen and Delivery can be switched off; a record without the choice has them on.
    ...(switchable && raw["enabled"] === false ? { enabled: false } : {}),
  };
}

/**
 * Settings as the app can trust them: every known field with a valid value, defaults for
 * anything missing or unknown, and nothing else. Used wherever settings are saved or loaded.
 */
export function normalizeSettings(value: unknown): SystemSettings {
  const raw = isRecord(value) ? value : {};
  const printingRaw = raw["printing"];
  const printing: PrintingSettings | null = isRecord(printingRaw)
    ? {
        pos: normalizeProfile(printingRaw["pos"], DEFAULT_PRINTING.pos),
        kitchen: normalizeProfile(printingRaw["kitchen"], DEFAULT_PRINTING.kitchen, true),
        delivery: normalizeProfile(printingRaw["delivery"], DEFAULT_PRINTING.delivery, true),
      }
    : null;
  const cards = raw["cardsPerRow"];
  const savedMethods = raw["enabledPaymentMethods"];
  const enabledPaymentMethods = Array.isArray(savedMethods)
    ? BRANCH_PAYMENT_METHODS.map((method) => method.value).filter((method) => savedMethods.includes(method))
    : DEFAULT_SETTINGS.enabledPaymentMethods;
  return {
    sellNegativeStock:
      typeof raw["sellNegativeStock"] === "boolean"
        ? raw["sellNegativeStock"]
        : DEFAULT_SETTINGS.sellNegativeStock,
    menuView: oneOf(raw["menuView"], ["groups", "items"] as const, DEFAULT_SETTINGS.menuView),
    currency: oneOf(raw["currency"], ["SAR", "USD", "INR"] as const, DEFAULT_SETTINGS.currency),
    displayLayout: oneOf(
      raw["displayLayout"],
      ["item_qty_price", "item_unit_qty_price", "compact"] as const,
      DEFAULT_SETTINGS.displayLayout,
    ),
    cardsPerRow:
      typeof cards === "number" ? clampCardsPerRow(cards) : DEFAULT_SETTINGS.cardsPerRow,
    keyboard: oneOf(raw["keyboard"], ["device", "touch"] as const, DEFAULT_SETTINGS.keyboard),
    enabledPaymentMethods,
    taxPercent:
      (typeof raw["taxPercent"] === "number" ? parseTaxPercent(raw["taxPercent"]) : null) ??
      DEFAULT_SETTINGS.taxPercent,
    taxIncludedInPrices:
      typeof raw["taxIncludedInPrices"] === "boolean"
        ? raw["taxIncludedInPrices"]
        : DEFAULT_SETTINGS.taxIncludedInPrices,
    ...(printing ? { printing } : {}),
    ...(raw["checkoutPrintMode"] === "direct" || raw["checkoutPrintMode"] === "slip"
      ? { checkoutPrintMode: raw["checkoutPrintMode"] } : {}),
    ...(typeof raw["cashNoteButtons"] === "boolean" ? { cashNoteButtons: raw["cashNoteButtons"] } : {}),
    ...(adsLink(raw["adsUrl"]) ? { adsUrl: adsLink(raw["adsUrl"]) } : {}),
    ...(raw["adsSize"] === "half" ? { adsSize: "half" as const } : {}),
    ...(raw["adsRun"] === "always" ? { adsRun: "always" as const } : {}),
    ...(raw["adsSide"] === "right" ? { adsSide: "right" as const } : {}),
    ...(raw["adsOff"] === true ? { adsOff: true } : {}),
    ...(adsWait(raw["adsWaitSeconds"]) > 0 ? { adsWaitSeconds: adsWait(raw["adsWaitSeconds"]) } : {}),
    ...(raw["thankYou"] === true ? { thankYou: true } : {}),
    ...(raw["appearance"] === "light" || raw["appearance"] === "dark" ? { appearance: raw["appearance"] } : {}),
  };
}
