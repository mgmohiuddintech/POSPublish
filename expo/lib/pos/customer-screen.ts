// What the till's second, customer-facing screen shows: the open order as ready-made text. The screen itself
// only draws these words; every amount comes from the same totals the cashier sees.
import { formatMoney, type orderTotals } from "./money";
import type { AdsRun, AdsSide, AdsSize, DisplayLayout, OrderDraft } from "./types";

type Totals = ReturnType<typeof orderTotals>;

/** The discount rows under Total: every offer as one Offer amount, then the picked and the customer discount. */
export function discountRows(order: Pick<OrderDraft, "discount">, totals: Totals): { name: string; amount: number }[] {
  const offerTotal = Math.round(totals.offers.reduce((sum, offer) => sum + offer.amount, 0) * 100) / 100;
  return [
    ...(offerTotal > 0 ? [{ name: "Offer", amount: offerTotal }] : []),
    ...(order.discount && totals.manualDiscount > 0 ? [{ name: order.discount.name, amount: totals.manualDiscount }] : []),
    ...(totals.customerDiscount > 0 ? [{ name: "Customer discount", amount: totals.customerDiscount }] : []),
  ];
}

/**
 * How far down the cashier's order list is scrolled, from 0 (top) to 1 (bottom); 1 when everything fits.
 * The customer screen cannot be touched, so it follows this. A copy of src/pos/order-scroll.ts.
 */
export function scrollShare(offset: number, content: number, viewport: number): number {
  const range = content - viewport;
  if (!(range > 0) || !Number.isFinite(offset)) return 1;
  return Math.min(1, Math.max(0, offset / range));
}

export const ADS_LINK_MAX = 300;

/**
 * The branch's ads page for the customer screen: a secure (https) web address, or "" for none. A copy of the
 * website's rule in src/pos/settings.ts; change both together.
 */
export function adsLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (text === "" || text.length > ADS_LINK_MAX) return "";
  const match = /^https:\/\/([^\/?#\s]+)([\/?#]\S*)?$/.exec(text);
  return match && match[1]!.includes(".") ? text : "";
}

export type AdsOptions = { adsSize?: AdsSize | undefined; adsRun?: AdsRun | undefined; adsSide?: AdsSide | undefined };

// The next three are copies of src/pos/settings.ts; change both together.
/** The waits offered before the ads come back after an order ends, in seconds. */
export const ADS_WAITS = [0, 5, 10, 15, 30, 60] as const;

/** One of the offered waits; anything else is no wait. */
export function adsWait(value: unknown): number {
  return ADS_WAITS.find((seconds) => seconds === value) ?? 0;
}

export const THANK_YOU_SECONDS = 5;
/** What the customer screen shows after an order ends: the thank-you for a sale, or a pause before the ads. */
export type AfterOrder = "thanks" | "rest";

/** How long that stays: the thank-you at least THANK_YOU_SECONDS, a pause as long as the branch's wait. */
export function afterOrderSeconds(state: AfterOrder, wait: number): number {
  return state === "thanks" ? Math.max(adsWait(wait), THANK_YOU_SECONDS) : adsWait(wait);
}
/** "full": only the ads show. "half": the ads and the order share the screen. "hidden": only the order shows. */
export type AdsPlacement = "full" | "half" | "hidden";

/**
 * Where the branch's ads go on the customer screen. An open order is always visible, so ads that run always
 * move to half of the screen while it has items. A copy of src/pos/settings.ts; change both together.
 */
export function adsPlacement(options: AdsOptions | undefined, hasItems: boolean): AdsPlacement {
  if (hasItems) return options?.adsRun === "always" ? "half" : "hidden";
  return options?.adsSize === "half" ? "half" : "full";
}

export interface CustomerScreenView {
  title: string;
  subtitle: string;
  /** A picture file saved on the device, or "" for none. */
  logo: string;
  welcome: string;
  welcomeNote: string;
  columns: [string, string, string];
  /** The heading of a unit price column between the item and its quantity, or "" for no such column. */
  unitColumn: string;
  /** `detail` is the small line under the name; `unit` fills the unit price column when there is one. */
  lines: { name: string; detail: string; unit: string; offer: string; quantity: string; amount: string }[];
  totals: { label: string; value: string; strong: boolean }[];
  /** The branch's ads page: the screen shows it while the order has no lines, and keeps it loaded behind an order. */
  ads: string;
  /** Where the ads go right now, and their side when they share the screen with the order. */
  adsPlace: AdsPlacement;
  adsSide: AdsSide;
}

export function customerScreenView(input: {
  companyName: string;
  branchName: string;
  logo?: string | undefined;
  order: Pick<OrderDraft, "lines" | "discount">;
  totals: Totals;
  currency: string;
  /** The branch's choice of columns; quantity under the item when left out. */
  layout?: DisplayLayout;
  adsUrl?: string | undefined;
  /** The branch's ads choices; full screen, only while idle, on the left when left out. */
  adsOptions?: AdsOptions | undefined;
  /** What follows an order that just ended; the ads stay out of the way meanwhile. */
  after?: AfterOrder | null | undefined;
  /** The total of the sale to thank for, while `after` is "thanks". */
  saleTotal?: number | undefined;
}): CustomerScreenView {
  const layout = input.layout ?? "compact";
  const money = (value: number) => formatMoney(value, input.currency);
  const thanks = input.after === "thanks" && input.saleTotal !== undefined;
  const offerOn = new Map(input.totals.lineOffers.map((offer) => [offer.lineId, offer.amount]));
  return {
    ads: adsLink(input.adsUrl),
    adsPlace: adsPlacement(input.adsOptions, input.order.lines.length > 0 || (input.after ?? null) !== null),
    adsSide: input.adsOptions?.adsSide === "right" ? "right" : "left",
    title: input.companyName,
    subtitle: input.branchName,
    logo: input.logo?.startsWith("file://") ? input.logo : "",
    welcome: thanks ? "Thank you" : "Welcome",
    welcomeNote: thanks ? `Total ${money(input.saleTotal ?? 0)}` : "Your order will show here.",
    // Quantity under the item leaves the middle column empty.
    columns: layout === "compact" ? ["Item", "", "Price"] : ["Item", "Qty", "Price"],
    unitColumn: layout === "item_unit_qty_price" ? "Unit Price" : "",
    lines: input.order.lines.map((line) => {
      const offer = offerOn.get(line.id);
      return {
        name: line.name,
        // A screen that cannot draw the unit price column shows the unit price under the name instead.
        detail: layout === "compact" ? `${line.quantity} x ${money(line.unitPrice)}` : layout === "item_unit_qty_price" ? money(line.unitPrice) : "",
        unit: layout === "item_unit_qty_price" ? line.unitPrice.toFixed(2) : "",
        offer: offer ? `Offer - ${money(offer)}` : "",
        quantity: layout === "compact" ? "" : String(line.quantity),
        amount: (line.unitPrice * line.quantity).toFixed(2),
      };
    }),
    totals: [
      { label: "Total", value: money(input.totals.subtotal), strong: false },
      ...discountRows(input.order, input.totals).map((row) => ({ label: row.name, value: `- ${money(row.amount)}`, strong: false })),
      ...(input.totals.taxPercent > 0 ? [{ label: `Tax ${input.totals.taxPercent}%`, value: money(input.totals.tax), strong: false }] : []),
      { label: "Net Total", value: money(input.totals.total), strong: true },
    ],
  };
}

/**
 * What the customer screen shows while nobody has a branch open (signed out, or still choosing a company or
 * branch): only a welcome under the name, so the customer never sees the till's sign-in screen. No order and no ads.
 */
export function welcomeScreenView(input: { systemName: string; companyName?: string | undefined; logo?: string | undefined }): CustomerScreenView {
  return {
    ads: "",
    adsPlace: "hidden",
    adsSide: "left",
    title: input.companyName || input.systemName,
    subtitle: "",
    logo: input.logo?.startsWith("file://") ? input.logo : "",
    welcome: "Welcome",
    welcomeNote: "",
    columns: ["", "", ""],
    unitColumn: "",
    lines: [],
    totals: [],
  };
}
