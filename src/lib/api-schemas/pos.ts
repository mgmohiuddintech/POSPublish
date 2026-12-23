// The shapes the BeanzPOS phone app sends and receives. Installed builds depend on them: add fields, never rename.
import { z } from "zod/v4";

const id = z.uuid();
const text = (max: number) => z.string().max(max);
const money = z.number().min(0).max(1_000_000_000);

export const BranchScope = z.object({ companyId: id, branchId: id });

/** The id a device made for itself when the app was installed. A device sells only once the admin approved it. */
const deviceId = z.string().min(16).max(100);
export const PosDeviceScope = BranchScope.extend({ deviceId });
export const PosDeviceRegisterInput = PosDeviceScope.extend({
  /** The licence key of the branch, typed on the device. */
  licenseKey: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(60),
  platform: z.enum(["android", "ios", "web"]),
});
export const PosDevice = z.object({
  /** none: never registered here. pending: waits for the admin. approved: may sell. removed: the admin took it off. */
  status: z.enum(["none", "pending", "approved", "removed"]),
  name: z.string(),
});

export const PosCompany = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["admin", "manager", "cashier"]),
  /** A web address, or a path on the BeanzPOS website. Null when the company has no logo. */
  logo: z.string().nullable(),
  /** Printed on receipts and in the tax QR code; empty when the company has not entered it. */
  vatRegistrationNumber: z.string(),
  vatRegistrationName: z.string(),
  /** The company's type of business, such as "Pharmacy"; empty when none was chosen. */
  businessType: z.string(),
});
export const PosSession = z.object({
  user: z.object({
    id: z.string(),
    username: z.string(),
    displayName: z.string(),
    /** The system admin alone changes the app's theme, logo and name. */
    systemAdmin: z.boolean(),
  }),
  companies: z.array(PosCompany),
});

const hexColour = z.string().regex(/^#[0-9a-f]{6}$/);
/** The app's look, the same for every company: shown on the sign-in screen, so it holds nothing private. */
const PosLoginLink = z.object({ label: z.string(), url: z.string() });
/** The sign-in screen template: a picture on one half with the login box on the other, and an optional footer. */
export const PosLoginTemplate = z.object({
  layout: z.enum(["half", "full"]),
  /** The half the login box sits on, on a wide screen. */
  side: z.enum(["left", "right"]),
  footer: z.boolean(),
  slogan: z.string(),
  text: z.string(),
  links: z.array(PosLoginLink),
});
export const PosTheme = z.object({
  name: z.string(),
  /** An embedded picture (data:image/…); null means the built-in logo. */
  logo: z.string().nullable(),
  /** The light colour logo, for dark backgrounds; null means the other logo is used there too. */
  logoLight: z.string().nullable(),
  /** "#rrggbb"; null means the app's built-in colour. */
  primaryColor: z.string().nullable(),
  shadeColor: z.string().nullable(),
  login: PosLoginTemplate,
  /** The sign-in picture, embedded (data:image/…); null means the theme's colours fill that half. */
  loginImage: z.string().nullable(),
});
export const PosLoginTemplateInput = z.object({
  layout: z.enum(["half", "full"]),
  side: z.enum(["left", "right"]),
  footer: z.boolean(),
  slogan: z.string().trim().max(60),
  text: z.string().trim().max(160),
  links: z.array(z.object({ label: z.string().trim().min(1).max(30), url: z.string().trim().min(1).max(200) })).max(3),
  /** A new picture, null for no picture, or left out to keep the current one. */
  image: z
    .string()
    .max(600_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)
    .nullable()
    .optional(),
});
export const PosThemeInput = z.object({
  name: z.string().trim().min(1).max(40),
  primaryColor: hexColour.nullable(),
  shadeColor: hexColour.nullable(),
  /** A new picture, null for the built-in logo, or left out to keep the current one. */
  logo: z
    .string()
    .max(280_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)
    .nullable()
    .optional(),
  /** The light colour logo for dark backgrounds: a new picture, null for none, or left out to keep the current one. */
  logoLight: z
    .string()
    .max(280_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)
    .nullable()
    .optional(),
});

export const PosBranch = z.object({ id: z.string(), companyId: z.string(), name: z.string() });

/** One printout's template, as the website's Settings → Print template keeps it for the branch. */
export const PosPrintTemplate = z.object({
  heading: z.string(),
  footer: z.string(),
  showLogo: z.boolean(),
  /** Whether the printout carries Arabic beside the English. */
  printArabic: z.boolean(),
  printQrCode: z.boolean(),
  qrCodePlace: z.enum(["top", "bottom"]),
  /** Whether the printout is shown for a look before it prints. */
  printPreview: z.boolean(),
  /** False when the branch switched this printout (Kitchen or Delivery) off. */
  enabled: z.boolean(),
});
const PosPrintTemplateInput = z.object({
  heading: text(80),
  footer: text(200),
  /** Left out by builds that have no Print Logo switch; the saved choice then stays. */
  showLogo: z.boolean().optional(),
  /** Left out by builds that have no Print preview switch; the saved choice then stays. */
  printPreview: z.boolean().optional(),
  /** Left out by builds that have no Print Arabic switch; the saved choice then stays. */
  printArabic: z.boolean().optional(),
  /** Left out by builds that have no Kitchen / Delivery switch; the saved choice then stays. */
  enabled: z.boolean().optional(),
  printQrCode: z.boolean(),
  qrCodePlace: z.enum(["top", "bottom"]),
});

export const PosSettings = z.object({
  sellNegativeStock: z.boolean(),
  menuView: z.enum(["groups", "items"]),
  currency: z.string(),
  taxPercent: z.number(),
  taxIncludedInPrices: z.boolean(),
  enabledPaymentMethods: z.array(z.string()),
  cashNoteButtons: z.boolean(),
  printing: z.object({ pos: PosPrintTemplate, kitchen: PosPrintTemplate, delivery: PosPrintTemplate }),
  /** How many item or group cards the till shows in a row, 2 to 6. */
  cardsPerRow: z.number(),
  /** The columns of the customer screen. */
  displayLayout: z.enum(["item_qty_price", "item_unit_qty_price", "compact"]),
  /** After a sale: print at once without the receipt screen, or show the print slip. */
  checkoutPrintMode: z.enum(["direct", "slip"]),
  /** The branch's ads page for the customer screen while no order is open; "" for none. */
  adsUrl: z.string(),
  /** How the ads share the customer screen with the order: their size, when they run and their side. */
  adsSize: z.enum(["full", "half"]),
  adsRun: z.enum(["idle", "always"]),
  adsSide: z.enum(["left", "right"]),
  /** No ads at this branch, though its link is kept. */
  adsOff: z.boolean(),
  /** Seconds to wait after an order ends before the ads come back. */
  adsWaitSeconds: z.number(),
  /** A thank-you with the total on the customer screen after each sale. */
  thankYou: z.boolean(),
});

export const PosProduct = z.object({
  id: z.string(),
  name: z.string(),
  /** The item's and its group's names in Arabic; empty when none was entered. */
  nameAr: z.string(),
  categoryAr: z.string(),
  category: z.string(),
  price: z.number(),
  /** Whether the price already contains VAT. */
  isIncludeVat: z.boolean(),
  /** A web address, or a path on the BeanzPOS website. */
  photo: z.string().nullable(),
  description: z.string(),
  ingredients: z.array(z.string()),
  /** The open branch's count; null when the item's stock is not counted. */
  stock: z.number().nullable(),
  stockUnit: z.string(),
  stockPerUnit: z.number(),
  /** What a till finds the item by; each is empty when the item has none. */
  code: z.string(),
  barcode: z.string(),
  internationalCode: z.string(),
  qrCode: z.string(),
  /** The shared item this is one choice of, its Arabic name and the choice's name; each empty for an item sold on its own. */
  variantItem: z.string(),
  variantItemAr: z.string(),
  variantName: z.string(),
});

/** An offer, flat: only the fields of its kind are set. */
export const PosPromotion = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["percent_off", "buy_x_get_y", "amount_off_order"]),
  percent: z.number().nullable(),
  buy: z.number().nullable(),
  free: z.number().nullable(),
  percentOff: z.number().nullable(),
  amount: z.number().nullable(),
  minOrder: z.number().nullable(),
  scope: z.enum(["all", "category", "product"]).nullable(),
  scopeCategory: z.string().nullable(),
  scopeProductId: z.string().nullable(),
});

export const PosDiscount = z.object({ id: z.string(), name: z.string(), type: z.enum(["percent", "amount"]), value: z.number() });

const customerCard = z.object({
  membershipLevel: z.string().optional(),
  loyaltyPoints: z.number().optional(),
  prepaidBalance: z.number().optional(),
});
const customerFields = {
  mobile: text(40),
  name: text(200),
  table: text(200).optional(),
  takeaway: z.boolean().optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  card: customerCard.optional(),
};
/** Packs scanned onto a line: the batch and expiry read from each pack's QR code. */
const packs = z.array(z.object({ batch: z.string().max(40), expiry: z.string().max(10) })).max(200).optional();
const draftExtras = {
  discount: z.object({ id: z.string(), name: text(200), type: z.enum(["percent", "amount"]), value: money }).optional(),
  customerDiscountApplied: z.boolean().optional(),
};

/** The open order as the till holds it. */
export const PosDraft = z.object({
  customer: z.object(customerFields),
  lines: z
    .array(z.object({ id: text(100), name: text(300), quantity: z.number().positive().max(100000), unitPrice: money, taxIncluded: z.boolean().optional(), packs }))
    .min(1)
    .max(500),
  ...draftExtras,
});

export const PosHeldOrder = z.object({
  id: z.string(),
  reference: z.string(),
  total: z.number(),
  heldAt: z.iso.datetime({ offset: true }),
  customer: z.object(customerFields),
  lines: z.array(z.object({ id: z.string(), name: z.string(), quantity: z.number(), unitPrice: z.number(), taxIncluded: z.boolean().optional(), packs })),
  ...draftExtras,
});

export const PosTill = z.object({
  settings: PosSettings,
  products: z.array(PosProduct),
  promotions: z.array(PosPromotion),
  discounts: z.array(PosDiscount),
  tables: z.array(z.object({ id: z.string(), name: z.string() })),
  heldOrders: z.array(PosHeldOrder),
});

export const PosCheckoutInput = BranchScope.extend({
  /** One id per attempt of an order, so a repeated request never saves a second sale. */
  requestId: id,
  /** The selling device. A sale without an approved device is refused. */
  deviceId: deviceId.optional(),
  /** The Net Total the cashier saw. */
  expectedTotal: money,
  payment: z.object({
    method: z.enum(["cash", "visa", "mastercard", "bank_transfer"]),
    tendered: money,
    reference: text(100).optional(),
  }),
  draft: z.object({
    customer: z.object(customerFields),
    lines: z
      .array(z.object({ id, name: text(300), quantity: z.number().int().positive().max(100000), unitPrice: money, taxIncluded: z.boolean().optional(), packs }))
      .min(1)
      .max(500)
      .refine((lines) => new Set(lines.map((line) => line.id)).size === lines.length),
    ...draftExtras,
  }),
});

export const PosSale = z.object({
  id: z.string(),
  invoiceNumber: z.string(),
  soldAt: z.iso.datetime({ offset: true }),
  cashierName: z.string(),
  currency: z.string(),
  customerName: z.string(),
  customerMobile: z.string(),
  /** "Takeaway", the table's name, or empty. */
  service: z.string(),
  lines: z.array(z.object({ id: z.string(), name: z.string(), quantity: z.number(), unitPrice: z.number(), discount: z.number(), total: z.number() })),
  itemCount: z.number(),
  subtotal: z.number(),
  /** `offer` is true for an item offer and absent for a discount. */
  discounts: z.array(z.object({ name: z.string(), amount: z.number(), offer: z.boolean().optional() })),
  tax: z.number(),
  taxPercent: z.number(),
  total: z.number(),
  payments: z.array(
    z.object({ method: z.string(), platform: z.string(), amount: z.number(), tendered: z.number(), change: z.number(), reference: z.string() }),
  ),
});

export const PosSettingsInput = BranchScope.extend({
  sellNegativeStock: z.boolean(),
  menuView: z.enum(["groups", "items"]),
  currency: z.enum(["SAR", "USD", "INR"]),
  taxPercent: z.number().min(0).max(100),
  taxIncludedInPrices: z.boolean(),
  enabledPaymentMethods: z.array(z.enum(["cash", "visa", "mastercard", "bank_transfer"])).max(4),
  cashNoteButtons: z.boolean(),
  /** Left out by builds that have no print templates; the saved templates then stay as they are. */
  printing: z.object({ pos: PosPrintTemplateInput, kitchen: PosPrintTemplateInput, delivery: PosPrintTemplateInput }).optional(),
  /** Left out by builds that do not show these; the saved choices then stay as they are. */
  cardsPerRow: z.number().int().min(2).max(6).optional(),
  displayLayout: z.enum(["item_qty_price", "item_unit_qty_price", "compact"]).optional(),
  checkoutPrintMode: z.enum(["direct", "slip"]).optional(),
  /** Ignored: the ads link is set on the website's Branches page. Kept so older builds that send it still save. */
  adsUrl: z.string().max(300).optional(),
  /** Left out by builds that have no ads choices; the saved choices then stay as they are. */
  adsSize: z.enum(["full", "half"]).optional(),
  adsRun: z.enum(["idle", "always"]).optional(),
  adsSide: z.enum(["left", "right"]).optional(),
  adsOff: z.boolean().optional(),
  adsWaitSeconds: z.number().int().min(0).max(60).optional(),
  thankYou: z.boolean().optional(),
});

export const PosStockInput = BranchScope.extend({
  type: z.enum(["stock_in", "stock_out"]),
  productId: id,
  quantity: z.number().positive().max(1_000_000),
  reason: text(100),
  note: text(500),
});
export const PosStockResult = z.object({
  reference: z.string(),
  /** Pieces added (or, negative, removed); null when not reported. */
  stockChange: z.number().nullable(),
  stockAfter: z.number().nullable(),
});

export const PosReportInput = BranchScope.extend({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  /** One branch of the report; left out for every branch the user may see. */
  onlyBranchId: id.optional(),
  /** The same period as calendar days on the till, for purchases, which carry a date and no time. Left out by older builds. */
  fromDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export const PosReport = z.object({
  branches: z.array(z.object({ id: z.string(), name: z.string() })),
  sales: z.array(PosSale.extend({ branchId: z.string() })),
  stock: z.array(
    z.object({
      id: z.string(),
      branchId: z.string(),
      type: z.enum(["stock_in", "stock_out"]),
      productName: z.string(),
      quantity: z.number(),
      unit: z.string(),
      stockChange: z.number().nullable(),
      reason: z.string(),
      at: z.iso.datetime({ offset: true }),
      by: z.string(),
    }),
  ),
  /** Sales returns made in the period. */
  returns: z.array(
    z.object({
      id: z.string(),
      branchId: z.string(),
      returnNumber: z.string(),
      returnedAt: z.iso.datetime({ offset: true }),
      invoiceNumber: z.string(),
      cashierName: z.string(),
      reason: z.string(),
      total: z.number(),
      /** The money given back, by the name of how it was paid. */
      refunds: z.array(z.object({ name: z.string(), amount: z.number() })),
    }),
  ),
  /** Purchases dated in the period; null when the user may not open Purchase or the days were not sent. */
  purchases: z
    .array(
      z.object({
        id: z.string(),
        branchId: z.string(),
        purchaseNumber: z.string(),
        purchaseDate: z.string(),
        supplierName: z.string(),
        total: z.number(),
        paid: z.number(),
      }),
    )
    .nullable(),
});

/** A sale made without internet, sent later exactly as it was sold and printed. */
export const PosOfflineSale = z.object({
  requestId: id,
  invoiceNumber: z.string().regex(/^OFF-[A-Z0-9]{4}-\d{6}$/),
  soldAt: z.iso.datetime({ offset: true }),
  currency: z.enum(["SAR", "USD", "INR"]),
  customer: z.object({ mobile: text(40), name: text(200), table: text(200).optional(), takeaway: z.boolean().optional() }),
  lines: z
    .array(z.object({ id, name: text(300), quantity: z.number().int().positive().max(100000), unitPrice: money, discount: money, total: money, packs }))
    .min(1)
    .max(500)
    .refine((lines) => new Set(lines.map((line) => line.id)).size === lines.length),
  discounts: z
    .array(
      z.object({
        source: z.enum(["offer", "order_discount", "customer_discount"]),
        name: text(200),
        amount: money,
        lineId: id.optional(),
        promotionId: id.optional(),
        discountOptionId: id.optional(),
        type: z.enum(["percent", "amount"]).optional(),
        value: money.optional(),
      }),
    )
    .max(600),
  itemCount: z.number().int().positive().max(100_000_000),
  subtotal: money,
  discountTotal: money,
  tax: money,
  taxPercent: z.number().min(0).max(100),
  total: money,
  payment: z
    .object({
      method: z.enum(["cash", "visa", "mastercard", "bank_transfer"]),
      amount: money,
      tendered: money,
      change: money,
      reference: text(100).optional(),
    })
    .nullable(),
});
export const PosOfflineSaleInput = BranchScope.extend({ sale: PosOfflineSale, deviceId: deviceId.optional() });
export const PosOfflineSaleResult = z.object({
  /** The number the sale is saved under. */
  invoiceNumber: z.string(),
  /** True when the server already had this sale. */
  alreadySaved: z.boolean(),
});

/** Looking a customer up by the mobile number typed in Customer Details. */
export const PosCustomerLookupInput = z.object({ companyId: id, mobile: z.string().trim().min(3).max(40) });
/** `found` false means the company has no customer with that number; the name is then empty. */
export const PosCustomerLookup = z.object({ found: z.boolean(), name: z.string() });

/** Continue in Customer Details: the number, and the name typed for it, which may be empty. */
export const PosCustomerKeepInput = PosCustomerLookupInput.extend({ name: z.string().trim().max(200) });
/** `found`: the number was a customer already, whose saved name is given. `saved`: it was new and is now a customer. Neither: the name is still needed. */
export const PosCustomerKept = z.object({ found: z.boolean(), saved: z.boolean(), name: z.string() });

/** A cashier's shift: opened with the cash in the drawer, closed by counting it. */
export const PosShift = z.object({
  id: z.string(),
  branchId: z.string(),
  cashierName: z.string(),
  status: z.enum(["open", "closed"]),
  openedAt: z.iso.datetime({ offset: true }),
  closedAt: z.iso.datetime({ offset: true }).nullable(),
  openingCash: z.number(),
  salesCount: z.number(),
  salesTotal: z.number(),
  /** One amount per payment method's code, or per delivery platform's name. */
  payments: z.array(z.object({ name: z.string(), amount: z.number() })),
  cashSales: z.number(),
  /** Cash paid out of this cash box for purchases during the shift. */
  cashPurchases: z.number().optional(),
  /** The opening cash plus the cash sales. */
  expectedCash: z.number(),
  /** Null while the shift is open. */
  countedCash: z.number().nullable(),
  /** Counted minus expected; null while the shift is open. */
  difference: z.number().nullable(),
  note: z.string(),
  /** The cashier whose handed-over cash opened this shift; null when the opening cash was typed. */
  openedFromName: z.string().nullable(),
  /** Where the cash went at closing; null while open and for shifts closed before handovers existed. */
  handover: z
    .object({
      kind: z.enum(["collected", "transferred"]),
      toName: z.string(),
      /** A transfer is pending until the next cashier confirms it when opening their shift. */
      status: z.enum(["pending", "received"]),
      receivedCash: z.number().nullable(),
      /** Received minus handed over. */
      receivedDifference: z.number().nullable(),
      /** What a manager or admin corrected the handed-over cash to; null when never corrected. */
      correctedCash: z.number().nullable(),
      correctionReason: z.string(),
      correctedByName: z.string().nullable(),
    })
    .nullable(),
  /** The manager or admin who force closed the shift; null when the cashier closed it. */
  closedByName: z.string().nullable(),
  /** The cashier refused on the till because this shift was still open there; null when nobody was. */
  refusedName: z.string().nullable(),
});
/** The caller's own open shift in the branch (null when none is open), and cash handed to them that waits for their confirmation. */
export const PosShiftState = z.object({
  shift: PosShift.nullable(),
  incoming: z
    .object({
      shiftId: z.string(),
      fromName: z.string(),
      /** What the cashier opens with, exactly: the corrected amount when a manager corrected it, else what was counted. */
      amount: z.number(),
      countedCash: z.number(),
      correctedByName: z.string().nullable(),
      reason: z.string(),
      closedAt: z.iso.datetime({ offset: true }),
    })
    .nullable(),
  /** Cash the caller handed to the next cashier that is not confirmed yet; they take it back instead of opening another shift. */
  outgoing: z
    .object({ shiftId: z.string(), toName: z.string(), amount: z.number(), closedAt: z.iso.datetime({ offset: true }) })
    .nullable(),
  /** Another cashier's shift still open on this device (sent `deviceId`); nobody else opens one there until it is closed. */
  deviceShift: z
    .object({
      id: z.string(),
      cashierName: z.string(),
      openedAt: z.iso.datetime({ offset: true }),
      /** True once a cashier was refused on the device because of this shift; only then is it force closed. */
      refused: z.boolean(),
    })
    .nullable(),
});
export const PosShiftStateInput = BranchScope.extend({ deviceId: deviceId.optional() });
/** With `fromShiftId`, the cashier confirms the cash handed over by that shift; the opening cash must be exactly that amount. */
export const PosShiftOpenInput = BranchScope.extend({ openingCash: money, fromShiftId: id.optional(), deviceId: deviceId.optional() });
const approvalCode = z.string().trim().regex(/^\d{6}$/);
export const PosShiftCloseInput = BranchScope.extend({
  countedCash: money,
  note: text(300).optional(),
  /** Who takes the cash: an authorized person with their authenticator code, or the next cashier. */
  handover: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("collected"), userId: id, code: approvalCode }),
      z.object({ kind: z.literal("transferred"), userId: id }),
    ])
    .optional(),
});
const handover = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("collected"), userId: id, code: approvalCode }),
  z.object({ kind: z.literal("transferred"), userId: id }),
]);
/** Cash handed to a next cashier that still waits for them, as an admin or manager sees it. */
export const PosHandover = z.object({
  shiftId: z.string(),
  fromName: z.string(),
  toName: z.string(),
  amount: z.number(),
  countedCash: z.number(),
  correctedByName: z.string().nullable(),
  reason: z.string(),
  closedAt: z.iso.datetime({ offset: true }),
});
/** The closing cashier takes back cash the next cashier has not confirmed, and carries on with the same shift. */
export const PosHandoverTakeBackInput = BranchScope.extend({ shiftId: id, deviceId: deviceId.optional() });
export const PosHandovers = z.object({ handovers: z.array(PosHandover) });
/** An admin or manager sets the cash found in the cash box, with the reason it differs. */
export const PosHandoverFixInput = BranchScope.extend({ shiftId: id, amount: money, reason: z.string().trim().min(1).max(300) });
export const PosForceShiftInput = BranchScope.extend({ shiftId: id });
/** An admin or manager closes a shift its cashier left open, with the cash counted in the drawer. */
export const PosForceCloseInput = PosForceShiftInput.extend({ countedCash: money, note: text(300).optional(), handover });
/** With `shiftId`, the people a manager may give the cash of that cashier's shift to when force closing it. */
export const PosShiftPeopleInput = BranchScope.extend({ shiftId: id.optional() });
const person = z.object({ id: z.string(), name: z.string() });
export const PosShiftPeople = z.object({
  /** Authorized persons; `ready` once their authenticator is set up. */
  collectors: z.array(person.extend({ ready: z.boolean() })),
  cashiers: z.array(person),
});
export const CompanyScope = z.object({ companyId: id });
/** `allowed`: the caller may collect cash in this company. `ready`: their authenticator is set up. */
export const PosAuthenticator = z.object({ allowed: z.boolean(), ready: z.boolean() });
/** The key to type into the authenticator app, and the link that adds it on the same phone. */
export const PosAuthenticatorSetup = z.object({ secret: z.string(), link: z.string() });
export const PosAuthenticatorConfirmInput = CompanyScope.extend({ code: approvalCode });
export const PosShiftListInput = BranchScope.extend({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  /** One branch; left out for every branch the user may see. */
  onlyBranchId: id.optional(),
  /** "yes" for the caller's own shifts only, whatever their role. */
  own: z.literal("yes").optional(),
});
export const PosShiftList = z.object({ shifts: z.array(PosShift) });
/** For an admin or manager: the branches with a shift open right now. `own` marks the caller's own shift. */
export const PosOpenShifts = z.object({
  branches: z.array(
    z.object({ branchId: z.string(), branchName: z.string(), shifts: z.array(PosShift.extend({ own: z.boolean() })) }),
  ),
});

/** Sales Return. The invoice a cashier typed, with what is still left to return on it. */
export const PosReturnFindInput = BranchScope.extend({ invoiceNumber: z.string().trim().min(1).max(40) });
export const PosReturnableSale = z.object({
  id: z.string(),
  branchId: z.string(),
  invoiceNumber: z.string(),
  soldAt: z.iso.datetime({ offset: true }),
  cashierName: z.string(),
  currency: z.string(),
  customerName: z.string().optional(),
  /** Net Total the customer paid. */
  total: z.number(),
  returnedTotal: z.number(),
  lines: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      quantity: z.number(),
      returnedQuantity: z.number(),
      unitPrice: z.number(),
      lineSubtotal: z.number(),
      lineTotal: z.number(),
      vat: z.number(),
    }),
  ),
  payments: z.array(z.object({ id: z.string(), method: z.string(), name: z.string(), amount: z.number(), refunded: z.number() })),
});
/** `sale` is null when the branch has no such invoice. */
export const PosReturnFound = z.object({ sale: PosReturnableSale.nullable() });
export const PosReturnInput = BranchScope.extend({
  saleId: id,
  lines: z.array(z.object({ lineId: id, quantity: z.number().positive().max(1_000_000) })).min(1).max(500),
  reason: z.string().trim().min(1).max(100),
  note: text(300),
  /** The refund the cashier saw; the server refuses the return when its own figure differs. */
  expectedTotal: money,
  /** One id per attempt, so a retry after a lost reply saves the return once. */
  requestId: id,
});
export const PosSaleReturn = z.object({
  id: z.string(),
  branchId: z.string(),
  returnNumber: z.string(),
  returnedAt: z.iso.datetime({ offset: true }),
  invoiceNumber: z.string(),
  cashierName: z.string(),
  reason: z.string(),
  note: z.string(),
  currency: z.string(),
  total: z.number(),
  lines: z.array(z.object({ name: z.string(), quantity: z.number(), total: z.number() })),
  refunds: z.array(z.object({ name: z.string(), amount: z.number() })),
});

/** Purchase: what the branch bought from a supplier. Cash is paid out of an open shift's cash box. */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const PosRawMaterial = z.object({
  id: z.string(),
  name: z.string(),
  /** The unit it was last bought in; a new line starts with it. */
  unit: z.string(),
});
export const PosPurchaseSetup = z.object({
  /** What a purchase buys, such as milk, beans or tissue; not the items the till sells. */
  materials: z.array(PosRawMaterial),
  /** The units (UOM) a line can be bought in. */
  units: z.array(z.string()),
  /** The branch's open shifts, with what each cash box should hold now. */
  cashBoxes: z.array(z.object({ shiftId: z.string(), cashierName: z.string(), cash: z.number() })),
  taxPercent: z.number(),
  currency: z.string(),
});
export const PosPurchaseNewItemInput = BranchScope.extend({
  name: z.string().trim().min(1).max(120),
  /** One of the setup's `units`. */
  unit: z.string().min(1).max(20),
});
export const PosPurchaseNewItem = z.object({ material: PosRawMaterial });
export const PosPurchaseListInput = BranchScope.extend({ from: day, to: day });
export const PosPurchaseInput = BranchScope.extend({
  supplierName: z.string().trim().min(1).max(120),
  purchaseDate: day,
  /** The supplier's discount on the whole invoice, as an amount. */
  discount: money,
  taxPercent: z.number().min(0).max(100),
  /** Older app versions: one choice for the whole invoice, taken by every line that has no `taxIncluded`. */
  pricesIncludeTax: z.boolean().optional(),
  /** `amount` is what the whole line cost; the unit price is worked out from it. `taxIncluded` true: the amount already contains the tax; false adds it on top. */
  lines: z.array(z.object({ materialId: id, unit: z.string().min(1).max(20), quantity: z.number().positive().max(1_000_000), amount: z.number().positive().max(1_000_000_000), taxIncluded: z.boolean().optional() })).min(1).max(300),
  payments: z
    .array(
      z.object({
        method: z.enum(["cash", "visa", "mastercard", "bank_transfer"]),
        amount: z.number().positive().max(1_000_000_000),
        reference: text(60),
        /** Cash only: the open shift whose cash box paid. */
        shiftId: id.optional(),
      }),
    )
    .max(20),
  /** The Net Total the user saw; the server refuses the purchase when its own figure differs. */
  expectedTotal: money,
  /** One id per attempt, so a retry after a lost reply saves the purchase once. */
  requestId: id,
});
export const PosPurchase = z.object({
  id: z.string(),
  branchId: z.string(),
  purchaseNumber: z.string(),
  purchaseDate: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  createdByName: z.string(),
  supplierName: z.string(),
  currency: z.string(),
  subtotal: z.number(),
  discount: z.number(),
  taxPercent: z.number(),
  pricesIncludeTax: z.boolean(),
  tax: z.number(),
  total: z.number(),
  paid: z.number(),
  /** `taxIncluded`: the line's total already contains the tax. */
  lines: z.array(z.object({ name: z.string(), quantity: z.number(), unit: z.string(), unitPrice: z.number(), total: z.number(), taxIncluded: z.boolean() })),
  /** `method` is a payment method's code; `cashBox` names the cashier whose box paid cash, else empty. */
  payments: z.array(z.object({ method: z.string(), amount: z.number(), reference: z.string(), cashBox: z.string() })),
  /** Pictures or PDFs of the supplier's bill. `type` is the file's MIME type; `url` opens it for about an hour. */
  attachments: z.array(z.object({ id: z.string(), name: z.string(), type: z.string(), url: z.string() })),
});
/** A picture of the supplier's bill for a saved purchase, sent as base64 text. */
export const PosPurchaseFileInput = z.object({
  companyId: id,
  purchaseId: id,
  name: z.string().trim().min(1).max(120),
  type: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
  /** The file's bytes as base64, without a `data:` prefix. */
  data: z.string().min(1).max(900_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export const PosPurchaseFileRemoveInput = z.object({ companyId: id, purchaseId: id, attachmentId: id });
/** One more payment for a saved purchase that still has an amount due. */
export const PosPurchasePayInput = z.object({
  companyId: id,
  purchaseId: id,
  method: z.enum(["cash", "visa", "mastercard", "bank_transfer"]),
  /** Never more than what is still due. */
  amount: z.number().positive().max(1_000_000_000),
  reference: text(60),
  /** Cash only: the open shift of the purchase's branch whose cash box paid. */
  shiftId: id.optional(),
  /** One id per attempt, so a retry after a lost reply pays once. */
  requestId: id,
});
export const PosPurchases = z.object({ purchases: z.array(PosPurchase) });
