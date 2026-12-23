// The phone till's shapes. They mirror the website's (src/integrations/beanz/types.ts) so the same rules apply.
import type { ReportPurchase, ReportReturn } from "./report";

export type CurrencyCode = "SAR" | "USD" | "INR";
export type PaymentMethod = "cash" | "visa" | "mastercard" | "bank_transfer";
export type MenuView = "groups" | "items";

export interface Company {
  id: string;
  name: string;
  /** A web address, or a path on the BeanzPOS website. */
  logo: string | null;
  role: string;
  /** Printed on receipts and in the tax QR code; empty when the company has not entered them. */
  vatRegistrationNumber: string;
  vatRegistrationName: string;
  /** The company's type of business; a pharmacy sells by code instead of from the item list. */
  businessType: string;
}
export interface Branch {
  id: string;
  companyId: string;
  name: string;
}
export interface User {
  id: string;
  username: string;
  displayName: string;
  /** The system admin alone changes the app's theme, logo and name. */
  systemAdmin?: boolean;
}
export interface Product {
  id: string;
  name: string;
  /** The item's and its group's names in Arabic; empty when the menu has none. */
  nameAr: string;
  categoryAr: string;
  category: string;
  price: number;
  /** Whether the price already contains VAT. */
  isIncludeVat: boolean;
  /** The open branch's count; null when the item's stock is not counted, and then it is never blocked. */
  stock: number | null;
  photo: string | null;
  description: string;
  ingredients: string[];
  /** What Stock In is entered in and how many pieces one unit adds. */
  stockIn: { unit: string; stockPerUnit: number };
  /** What the code box finds the item by; each is empty when the item has none. */
  code: string;
  barcode: string;
  internationalCode: string;
  qrCode: string;
  /** The shared item this is one choice of, and the choice's name; each empty for an item sold on its own. */
  variantItem: string;
  variantItemAr: string;
  variantName: string;
}
export interface OrderLine {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  taxIncluded?: boolean;
  /** Packs scanned onto this line: the batch and expiry read from each pack's QR code. */
  packs?: { batch: string; expiry: string }[];
}
export interface OrderCustomer {
  mobile: string;
  name: string;
  table?: string;
  takeaway?: boolean;
  /** The customer's own discount, set on the website by a card tap; kept so a resumed order prices the same. */
  discountPercent?: number;
  card?: { membershipLevel?: string; loyaltyPoints?: number; prepaidBalance?: number };
}
export interface DiscountOption {
  id: string;
  name: string;
  type: "percent" | "amount";
  value: number;
}
export type PromotionScope = { type: "all" } | { type: "category"; category: string } | { type: "product"; productId: string };
export type PromotionRule =
  | { kind: "percent_off"; percent: number; scope: PromotionScope }
  | { kind: "buy_x_get_y"; buy: number; free: number; percentOff?: number; scope: PromotionScope }
  | { kind: "amount_off_order"; amount: number; minOrder: number };
export interface Promotion {
  id: string;
  name: string;
  rule: PromotionRule;
  active: boolean;
}
export interface OrderDraft {
  customer: OrderCustomer;
  lines: OrderLine[];
  discount?: DiscountOption;
  /** True once Customer Discount was pressed on the website; the customer's discount comes off only then. */
  customerDiscountApplied?: boolean;
}
export interface HeldOrder extends OrderDraft {
  id: string;
  reference: string;
  total: number;
  heldAt: Date;
}
/** One branch's settings. Each branch keeps its own. */
export interface Settings {
  sellNegativeStock: boolean;
  menuView: MenuView;
  currency: CurrencyCode;
  taxPercent: number;
  taxIncludedInPrices: boolean;
  enabledPaymentMethods: PaymentMethod[];
  cashNoteButtons: boolean;
  /** The branch's print templates, the same ones the website's Settings shows. */
  printing: Record<PrintDestination, PrintTemplate>;
  /** How many item or group cards the till shows in a row, 2 to 6; a narrow screen shows as many as fit. */
  cardsPerRow: number;
  /** The columns of the customer screen. */
  displayLayout: DisplayLayout;
  /** After a sale: "direct" prints at once and goes back to the till, "slip" shows the print slip. */
  checkoutPrintMode: "direct" | "slip";
  /** The branch's ads page, shown on the customer screen while no order is open; "" for none. */
  adsUrl: string;
  /** How the ads share the customer screen with the order. */
  adsSize: AdsSize;
  adsRun: AdsRun;
  adsSide: AdsSide;
  /** No ads at this branch, though its link is kept. */
  adsOff: boolean;
  /** Seconds the customer screen waits after an order ends before the ads come back. */
  adsWaitSeconds: number;
  /** A thank-you with the total on the customer screen after each sale. */
  thankYou: boolean;
}
/** How much of the customer screen the ads take when they share it with the order. */
export type AdsSize = "full" | "half";
/** "idle" runs the ads only while no order is open; "always" keeps them running beside an open order. */
export type AdsRun = "idle" | "always";
export type AdsSide = "left" | "right";
export type DisplayLayout = "item_qty_price" | "item_unit_qty_price" | "compact";
export type PrintDestination = "pos" | "kitchen" | "delivery";
/** One printout's wording and tax QR choice. The printer and paper are chosen on each device. */
export interface PrintTemplate {
  heading: string;
  footer: string;
  /** Whether the company's logo prints above its name. */
  showLogo: boolean;
  printQrCode: boolean;
  qrCodePlace: "top" | "bottom";
  /** Whether the printout is shown for a look before it prints, instead of printing by itself. */
  printPreview: boolean;
  /** Whether the printout carries Arabic beside the English: its labels and each item's Arabic name. */
  printArabic: boolean;
  /** Kitchen and Delivery only: off means the branch does not print this printout. */
  enabled: boolean;
}
export interface SalePayment {
  /** A method this app knows, or another the website took (a delivery platform, Customer balance). */
  method: string;
  platform: string;
  amount: number;
  tendered: number;
  change: number;
  reference: string;
}
export interface Sale {
  id: string;
  branchId: string;
  invoiceNumber: string;
  soldAt: Date;
  cashierName: string;
  currency: string;
  customerName: string;
  customerMobile: string;
  /** "Takeaway", the table's name, or empty. */
  service: string;
  lines: { id: string; name: string; quantity: number; unitPrice: number; discount: number; total: number }[];
  itemCount: number;
  subtotal: number;
  /** `offer` is true for an item offer and absent for a discount. */
  discounts: { name: string; amount: number; offer?: boolean | undefined }[];
  tax: number;
  taxPercent: number;
  total: number;
  payments: SalePayment[];
  /** True for a sale made without internet that is still kept on this phone. */
  pending?: boolean;
}
export interface StockMove {
  id: string;
  branchId: string;
  type: "stock_in" | "stock_out";
  productName: string;
  /** Pieces added to or taken from stock. */
  change: number;
  reason: string;
  at: Date;
  by: string;
}
export interface Till {
  settings: Settings;
  products: Product[];
  promotions: Promotion[];
  discountOptions: DiscountOption[];
  tables: string[];
  heldOrders: HeldOrder[];
}
export interface Report {
  branches: { id: string; name: string }[];
  sales: Sale[];
  stock: StockMove[];
  returns: ReportReturn[];
  /** Null when this user may not open Purchase. */
  purchases: ReportPurchase[] | null;
}
