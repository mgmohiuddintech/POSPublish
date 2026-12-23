import type { PriceListChoice } from "@/pos/price-lists";
import type { ReturnInput, ReturnableSale, SaleReturn } from "@/pos/returns";
import type { SystemBranding, SystemBrandingInput } from "@/pos/branding";
export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  /** The system admin, above company admins: the only user who may open the Danger Zone. */
  systemAdmin?: boolean;
}

/** A company as the system admin sees it in the Danger Zone. */
export interface SystemCompany {
  id: string;
  name: string;
  code?: string;
  branches: number;
  items: number;
  sales: number;
}

export type UserRole = "admin" | "manager" | "cashier";

export interface Company {
  id: string;
  name: string;
  /** The company's logo, shown where the company is chosen and on the POS screen. */
  logoUrl?: string;
  code?: string;
  /** The signed-in user's role in this company. Only admins manage users and company details. */
  role?: UserRole;
  /** Permissions: website screens the admin switched off for this user, and gave them beyond their role. */
  hiddenScreens?: string[];
  extraScreens?: string[];
  businessType?: string;
  registrationNumber?: string;
  vatRegistrationNumber?: string;
  vatRegistrationName?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  country?: string;
}

export interface CompanyDetailsInput {
  name: string;
  businessType: string;
  registrationNumber: string;
  vatRegistrationNumber: string;
  vatRegistrationName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  country: string;
}

/** A user of one company, as shown on the Users screen. */
export interface StaffUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  /** Branches this user may open. Admins open every branch, so theirs is empty. */
  branchIds: string[];
  /** In the admin's user list: whether this person's cash collection code (Google Authenticator) is set up. */
  codeReady?: boolean;
  /** Permissions: website screens switched off for this user, and given to them beyond their role. */
  hiddenScreens?: string[];
  extraScreens?: string[];
}

/** What Google Authenticator needs to add a cash collection code: the key to type, and the link a QR code carries. */
export interface CollectionCodeSetup {
  secret: string;
  link: string;
}

/** A company admin as the system admin sees them: who they are and the companies they handle. */
/** A company's price list; the Default one holds every item and is never deleted. */
export interface PriceList {
  id: string;
  name: string;
  isDefault: boolean;
  /** How many items the list holds. */
  items: number;
}
/** A branch with its Primary Price List; null means the branch sells at the Default prices only. */
export interface BranchPriceList {
  branchId: string;
  branchName: string;
  priceListId: string | null;
}
export interface PriceListOverview {
  lists: PriceList[];
  branches: BranchPriceList[];
  groups: { id: string; name: string }[];
}
export interface PriceListItem {
  productId: string;
  name: string;
  code: string;
  group: string;
  defaultPrice: number;
  price: number;
}
/** The first items of a price list that match, and how many match in all. */
export interface PriceListPage {
  items: PriceListItem[];
  total: number;
}

export interface CompanyAdmin {
  id: string;
  username: string;
  displayName: string;
  active: boolean;
  companyIds: string[];
}

export interface NewStaffUser {
  displayName: string;
  username: string;
  password: string;
  role: UserRole;
  /** Branches the new user may open; ignored for admins. */
  branchIds?: string[];
}

export interface LicenseInfo {
  key: string;
  plan: string;
}

/** Everything collected by the signup steps, sent once at the end. */
export interface RegistrationInput {
  owner: { fullName: string; email: string; phone: string };
  company: {
    name: string;
    businessType: string;
    phone: string;
    address: string;
    city: string;
    country: string;
    branchName: string;
  };
  licenseKey: string;
  admin: { username: string; password: string };
}

/** A company added from inside the website; its first branch is created with it. */
export interface NewCompanyInput {
  name: string;
  businessType: string;
  phone: string;
  address: string;
  city: string;
  country: string;
  branchName: string;
  licenseKey: string;
}

export interface Branch {
  id: string;
  companyId: string;
  name: string;
  code?: string;
  address?: string;
}

/** A branch as the company's admin manages it, with the users allowed to open it. */
export interface ManagedBranch extends Branch {
  active: boolean;
  /** Non-admin users assigned to this branch. */
  userIds: string[];
  /** The branch's ads page for the customer display; set here only, never on the till. */
  adsUrl?: string;
}

export interface BranchInput {
  name: string;
  code: string;
  address: string;
  /** Existing branches only: the ads page for the customer display; "" removes it, left out keeps it. */
  adsUrl?: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  /** Whether this product's price contains VAT. Older products fall back to the branch setting. */
  isIncludeVat?: boolean;
  code?: string;
  /** Other numbers a till finds the item by: the shop's barcode, the maker's number and a pack's QR code. */
  barcode?: string;
  internationalCode?: string;
  qrCode?: string;
  imageUrl?: string;
  /** Menu description supplied with the product; left out when the backend has none. */
  description?: string;
  /** Ingredients supplied with the product, shown on its details screen. */
  ingredients?: string[];
  /** Units available at the active branch. Left out when the product's stock is not tracked. */
  stock?: number;
  /** The shared item this is one choice of, and what the choice is called (`src/pos/variants.ts`). */
  variantItem?: string;
  variantName?: string;
}

/** One item on an order. */
export interface OrderLine {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  /** The product's VAT-inclusive choice when added, retained with held orders. */
  taxIncluded?: boolean;
  /** Packs scanned onto this line: the batch and expiry read from each pack's QR code. */
  packs?: { batch: string; expiry: string }[];
}

/** What a customer's card says about their account, as the backend reports it. Shown, never edited. */
export interface CustomerCardInfo {
  membershipLevel?: string;
  loyaltyPoints?: number;
  /** Money stored on the customer's account, in the company's currency. */
  prepaidBalance?: number;
}

/** Optional customer details on an order; both blank means a walk-in customer. */
export interface OrderCustomer {
  mobile: string;
  name: string;
  /** The discount this customer may be given, as a percentage of the order. Left out when none. */
  discountPercent?: number;
  /** Set when the customer was found by tapping their card. */
  card?: CustomerCardInfo;
  /** The name of the table the order is for, picked from the branch's tables. Left out when none. */
  table?: string;
  /** Takeaway orders have no dining table. Left out for the existing dine-in flow. */
  takeaway?: boolean;
}

/** A table customers sit at, as the backend lists them for a branch. */
export interface DiningTable {
  id: string;
  name: string;
}

/**
 * A ready-made discount of the company, such as "Family and Friends": a percentage of the order
 * or a fixed amount. The backend defines them; the cashier picks one and never types a value.
 */
export interface DiscountOption {
  id: string;
  name: string;
  type: "percent" | "amount";
  value: number;
}

/** The ready-made discount the cashier picked for the order, as it was when picked. */
export type OrderDiscount = DiscountOption;

/** A cart exactly as the cashier built it. Holding an order sends all of it. */
export interface OrderDraft {
  customer: OrderCustomer;
  lines: OrderLine[];
  /** Left out when the cashier picked no discount. */
  discount?: OrderDiscount;
  /** True once the cashier pressed Customer Discount; the customer's discount comes off only then. */
  customerDiscountApplied?: boolean;
}

export type PaymentMethod = "cash" | "card" | "visa" | "mastercard" | "bank_transfer" | "prepaid_balance" | "platform";
/** Methods a branch switches on or off. "card" remains only for sales saved before VISA and MasterCard were split. */
export type ConfigurablePaymentMethod = Exclude<PaymentMethod, "card" | "platform">;

/** A delivery platform an order can be paid through, such as Keeta or Jahez. */
export interface PaymentPlatform {
  id: string;
  name: string;
  logoUrl?: string;
}

export interface PaymentInput {
  method: PaymentMethod;
  /** What the customer handed over; only cash can be more than the total. */
  tendered: number;
  /** A transfer or platform order number, when the cashier entered one. */
  reference?: string;
  /** The platform, when the method is "platform". */
  platformId?: string;
}

/** What the cashier sends at Checkout. The server prices the order itself and refuses a different total. */
export interface CheckoutInput {
  /** One id per checkout attempt of a cart, so a repeated request never saves a second sale. */
  requestId: string;
  draft: OrderDraft;
  payment: PaymentInput;
  /** The total the cashier was shown. */
  expectedTotal: number;
}

export interface SaleLine extends OrderLine {
  /** What an offer took off this item. */
  discount: number;
  total: number;
}

export interface SalePayment {
  method: PaymentMethod;
  amount: number;
  tendered: number;
  change: number;
  reference?: string;
  /** The platform's name, when paid through one. */
  platform?: string;
}

/**
 * A sale made while the till had no internet, exactly as it was sold and printed. It is kept on the
 * device and sent later; the server saves these figures instead of pricing the order again.
 */
export interface OfflineSale {
  /** The same id the online attempt used, so a sale that did reach the server is never saved twice. */
  requestId: string;
  /** The device's own number, like OFF-AB12-000001. */
  invoiceNumber: string;
  /** ISO date-time of the sale itself, not of sending it. */
  soldAt: string;
  currency: CurrencyCode;
  customer: { mobile: string; name: string; table?: string; takeaway?: boolean };
  lines: { id: string; name: string; quantity: number; unitPrice: number; discount: number; total: number }[];
  discounts: {
    source: "offer" | "order_discount" | "customer_discount";
    name: string;
    amount: number;
    lineId?: string;
    promotionId?: string;
    discountOptionId?: string;
    type?: "percent" | "amount";
    value?: number;
  }[];
  itemCount: number;
  subtotal: number;
  discountTotal: number;
  tax: number;
  taxPercent: number;
  total: number;
  payment: { method: PaymentMethod; amount: number; tendered: number; change: number; reference?: string } | null;
}

/** A completed, saved sale, as printed on the receipt. */
export interface Sale {
  id: string;
  invoiceNumber: string;
  /** ISO date-time. */
  soldAt: string;
  cashierName: string;
  customer: OrderCustomer;
  lines: SaleLine[];
  itemCount: number;
  subtotal: number;
  /** Offers, the picked discount and the customer discount, each with what it took off. */
  discounts: { name: string; amount: number; /** True for an item offer; absent for a discount. */ offer?: boolean }[];
  discountTotal: number;
  /** The tax added after discounts, and the branch's rate when it was sold. */
  tax: number;
  taxPercent: number;
  total: number;
  /** Null when nothing was left to pay. */
  payment: SalePayment | null;
  currency: CurrencyCode;
}

/** What an offer covers: every item, one group, or one item. */
export type PromotionScope =
  { type: "all" } | { type: "category"; category: string } | { type: "product"; productId: string };

export type PromotionRule =
  /** A percentage off the items it covers. */
  | { kind: "percent_off"; percent: number; scope: PromotionScope }
  /**
   * Buy `buy` of an item it covers and get `free` more of that item: free, or at `percentOff`
   * percent off when that is given (buy 1, get the 2nd at 50% off).
   */
  | { kind: "buy_x_get_y"; buy: number; free: number; percentOff?: number; scope: PromotionScope }
  /** A fixed amount off the order once its subtotal reaches `minOrder`. */
  | { kind: "amount_off_order"; amount: number; minOrder: number };

/** A promotion or offer of one company; an active one applies to orders by itself. */
export interface Promotion {
  id: string;
  name: string;
  rule: PromotionRule;
  active: boolean;
}

export interface NewPromotion {
  name: string;
  rule: PromotionRule;
}

/** A group of items as the company's admin manages it. */
export interface CatalogGroup {
  id: string;
  name: string;
  /** The group's name in Arabic, shown by the app in Arabic; empty when none was entered. */
  nameAr?: string;
  sortOrder: number;
  active: boolean;
}

/** An item as the company's admin manages it; one price list for all branches. */
export interface CatalogItem {
  id: string;
  name: string;
  /** The item's name in Arabic, for the app in Arabic and slips that print Arabic; empty when none was entered. */
  nameAr?: string;
  groupId: string;
  code: string;
  price: number;
  /** Checked: VAT is inside the price. Unchecked: VAT is added on top. */
  isIncludeVat: boolean;
  imageUrl?: string;
  description: string;
  ingredients: string[];
  /** Off for items that are never counted, which can always be sold. */
  trackStock: boolean;
  /** What Stock In is entered in, such as Litre, and how many pieces one unit adds. */
  stockUnit: string;
  stockPerUnit: number;
  sortOrder: number;
  active: boolean;
  /** Filled in when the item is one choice of a shared item, such as English Tea / L; both or neither. */
  variantItem?: string;
  variantItemAr?: string;
  variantName?: string;
  /** The variant's place among its item's variants; the first is the item's default. */
  variantSort?: number;
  /** The open branch's count; left out when the item's stock is not counted. */
  stock?: number;
}

/** One variant of an item as the admin types it: the first is the default (Regular) and is never removed. */
export interface ItemVariant {
  /** Null for a variant that is being added. */
  id: string | null;
  name: string;
  code: string;
  price: number;
  /** The open branch's count to set; null for a variant whose stock is not counted. */
  stock: number | null;
}

/** An item with its variants, saved together. */
export interface ItemSave {
  item: Pick<CatalogItem, "name" | "groupId" | "isIncludeVat" | "description" | "ingredients" | "stockUnit" | "stockPerUnit" | "sortOrder" | "active"> & { nameAr: string };
  variants: ItemVariant[];
  /** Variants taken off the item; they are deleted. */
  removed: string[];
}

export interface CatalogDiscount extends DiscountOption {
  active: boolean;
}

/** A table of the open branch. */
export interface CatalogTable {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface CatalogCustomer {
  id: string;
  name: string;
  mobile: string;
  /** The number of the customer's NFC card; blank when they have none. */
  cardNumber: string;
  discountPercent: number;
  membershipLevel: string;
  loyaltyPoints: number;
  prepaidBalance: number;
  active: boolean;
}

/** A delivery platform as the company's admin manages it; only active ones are offered at Checkout. */
export interface CatalogPlatform extends PaymentPlatform {
  sortOrder: number;
  active: boolean;
}

/** Everything the company's admin manages, inactive entries included. Tables are the open branch's. */
export interface Catalog {
  groups: CatalogGroup[];
  items: CatalogItem[];
  discounts: CatalogDiscount[];
  offers: Promotion[];
  tables: CatalogTable[];
  customers: CatalogCustomer[];
  platforms: CatalogPlatform[];
}

/** One thing to add (id null) or change. Entries are switched off, never deleted. */
export type CatalogRecord =
  | ({ kind: "group"; id: string | null } & Omit<CatalogGroup, "id">)
  | ({ kind: "item"; id: string | null } & Omit<CatalogItem, "id" | "imageUrl">)
  | ({ kind: "discount"; id: string | null } & Omit<CatalogDiscount, "id">)
  | ({ kind: "offer"; id: string | null } & Omit<Promotion, "id">)
  | ({ kind: "table"; id: string | null } & Omit<CatalogTable, "id">)
  | ({ kind: "customer"; id: string | null } & Omit<CatalogCustomer, "id">)
  | ({ kind: "platform"; id: string | null } & Omit<CatalogPlatform, "id" | "logoUrl">);

/** An order parked for later at one company and branch. */
export interface HeldOrder extends OrderDraft {
  id: string;
  reference: string;
  total: number;
  /** ISO date-time the order was held. */
  heldAt: string;
}

/**
 * The signed-in session. Held in memory only: never written to localStorage or any other
 * browser storage. `credential` is whatever the backend's session mechanism needs on later
 * requests (null for cookie-based sessions); it is filled in by the live integration once the
 * backend authentication details are known.
 */
export interface Session {
  user: AuthUser;
  credential: string | null;
}

export type ApiErrorKind =
  | "invalid_credentials"
  | "network"
  | "session_expired"
  | "not_configured"
  | "invalid_license"
  | "username_taken"
  | "invalid_logo"
  | "forbidden"
  | "not_found"
  | "insufficient_stock"
  | "unknown_card"
  | "unknown_staff_card"
  | "duplicate"
  | "sales_exist"
  | "price_changed"
  | "invalid_payment"
  | "insufficient_balance"
  | "offline_payment"
  | "offline_storage"
  | "invalid_sale"
  | "shift_not_open"
  | "held_orders_open"
  | "shift_not_allowed"
  | "device_shift_open"
  | "handover_waiting"
  | "handover_unconfirmed"
  | "invalid_code"
  | "authenticator_not_set"
  | "web_sale_off"
  | "sale_not_found"
  | "return_too_much"
  | "return_changed"
  | "purchase_invalid"
  | "purchase_changed"
  | "cash_box"
  | "attachment_invalid"
  | "already_member"
  | "user_shift_open"
  | "user_held_orders"
  | "no_company"
  | "server";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;

  constructor(kind: ApiErrorKind, message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

export function isApiError(error: unknown, kind?: ApiErrorKind): error is ApiError {
  return error instanceof ApiError && (kind === undefined || error.kind === kind);
}

/** Everything the UI needs from the backend in Phase 1. Screens depend only on this. */
export type CurrencyCode = "SAR" | "USD" | "INR";

/** What the cashier screen opens on: group cards, or the item list. */
export type MenuView = "groups" | "items";
/** Customer display columns: item/qty/price, item/unit price/qty/price, or "qty × unit price" under the item. */
export type DisplayLayout = "item_qty_price" | "item_unit_qty_price" | "compact";
/** How much of the customer display the branch's ads take when they share it with the order. */
export type AdsSize = "full" | "half";
/** "idle" runs the ads only while no order is open; "always" keeps them running beside an open order. */
export type AdsRun = "idle" | "always";
/** Which side the ads take when they share the customer display with the order. */
export type AdsSide = "left" | "right";
/** "device" uses the device's own keyboard; "touch" shows the on-screen keyboard. */
export type KeyboardMode = "device" | "touch";

export type PrintDestination = "pos" | "kitchen" | "delivery";
export interface PrintProfile {
  /** Missing on older settings: use the existing direct printer assignment. */
  mode?: "direct" | "web";
  /** Printer web interface address; not a generic print-job endpoint. */
  printerAddress?: string;
  printerName: string;
  paperWidth: "58mm" | "80mm" | "A4";
  heading: string;
  footer: string;
  showLogo: boolean;
  /** When enabled, open the print popup instead of sending directly. */
  printPreview?: boolean;
  /** The app's printout carries Arabic beside the English. */
  printArabic?: boolean;
  printQrCode?: boolean;
  qrCodePlace?: "top" | "bottom";
  /** Kitchen and Delivery only: false switches the printout off at this branch. Missing means on. */
  enabled?: boolean;
}
export type PrintingSettings = Record<PrintDestination, PrintProfile>;

export interface SystemSettings {
  /** Allow selling an item whose stock is zero or below. */
  sellNegativeStock: boolean;
  menuView: MenuView;
  currency: CurrencyCode;
  /** The columns the customer display shows for each item. */
  displayLayout: DisplayLayout;
  /** How many group or item cards the cashier screen shows in one row. */
  cardsPerRow: number;
  keyboard: KeyboardMode;
  /** Payment methods cashiers may use at this branch. Delivery platforms are switched separately. */
  enabledPaymentMethods: ConfigurablePaymentMethod[];
  /** The branch's tax rate; 0 means the branch charges no tax. */
  taxPercent: number;
  /** Whether this branch's prices already contain that tax. */
  taxIncludedInPrices: boolean;
  /** Printer assignments and document layouts; absent on older backend responses. */
  printing?: PrintingSettings;
  /** Direct Checkout skips the receipt dialog; absent keeps the existing receipt flow. */
  checkoutPrintMode?: "direct" | "slip";
  /** The branch's ads page, shown on the customer display while no order is open; absent for none. */
  adsUrl?: string;
  /** How the ads share the customer display with the order; absent means full screen, only while idle, on the left. */
  adsSize?: AdsSize;
  adsRun?: AdsRun;
  adsSide?: AdsSide;
  /** Shows no ads at this branch while keeping its ads link. */
  adsOff?: boolean;
  /** Seconds the customer display waits after an order ends before the ads come back; absent means none. */
  adsWaitSeconds?: number;
  /** Shows a thank-you with the total on the customer display after each sale. */
  thankYou?: boolean;
  /** Show additive note-value buttons for Amount given at this branch. */
  cashNoteButtons?: boolean;
  /** Light or dark screens at this branch; absent or "system" follows the system's own theme. */
  appearance?: BranchAppearance;
}

export type BranchAppearance = "system" | "light" | "dark";

/**
 * One row of the backend's stock-in matrix: how many sellable units of a product one unit of
 * what was made adds (for example 1 Litre of tea adds 30 to its stock).
 */
export interface StockInRule {
  productId: string;
  unit: string;
  stockPerUnit: number;
}

export type StockTransactionType = "stock_in" | "stock_out";

export interface StockInInput {
  productId: string;
  /** How much was made, in the unit of the product's stock-in rule. */
  quantity: number;
}

export interface StockOutInput {
  productId: string;
  /** Units of the product's stock to remove. */
  quantity: number;
  reason: string;
  note: string;
}

/** A stock transaction as the backend recorded it. */
export interface StockTransaction {
  id: string;
  reference: string;
  type: StockTransactionType;
  lines: { name: string; quantity: number; unit: string }[];
  /** Units added to (or, negative, removed from) the product's stock; null when the backend does not report it. */
  stockChange: number | null;
  /** The product's stock after the transaction; null when the backend does not report it. */
  stockAfter: number | null;
  reason?: string;
  note?: string;
  /** ISO date-time. */
  createdAt: string;
  createdBy: string;
}

export interface ReportFilter {
  from: string;
  to: string;
  branchId?: string;
}

export interface ReportSale {
  id: string;
  branchId: string;
  invoiceNumber: string;
  soldAt: string;
  cashierName: string;
  currency: CurrencyCode;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  returned: number;
  customerName?: string;
  customerMobile?: string;
  orderType?: string;
  tableName?: string;
  note?: string;
  taxPercent?: number;
  payments: { name: string; amount: number; reference?: string; tendered?: number; change?: number }[];
  items: { productId: string; name: string; quantity: number; total: number; unitPrice?: number; discount?: number; tax?: number; code?: string; group?: string; note?: string }[];
}

export interface SalesReport {
  branches: Branch[];
  sales: ReportSale[];
  stock: (StockTransaction & { branchId: string })[];
}

export interface PosApi {
  /** The system name, logo, theme and colour; readable before sign-in. */
  getBranding(): Promise<SystemBranding>;
  /** System admin only. */
  saveBranding(session: Session, input: SystemBrandingInput): Promise<SystemBranding>;
  /** System admin only: switches selling on the website on or off for every company. */
  saveWebSale(session: Session, enabled: boolean): Promise<SystemBranding>;
  /** System admin only: every company, with how much it holds. */
  listSystemCompanies(session: Session): Promise<SystemCompany[]>;
  /** System admin only: every company admin with the companies they handle. */
  listCompanyAdmins(session: Session): Promise<CompanyAdmin[]>;
  /** System admin only: the companies that admin handles from now on; at least one. */
  setAdminCompanies(session: Session, userId: string, companyIds: string[]): Promise<CompanyAdmin>;
  /** System admin only: adds a company with its first branch, claiming one unused licence key. */
  addCompany(session: Session, input: NewCompanyInput): Promise<Company>;
  /** System admin only: really deletes the company's master data; returns how many of each. */
  deleteMasterData(session: Session, companyId: string, confirmName: string): Promise<Record<string, number>>;
  /** System admin only: invoice numbers start again at 1; existing sales must be deleted with it. */
  resetInvoiceNumbers(
    session: Session,
    companyId: string,
    confirmName: string,
    deleteSales: boolean,
  ): Promise<{ sales: number }>;
  /** Changes the signed-in user's own password. */
  changeOwnPassword(session: Session, password: string): Promise<void>;
  getSalesReport(session: Session, company: Company, branch: Branch, filter: ReportFilter): Promise<SalesReport>;
  /** The signed-in user's own open shift in the branch, with its sales so far; null when none is open. */
  getShift(session: Session, company: Company, branch: Branch): Promise<import("@/pos/shifts").Shift | null>;
  /** Opens the user's shift with the cash in the drawer. No sale is saved without an open shift. */
  openShift(session: Session, company: Company, branch: Branch, openingCash: number): Promise<import("@/pos/shifts").Shift>;
  /** Closes the user's shift with the cash they counted; the answer carries the expected cash and the difference. */
  closeShift(
    session: Session,
    company: Company,
    branch: Branch,
    input: { countedCash: number; note: string },
  ): Promise<import("@/pos/shifts").Shift>;
  /** Shifts opened in the report's range: every cashier's for the admin, the user's own otherwise. */
  listShifts(session: Session, company: Company, branch: Branch, filter: ReportFilter): Promise<import("@/pos/shifts").Shift[]>;
  /** For an admin or manager: the company's branches they may see that have a shift open right now. */
  openShifts(session: Session, company: Company): Promise<import("@/pos/shifts").OpenShiftBranch[]>;
  login(username: string, password: string): Promise<Session>;
  /** Signs in the user a tapped staff NFC card belongs to, by the card's number. */
  loginWithCard(cardNumber: string): Promise<Session>;
  listCompanies(session: Session): Promise<Company[]>;
  /** Admin only: the company's legal, tax and contact information. */
  getCompanyDetails(session: Session, company: Company): Promise<Company>;
  /** Admin only: update the company's legal, tax and contact information. */
  updateCompanyDetails(
    session: Session,
    company: Company,
    input: CompanyDetailsInput,
  ): Promise<Company>;
  /** Admin only: replace the company's privately stored logo. */
  uploadCompanyLogo(session: Session, company: Company, logo: File): Promise<Company>;
  listBranches(session: Session, companyId: string): Promise<Branch[]>;
  /** Admin only: every branch of the company, including disabled ones, with its users. */
  listManagedBranches(session: Session, company: Company): Promise<ManagedBranch[]>;
  /** Admin only: adds a branch. Each new branch claims one unused licence key. */
  createBranch(
    session: Session,
    company: Company,
    input: BranchInput,
    licenseKey: string,
  ): Promise<ManagedBranch>;
  /** Admin only: renames a branch or turns it on or off. */
  updateBranch(
    session: Session,
    company: Company,
    branchId: string,
    input: BranchInput & { active: boolean },
  ): Promise<ManagedBranch>;
  /** Admin only: replaces the list of users who may open a branch. */
  setBranchUsers(
    session: Session,
    company: Company,
    branchId: string,
    userIds: string[],
  ): Promise<ManagedBranch>;
  /** Admin only: the mobile device registered under each branch's licence key, waiting or approved. */
  listBranchDevices(session: Session, company: Company): Promise<import("@/pos/devices").BranchDevice[]>;
  /** Admin only: lets a waiting device sell, or removes a device so another can register under the key. */
  decideBranchDevice(session: Session, company: Company, deviceId: string, decision: "approve" | "remove"): Promise<void>;
  /** Tells the backend which company and branch later requests are for. */
  applyContext(session: Session, company: Company, branch: Branch): Promise<void>;
  /** Products sold at the active branch. */
  listProducts(session: Session, company: Company, branch: Branch): Promise<Product[]>;
  /** One branch's system settings. Any user who may open the branch may read them. */
  getSettings(session: Session, company: Company, branch: Branch): Promise<SystemSettings>;
  /** Saves one branch's system settings; other branches keep their own. Admins only. */
  saveSettings(
    session: Session,
    company: Company,
    branch: Branch,
    settings: SystemSettings,
  ): Promise<SystemSettings>;
  /** The tables of a branch, for the Table dropdown in Customer Details. */
  listTables(session: Session, company: Company, branch: Branch): Promise<DiningTable[]>;
  /** The ready-made discounts a cashier may pick for an order at this company. */
  listDiscountOptions(session: Session, company: Company): Promise<DiscountOption[]>;
  /** The company's promotions and offers. Any signed-in user of the company may read them. */
  listPromotions(session: Session, company: Company): Promise<Promotion[]>;
  /** Admins only. */
  createPromotion(session: Session, company: Company, input: NewPromotion): Promise<Promotion>;
  /** Turns an offer on or off. Admins only. */
  setPromotionActive(
    session: Session,
    company: Company,
    promotionId: string,
    active: boolean,
  ): Promise<Promotion>;
  /** Price Lists screen: the company's price lists, its branches with their Primary Price List, and its groups. */
  listPriceLists(session: Session, company: Company): Promise<PriceListOverview>;
  /** Adds a price list, or renames one. The Default Price List is never renamed. */
  savePriceList(session: Session, company: Company, input: { id?: string; name: string }): Promise<PriceList>;
  /** Deletes a price list of the admin's own; its branches go back to the Default prices. */
  deletePriceList(session: Session, company: Company, listId: string): Promise<void>;
  listPriceListItems(session: Session, company: Company, listId: string, filter: { search: string; groupId?: string }): Promise<PriceListPage>;
  /** Adds all items, a group or one item at their Default price; answers how many were added. */
  addPriceListItems(session: Session, company: Company, listId: string, choice: PriceListChoice): Promise<number>;
  /** Sets an item's price in a list. In the Default Price List this is the item's own price. */
  setPriceListPrice(session: Session, company: Company, listId: string, productId: string, price: number): Promise<void>;
  removePriceListItem(session: Session, company: Company, listId: string, productId: string): Promise<void>;
  /** Chooses a branch's Primary Price List; null leaves the branch on the Default prices. */
  setBranchPriceList(session: Session, company: Company, branchId: string, listId: string | null): Promise<void>;
  /** Admin only: groups, items, discounts, offers, the open branch's tables and customers. */
  listCatalog(session: Session, company: Company, branch: Branch): Promise<Catalog>;
  /** Admin only: adds or changes one of them. */
  saveCatalogRecord(
    session: Session,
    company: Company,
    branch: Branch,
    record: CatalogRecord,
  ): Promise<void>;
  /** Saves an item with its variants: each variant's name, price and the open branch's stock; removed ones are deleted. */
  saveItem(session: Session, company: Company, branch: Branch, input: ItemSave): Promise<void>;
  /** Admin only: replaces an item's photo, or a delivery platform's logo. */
  uploadItemPhoto(
    session: Session,
    company: Company,
    itemId: string,
    photo: File,
    target?: "item" | "platform",
  ): Promise<void>;
  /** The delivery platforms the company has switched on, for Checkout. */
  listPaymentPlatforms(session: Session, company: Company): Promise<PaymentPlatform[]>;
  /** Checks a license key before signup continues. */
  verifyLicense(key: string): Promise<LicenseInfo>;
  /** Creates the company, its first branch and its admin user, and signs that admin in. */
  register(input: RegistrationInput): Promise<Session>;
  /** Admin only: the users of a company. */
  listUsers(session: Session, company: Company): Promise<StaffUser[]>;
  createUser(session: Session, company: Company, input: NewStaffUser): Promise<StaffUser>;
  setUserActive(
    session: Session,
    company: Company,
    userId: string,
    active: boolean,
  ): Promise<StaffUser>;
  /** Sales Return: the invoice with that number in the open branch and what is left to return on it; null when there is none. */
  findSaleForReturn(session: Session, company: Company, branch: Branch, invoiceNumber: string): Promise<ReturnableSale | null>;
  /** Sales Return: saves the return in the cashier's open shift and gives the money back the way it was paid. */
  returnSale(session: Session, company: Company, branch: Branch, input: ReturnInput): Promise<SaleReturn>;
  /** Sales Return report: the returns of a date range. */
  listReturns(session: Session, company: Company, branch: Branch, filter: { from: string; to: string; branchId?: string }): Promise<SaleReturn[]>;
  /** Purchase: the purchases of a date range (dates as yyyy-mm-dd, both included); every branch for an admin. */
  listPurchases(session: Session, company: Company, branch: Branch, filter: { from: string; to: string }): Promise<import("@/pos/purchases").Purchase[]>;
  /** Purchase: the open branch's open shifts, whose cash boxes can pay a purchase in cash. */
  purchaseCashBoxes(session: Session, company: Company, branch: Branch): Promise<import("@/pos/purchases").PurchaseCashBox[]>;
  /** Purchase: pays some or all of what a saved purchase still owes; cash comes from an open shift of the purchase's branch. */
  payPurchase(session: Session, company: Company, purchaseId: string, input: import("@/pos/purchases").PurchasePayInput): Promise<import("@/pos/purchases").Purchase>;
  /** Purchase: keeps a photo or PDF of the supplier's bill with a saved purchase. */
  attachPurchaseFile(session: Session, company: Company, purchaseId: string, file: File): Promise<import("@/pos/purchases").Purchase>;
  /** Purchase: takes an attachment off a saved purchase. */
  removePurchaseAttachment(session: Session, company: Company, purchaseId: string, attachmentId: string): Promise<import("@/pos/purchases").Purchase>;
  /** Purchase: the company's raw materials (milk, beans, tissue), which purchase lines are chosen from. */
  listRawMaterials(session: Session, company: Company, branch: Branch): Promise<import("@/pos/purchases").RawMaterial[]>;
  /** Purchase: adds a raw material that is not in the list yet; an existing name gives that one back. */
  addRawMaterial(session: Session, company: Company, branch: Branch, input: { name: string; unit: string }): Promise<import("@/pos/purchases").RawMaterial>;
  /** Purchase: saves it and takes cash from the chosen cash boxes. */
  recordPurchase(session: Session, company: Company, branch: Branch, input: import("@/pos/purchases").PurchaseInput): Promise<import("@/pos/purchases").Purchase>;
  /** Admin of both companies only: moves a manager or cashier to another company and gives them its chosen branches. */
  moveUser(session: Session, company: Company, userId: string, targetCompanyId: string, branchIds: string[]): Promise<void>;
  /** Admin only: the website screens another user may open (Permissions); `screens` are the ticked ones. */
  setUserScreens(session: Session, company: Company, userId: string, screens: string[]): Promise<StaffUser>;
  /** Admin only: change their own password or reset a staff member's password. */
  setUserPassword(
    session: Session,
    company: Company,
    userId: string,
    password: string,
  ): Promise<void>;
  /** For an admin or manager: who the cash of another cashier's open shift may go to when force closing it. */
  shiftPeople(session: Session, company: Company, shift: import("@/pos/shifts").Shift): Promise<import("@/pos/shifts").ShiftPeople>;
  /** An admin or manager closes a shift its cashier left open, with the cash counted in the drawer. */
  forceCloseShift(
    session: Session,
    company: Company,
    shift: import("@/pos/shifts").Shift,
    input: { countedCash: number; note: string; handover: import("@/pos/shifts").CloseHandover },
  ): Promise<import("@/pos/shifts").Shift>;
  /** Whether the signed-in user may collect shift cash in the company, and whether their code is set up. */
  collectionCode(session: Session, company: Company): Promise<{ allowed: boolean; ready: boolean }>;
  /**
   * A new cash collection key for an admin or manager: their own, or as the company's admin anyone's. It works
   * only after `confirmCollectionCode`.
   */
  startCollectionCode(session: Session, company: Company, userId: string): Promise<CollectionCodeSetup>;
  confirmCollectionCode(session: Session, company: Company, userId: string, code: string): Promise<void>;
  /** Parks the cart for later. The caller clears its cart only after this resolves. */
  holdOrder(
    session: Session,
    company: Company,
    branch: Branch,
    draft: OrderDraft,
  ): Promise<HeldOrder>;
  /** Takes payment and saves the sale. The caller clears its cart only after this resolves. */
  checkout(session: Session, company: Company, branch: Branch, input: CheckoutInput): Promise<Sale>;
  /** Saves a sale made without internet, once; a repeat answers with the number already saved. */
  syncOfflineSale(
    session: Session,
    companyId: string,
    branchId: string,
    sale: OfflineSale,
  ): Promise<{ invoiceNumber: string; alreadySaved: boolean }>;
  /** Held orders of the active company and branch. */
  listHeldOrders(session: Session, company: Company, branch: Branch): Promise<HeldOrder[]>;
  /** Takes an order off hold and returns its full cart. */
  resumeHeldOrder(
    session: Session,
    company: Company,
    branch: Branch,
    orderId: string,
  ): Promise<HeldOrder>;
  /** The backend's stock-in matrix for the active branch's products. */
  listStockInRules(session: Session, company: Company, branch: Branch): Promise<StockInRule[]>;
  /** Adds stock of a made product; the backend's matrix decides how much. */
  stockIn(
    session: Session,
    company: Company,
    branch: Branch,
    input: StockInInput,
  ): Promise<StockTransaction>;
  /** Removes stock of a product, with the reason. */
  stockOut(
    session: Session,
    company: Company,
    branch: Branch,
    input: StockOutInput,
  ): Promise<StockTransaction>;
  /** The customer a tapped NFC card belongs to, with the card's discount, by the card's number. */
  findCustomerByCard(
    session: Session,
    company: Company,
    cardNumber: string,
  ): Promise<OrderCustomer>;
  /** Stock transactions of the active company and branch, newest first. */
  listStockTransactions(
    session: Session,
    company: Company,
    branch: Branch,
  ): Promise<StockTransaction[]>;
  logout(session: Session): Promise<void>;
}
