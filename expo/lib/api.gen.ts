// lovable-skill: expo-backend-api@14. Generated from src/routes/api/public/ by `bun run gen:api`; do not edit.
import { api, setTokenProvider } from "./lovable-api";
import { getAccessToken } from "./api-auth";

export { ApiError } from "./lovable-api";

setTokenProvider(getAccessToken);

// An enum value in a response that this build was not generated with reaches screens as this literal.
export const UNKNOWN_ENUM_VALUE = "__unknown__";

interface EnumShape {
  enum?: unknown[];
  props?: Record<string, EnumShape>;
  items?: EnumShape;
  anyOf?: Record<string, EnumShape>;
}

function _knownEnums(value: unknown, shape: EnumShape): unknown {
  if (shape.enum) return shape.enum.includes(value) ? value : UNKNOWN_ENUM_VALUE;
  if (shape.anyOf) {
    const branch = shape.anyOf[value === null ? "null" : Array.isArray(value) ? "array" : typeof value];
    return branch ? _knownEnums(value, branch) : value;
  }
  if (Array.isArray(value)) {
    const items = shape.items;
    return items ? value.map((item) => _knownEnums(item, items)) : value;
  }
  if (value !== null && typeof value === "object" && shape.props) {
    const record = value as Record<string, unknown>;
    for (const [key, prop] of Object.entries(shape.props)) {
      if (Object.prototype.hasOwnProperty.call(record, key)) record[key] = _knownEnums(record[key], prop);
    }
  }
  return value;
}

export interface AddPosPurchaseItemInput {
  companyId: string;
  branchId: string;
  name: string;
  unit: string;
}
export interface AddPosPurchaseItemOutput {
  material: {
    id: string;
    name: string;
    unit: string;
  };
}
/** Adds a raw material (such as milk or tissue) that is not in the list yet, so it can be put on a purchase; a name the company already has gives that one back. */
export function addPosPurchaseItem(input: AddPosPurchaseItemInput): Promise<AddPosPurchaseItemOutput> {
  return api.post<AddPosPurchaseItemOutput>(`/api/public/pos/purchase/item`, input);
}

export interface AttachPosPurchaseFileInput {
  companyId: string;
  purchaseId: string;
  name: string;
  type: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  data: string;
}
export interface AttachPosPurchaseFileOutput {
  id: string;
  branchId: string;
  purchaseNumber: string;
  purchaseDate: string;
  createdAt: string;
  createdByName: string;
  supplierName: string;
  currency: string;
  subtotal: number;
  discount: number;
  taxPercent: number;
  pricesIncludeTax: boolean;
  tax: number;
  total: number;
  paid: number;
  lines: {
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    total: number;
    taxIncluded: boolean;
  }[];
  payments: {
    method: string;
    amount: number;
    reference: string;
    cashBox: string;
  }[];
  attachments: {
    id: string;
    name: string;
    type: string;
    url: string;
  }[];
}
/** Keeps a picture or PDF of the supplier's bill with a saved purchase (up to 5 per purchase). Answers the purchase as it is now. */
export function attachPosPurchaseFile(input: AttachPosPurchaseFileInput): Promise<AttachPosPurchaseFileOutput> {
  return api.post<AttachPosPurchaseFileOutput>(`/api/public/pos/purchase/file`, input);
}

export interface ChangePosStockInput {
  companyId: string;
  branchId: string;
  type: "stock_in" | "stock_out";
  productId: string;
  quantity: number;
  reason: string;
  note: string;
}
export interface ChangePosStockOutput {
  reference: string;
  stockChange: number | null;
  stockAfter: number | null;
}
/** Stock In or Stock Out for one item at the branch. Admins only. */
export function changePosStock(input: ChangePosStockInput): Promise<ChangePosStockOutput> {
  return api.post<ChangePosStockOutput>(`/api/public/pos/stock`, input);
}

export interface CheckoutPosOrderInput {
  companyId: string;
  branchId: string;
  requestId: string;
  deviceId?: string;
  expectedTotal: number;
  payment: {
    method: "cash" | "visa" | "mastercard" | "bank_transfer";
    tendered: number;
    reference?: string;
  };
  draft: {
    customer: {
      mobile: string;
      name: string;
      table?: string;
      takeaway?: boolean;
      discountPercent?: number;
      card?: {
        membershipLevel?: string;
        loyaltyPoints?: number;
        prepaidBalance?: number;
      };
    };
    /**
     * @minItems 1
     * @maxItems 500
     */
    lines: {
      id: string;
      name: string;
      quantity: number;
      unitPrice: number;
      taxIncluded?: boolean;
      /**
       * @maxItems 200
       */
      packs?: {
        batch: string;
        expiry: string;
      }[];
    }[];
    discount?: {
      id: string;
      name: string;
      type: "percent" | "amount";
      value: number;
    };
    customerDiscountApplied?: boolean;
  };
}
export interface CheckoutPosOrderOutput {
  id: string;
  invoiceNumber: string;
  soldAt: string;
  cashierName: string;
  currency: string;
  customerName: string;
  customerMobile: string;
  service: string;
  lines: {
    id: string;
    name: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    total: number;
  }[];
  itemCount: number;
  subtotal: number;
  discounts: {
    name: string;
    amount: number;
    offer?: boolean;
  }[];
  tax: number;
  taxPercent: number;
  total: number;
  payments: {
    method: string;
    platform: string;
    amount: number;
    tendered: number;
    change: number;
    reference: string;
  }[];
}
/** Takes payment and saves the sale; the server prices the order again and refuses a total the cashier did not see. */
export function checkoutPosOrder(input: CheckoutPosOrderInput): Promise<CheckoutPosOrderOutput> {
  return api.post<CheckoutPosOrderOutput>(`/api/public/pos/checkout`, input);
}

export interface ClosePosShiftInput {
  companyId: string;
  branchId: string;
  countedCash: number;
  note?: string;
  handover?:
    | {
        kind: "collected";
        userId: string;
        code: string;
      }
    | {
        kind: "transferred";
        userId: string;
      };
}
export interface ClosePosShiftOutput {
  id: string;
  branchId: string;
  cashierName: string;
  status: "open" | "closed" | "__unknown__";
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  salesCount: number;
  salesTotal: number;
  payments: {
    name: string;
    amount: number;
  }[];
  cashSales: number;
  cashPurchases?: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  note: string;
  openedFromName: string | null;
  handover: {
    kind: "collected" | "transferred" | "__unknown__";
    toName: string;
    status: "pending" | "received" | "__unknown__";
    receivedCash: number | null;
    receivedDifference: number | null;
    correctedCash: number | null;
    correctionReason: string;
    correctedByName: string | null;
  } | null;
  closedByName: string | null;
  refusedName: string | null;
}
/** Closes the cashier's open shift with the cash they counted; the answer carries the expected cash and the difference. */
export function closePosShift(input: ClosePosShiftInput): Promise<ClosePosShiftOutput> {
  return api.post<ClosePosShiftOutput>(`/api/public/pos/shift/close`, input).then((data) => _knownEnums(data, {"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}) as ClosePosShiftOutput);
}

export interface ConfirmPosAuthenticatorInput {
  companyId: string;
  code: string;
}
export interface ConfirmPosAuthenticatorOutput {
  allowed: boolean;
  ready: boolean;
}
/** Turns the signed-in user's new authenticator on once they type a code it shows. */
export function confirmPosAuthenticator(input: ConfirmPosAuthenticatorInput): Promise<ConfirmPosAuthenticatorOutput> {
  return api.post<ConfirmPosAuthenticatorOutput>(`/api/public/pos/authenticator/confirm`, input);
}

export interface CorrectPosHandoverInput {
  companyId: string;
  branchId: string;
  shiftId: string;
  amount: number;
  reason: string;
}
export interface CorrectPosHandoverOutput {
  shiftId: string;
  fromName: string;
  toName: string;
  amount: number;
  countedCash: number;
  correctedByName: string | null;
  reason: string;
  closedAt: string;
}
/** An admin or manager sets the cash found in the cash box for a waiting handover, with the reason; the next cashier opens with exactly that amount. */
export function correctPosHandover(input: CorrectPosHandoverInput): Promise<CorrectPosHandoverOutput> {
  return api.post<CorrectPosHandoverOutput>(`/api/public/pos/shift/handovers`, input);
}

export interface FindPosCustomerInput {
  companyId: string;
  mobile: string;
}
export interface FindPosCustomerOutput {
  found: boolean;
  name: string;
}
/** The name of the company's customer with this mobile number, for Customer Details; found is false when there is none. */
export function findPosCustomer(input: FindPosCustomerInput): Promise<FindPosCustomerOutput> {
  return api.get<FindPosCustomerOutput>(`/api/public/pos/customer` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface FindPosReturnSaleInput {
  companyId: string;
  branchId: string;
  invoiceNumber: string;
}
export interface FindPosReturnSaleOutput {
  sale: {
    id: string;
    branchId: string;
    invoiceNumber: string;
    soldAt: string;
    cashierName: string;
    currency: string;
    customerName?: string;
    total: number;
    returnedTotal: number;
    lines: {
      id: string;
      name: string;
      quantity: number;
      returnedQuantity: number;
      unitPrice: number;
      lineSubtotal: number;
      lineTotal: number;
      vat: number;
    }[];
    payments: {
      id: string;
      method: string;
      name: string;
      amount: number;
      refunded: number;
    }[];
  } | null;
}
/** The invoice of the branch a cashier typed, with what is still left to return on it; null when there is none. */
export function findPosReturnSale(input: FindPosReturnSaleInput): Promise<FindPosReturnSaleOutput> {
  return api.get<FindPosReturnSaleOutput>(`/api/public/pos/return` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface ForceClosePosShiftInput {
  companyId: string;
  branchId: string;
  shiftId: string;
  countedCash: number;
  note?: string;
  handover:
    | {
        kind: "collected";
        userId: string;
        code: string;
      }
    | {
        kind: "transferred";
        userId: string;
      };
}
export interface ForceClosePosShiftOutput {
  id: string;
  branchId: string;
  cashierName: string;
  status: "open" | "closed" | "__unknown__";
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  salesCount: number;
  salesTotal: number;
  payments: {
    name: string;
    amount: number;
  }[];
  cashSales: number;
  cashPurchases?: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  note: string;
  openedFromName: string | null;
  handover: {
    kind: "collected" | "transferred" | "__unknown__";
    toName: string;
    status: "pending" | "received" | "__unknown__";
    receivedCash: number | null;
    receivedDifference: number | null;
    correctedCash: number | null;
    correctionReason: string;
    correctedByName: string | null;
  } | null;
  closedByName: string | null;
  refusedName: string | null;
}
/** An admin or manager closes a shift its cashier left open, with the counted cash, giving the cash to an authorized person or the next cashier. */
export function forceClosePosShift(input: ForceClosePosShiftInput): Promise<ForceClosePosShiftOutput> {
  return api.post<ForceClosePosShiftOutput>(`/api/public/pos/shift/force`, input).then((data) => _knownEnums(data, {"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}) as ForceClosePosShiftOutput);
}

export interface GetPosAuthenticatorInput {
  companyId: string;
}
export interface GetPosAuthenticatorOutput {
  allowed: boolean;
  ready: boolean;
}
/** Whether the signed-in user may collect cash in the company and has their authenticator set up. */
export function getPosAuthenticator(input: GetPosAuthenticatorInput): Promise<GetPosAuthenticatorOutput> {
  return api.get<GetPosAuthenticatorOutput>(`/api/public/pos/authenticator` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface GetPosDeviceInput {
  companyId: string;
  branchId: string;
  deviceId: string;
}
export interface GetPosDeviceOutput {
  status: "none" | "pending" | "approved" | "removed" | "__unknown__";
  name: string;
}
/** Whether this device may sell in the branch: not registered, waiting for the admin, approved or removed. */
export function getPosDevice(input: GetPosDeviceInput): Promise<GetPosDeviceOutput> {
  return api.get<GetPosDeviceOutput>(`/api/public/pos/device` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"status":{"enum":["none","pending","approved","removed"]}}}) as GetPosDeviceOutput);
}

export interface GetPosForceShiftInput {
  companyId: string;
  branchId: string;
  shiftId: string;
}
export interface GetPosForceShiftOutput {
  id: string;
  branchId: string;
  cashierName: string;
  status: "open" | "closed" | "__unknown__";
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  salesCount: number;
  salesTotal: number;
  payments: {
    name: string;
    amount: number;
  }[];
  cashSales: number;
  cashPurchases?: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  note: string;
  openedFromName: string | null;
  handover: {
    kind: "collected" | "transferred" | "__unknown__";
    toName: string;
    status: "pending" | "received" | "__unknown__";
    receivedCash: number | null;
    receivedDifference: number | null;
    correctedCash: number | null;
    correctionReason: string;
    correctedByName: string | null;
  } | null;
  closedByName: string | null;
  refusedName: string | null;
}
/** For an admin or manager: the figures of another cashier's open shift in the branch, before force closing it. */
export function getPosForceShift(input: GetPosForceShiftInput): Promise<GetPosForceShiftOutput> {
  return api.get<GetPosForceShiftOutput>(`/api/public/pos/shift/force` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}) as GetPosForceShiftOutput);
}

export interface GetPosPurchaseSetupInput {
  companyId: string;
  branchId: string;
}
export interface GetPosPurchaseSetupOutput {
  materials: {
    id: string;
    name: string;
    unit: string;
  }[];
  units: string[];
  cashBoxes: {
    shiftId: string;
    cashierName: string;
    cash: number;
  }[];
  taxPercent: number;
  currency: string;
}
/** What a new purchase starts from: the company's raw materials, the units, the branch's open cash boxes, its tax and currency. */
export function getPosPurchaseSetup(input: GetPosPurchaseSetupInput): Promise<GetPosPurchaseSetupOutput> {
  return api.get<GetPosPurchaseSetupOutput>(`/api/public/pos/purchase/setup` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface GetPosReportInput {
  companyId: string;
  branchId: string;
  from: string;
  to: string;
  onlyBranchId?: string;
  fromDay?: string;
  toDay?: string;
}
export interface GetPosReportOutput {
  branches: {
    id: string;
    name: string;
  }[];
  sales: {
    id: string;
    invoiceNumber: string;
    soldAt: string;
    cashierName: string;
    currency: string;
    customerName: string;
    customerMobile: string;
    service: string;
    lines: {
      id: string;
      name: string;
      quantity: number;
      unitPrice: number;
      discount: number;
      total: number;
    }[];
    itemCount: number;
    subtotal: number;
    discounts: {
      name: string;
      amount: number;
      offer?: boolean;
    }[];
    tax: number;
    taxPercent: number;
    total: number;
    payments: {
      method: string;
      platform: string;
      amount: number;
      tendered: number;
      change: number;
      reference: string;
    }[];
    branchId: string;
  }[];
  stock: {
    id: string;
    branchId: string;
    type: "stock_in" | "stock_out" | "__unknown__";
    productName: string;
    quantity: number;
    unit: string;
    stockChange: number | null;
    reason: string;
    at: string;
    by: string;
  }[];
  returns: {
    id: string;
    branchId: string;
    returnNumber: string;
    returnedAt: string;
    invoiceNumber: string;
    cashierName: string;
    reason: string;
    total: number;
    refunds: {
      name: string;
      amount: number;
    }[];
  }[];
  purchases:
    | {
        id: string;
        branchId: string;
        purchaseNumber: string;
        purchaseDate: string;
        supplierName: string;
        total: number;
        paid: number;
      }[]
    | null;
}
/** Sales and stock history between two moments: every branch for the company's admin, the open branch otherwise. */
export function getPosReport(input: GetPosReportInput): Promise<GetPosReportOutput> {
  return api.get<GetPosReportOutput>(`/api/public/pos/report` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"stock":{"items":{"props":{"type":{"enum":["stock_in","stock_out"]}}}}}}) as GetPosReportOutput);
}

export interface GetPosSessionOutput {
  user: {
    id: string;
    username: string;
    displayName: string;
    systemAdmin: boolean;
  };
  companies: {
    id: string;
    name: string;
    role: "admin" | "manager" | "cashier" | "__unknown__";
    logo: string | null;
    vatRegistrationNumber: string;
    vatRegistrationName: string;
    businessType: string;
  }[];
}
/** The signed-in user and the companies they may open. */
export function getPosSession(): Promise<GetPosSessionOutput> {
  return api.get<GetPosSessionOutput>(`/api/public/pos/session`).then((data) => _knownEnums(data, {"props":{"companies":{"items":{"props":{"role":{"enum":["admin","manager","cashier"]}}}}}}) as GetPosSessionOutput);
}

export interface GetPosShiftInput {
  companyId: string;
  branchId: string;
  deviceId?: string;
}
export interface GetPosShiftOutput {
  shift: {
    id: string;
    branchId: string;
    cashierName: string;
    status: "open" | "closed" | "__unknown__";
    openedAt: string;
    closedAt: string | null;
    openingCash: number;
    salesCount: number;
    salesTotal: number;
    payments: {
      name: string;
      amount: number;
    }[];
    cashSales: number;
    cashPurchases?: number;
    expectedCash: number;
    countedCash: number | null;
    difference: number | null;
    note: string;
    openedFromName: string | null;
    handover: {
      kind: "collected" | "transferred" | "__unknown__";
      toName: string;
      status: "pending" | "received" | "__unknown__";
      receivedCash: number | null;
      receivedDifference: number | null;
      correctedCash: number | null;
      correctionReason: string;
      correctedByName: string | null;
    } | null;
    closedByName: string | null;
    refusedName: string | null;
  } | null;
  incoming: {
    shiftId: string;
    fromName: string;
    amount: number;
    countedCash: number;
    correctedByName: string | null;
    reason: string;
    closedAt: string;
  } | null;
  outgoing: {
    shiftId: string;
    toName: string;
    amount: number;
    closedAt: string;
  } | null;
  deviceShift: {
    id: string;
    cashierName: string;
    openedAt: string;
    refused: boolean;
  } | null;
}
/** The signed-in cashier's own open shift in the branch, with its sales so far; null when none is open. */
export function getPosShift(input: GetPosShiftInput): Promise<GetPosShiftOutput> {
  return api.get<GetPosShiftOutput>(`/api/public/pos/shift` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"shift":{"anyOf":{"object":{"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}}}}}) as GetPosShiftOutput);
}

export interface GetPosShiftPeopleInput {
  companyId: string;
  branchId: string;
  shiftId?: string;
}
export interface GetPosShiftPeopleOutput {
  collectors: {
    id: string;
    name: string;
    ready: boolean;
  }[];
  cashiers: {
    id: string;
    name: string;
  }[];
}
/** Who the cashier may hand the drawer's cash to when closing: authorized persons, and the branch's other users. */
export function getPosShiftPeople(input: GetPosShiftPeopleInput): Promise<GetPosShiftPeopleOutput> {
  return api.get<GetPosShiftPeopleOutput>(`/api/public/pos/shift/people` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface GetPosThemeOutput {
  name: string;
  logo: string | null;
  logoLight: string | null;
  primaryColor: string | null;
  shadeColor: string | null;
  login: {
    layout: "half" | "full" | "__unknown__";
    side: "left" | "right" | "__unknown__";
    footer: boolean;
    slogan: string;
    text: string;
    links: {
      label: string;
      url: string;
    }[];
  };
  loginImage: string | null;
}
/** The app's name, logos and colours. Open to everyone: the sign-in screen shows them. */
export function getPosTheme(): Promise<GetPosThemeOutput> {
  return api.get<GetPosThemeOutput>(`/api/public/pos/theme`).then((data) => _knownEnums(data, {"props":{"login":{"props":{"layout":{"enum":["half","full"]},"side":{"enum":["left","right"]}}}}}) as GetPosThemeOutput);
}

export interface GetPosTillInput {
  companyId: string;
  branchId: string;
}
export interface GetPosTillOutput {
  settings: {
    sellNegativeStock: boolean;
    menuView: "groups" | "items" | "__unknown__";
    currency: string;
    taxPercent: number;
    taxIncludedInPrices: boolean;
    enabledPaymentMethods: string[];
    cashNoteButtons: boolean;
    printing: {
      pos: {
        heading: string;
        footer: string;
        showLogo: boolean;
        printArabic: boolean;
        printQrCode: boolean;
        qrCodePlace: "top" | "bottom" | "__unknown__";
        printPreview: boolean;
        enabled: boolean;
      };
      kitchen: {
        heading: string;
        footer: string;
        showLogo: boolean;
        printArabic: boolean;
        printQrCode: boolean;
        qrCodePlace: "top" | "bottom" | "__unknown__";
        printPreview: boolean;
        enabled: boolean;
      };
      delivery: {
        heading: string;
        footer: string;
        showLogo: boolean;
        printArabic: boolean;
        printQrCode: boolean;
        qrCodePlace: "top" | "bottom" | "__unknown__";
        printPreview: boolean;
        enabled: boolean;
      };
    };
    cardsPerRow: number;
    displayLayout: "item_qty_price" | "item_unit_qty_price" | "compact" | "__unknown__";
    checkoutPrintMode: "direct" | "slip" | "__unknown__";
    adsUrl: string;
    adsSize: "full" | "half" | "__unknown__";
    adsRun: "idle" | "always" | "__unknown__";
    adsSide: "left" | "right" | "__unknown__";
    adsOff: boolean;
    adsWaitSeconds: number;
    thankYou: boolean;
  };
  products: {
    id: string;
    name: string;
    nameAr: string;
    categoryAr: string;
    category: string;
    price: number;
    isIncludeVat: boolean;
    photo: string | null;
    description: string;
    ingredients: string[];
    stock: number | null;
    stockUnit: string;
    stockPerUnit: number;
    code: string;
    barcode: string;
    internationalCode: string;
    qrCode: string;
    variantItem: string;
    variantItemAr: string;
    variantName: string;
  }[];
  promotions: {
    id: string;
    name: string;
    kind: "percent_off" | "buy_x_get_y" | "amount_off_order" | "__unknown__";
    percent: number | null;
    buy: number | null;
    free: number | null;
    percentOff: number | null;
    amount: number | null;
    minOrder: number | null;
    scope: ("all" | "category" | "product" | "__unknown__") | null;
    scopeCategory: string | null;
    scopeProductId: string | null;
  }[];
  discounts: {
    id: string;
    name: string;
    type: "percent" | "amount" | "__unknown__";
    value: number;
  }[];
  tables: {
    id: string;
    name: string;
  }[];
  heldOrders: {
    id: string;
    reference: string;
    total: number;
    heldAt: string;
    customer: {
      mobile: string;
      name: string;
      table?: string;
      takeaway?: boolean;
      discountPercent?: number;
      card?: {
        membershipLevel?: string;
        loyaltyPoints?: number;
        prepaidBalance?: number;
      };
    };
    lines: {
      id: string;
      name: string;
      quantity: number;
      unitPrice: number;
      taxIncluded?: boolean;
      /**
       * @maxItems 200
       */
      packs?: {
        batch: string;
        expiry: string;
      }[];
    }[];
    discount?: {
      id: string;
      name: string;
      type: "percent" | "amount" | "__unknown__";
      value: number;
    };
    customerDiscountApplied?: boolean;
  }[];
}
/** Everything a branch's till sells with: settings, menu with stock, offers, discounts, tables and held orders. */
export function getPosTill(input: GetPosTillInput): Promise<GetPosTillOutput> {
  return api.get<GetPosTillOutput>(`/api/public/pos/till` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"settings":{"props":{"menuView":{"enum":["groups","items"]},"printing":{"props":{"pos":{"props":{"qrCodePlace":{"enum":["top","bottom"]}}},"kitchen":{"props":{"qrCodePlace":{"enum":["top","bottom"]}}},"delivery":{"props":{"qrCodePlace":{"enum":["top","bottom"]}}}}},"displayLayout":{"enum":["item_qty_price","item_unit_qty_price","compact"]},"checkoutPrintMode":{"enum":["direct","slip"]},"adsSize":{"enum":["full","half"]},"adsRun":{"enum":["idle","always"]},"adsSide":{"enum":["left","right"]}}},"promotions":{"items":{"props":{"kind":{"enum":["percent_off","buy_x_get_y","amount_off_order"]},"scope":{"anyOf":{"string":{"enum":["all","category","product"]}}}}}},"discounts":{"items":{"props":{"type":{"enum":["percent","amount"]}}}},"heldOrders":{"items":{"props":{"discount":{"props":{"type":{"enum":["percent","amount"]}}}}}}}}) as GetPosTillOutput);
}

export interface HoldPosOrderInput {
  companyId: string;
  branchId: string;
  draft: {
    customer: {
      mobile: string;
      name: string;
      table?: string;
      takeaway?: boolean;
      discountPercent?: number;
      card?: {
        membershipLevel?: string;
        loyaltyPoints?: number;
        prepaidBalance?: number;
      };
    };
    /**
     * @minItems 1
     * @maxItems 500
     */
    lines: {
      id: string;
      name: string;
      quantity: number;
      unitPrice: number;
      taxIncluded?: boolean;
      /**
       * @maxItems 200
       */
      packs?: {
        batch: string;
        expiry: string;
      }[];
    }[];
    discount?: {
      id: string;
      name: string;
      type: "percent" | "amount";
      value: number;
    };
    customerDiscountApplied?: boolean;
  };
}
export interface HoldPosOrderOutput {
  id: string;
  reference: string;
  total: number;
  heldAt: string;
  customer: {
    mobile: string;
    name: string;
    table?: string;
    takeaway?: boolean;
    discountPercent?: number;
    card?: {
      membershipLevel?: string;
      loyaltyPoints?: number;
      prepaidBalance?: number;
    };
  };
  lines: {
    id: string;
    name: string;
    quantity: number;
    unitPrice: number;
    taxIncluded?: boolean;
    /**
     * @maxItems 200
     */
    packs?: {
      batch: string;
      expiry: string;
    }[];
  }[];
  discount?: {
    id: string;
    name: string;
    type: "percent" | "amount" | "__unknown__";
    value: number;
  };
  customerDiscountApplied?: boolean;
}
/** Holds the open order at the branch. */
export function holdPosOrder(input: HoldPosOrderInput): Promise<HoldPosOrderOutput> {
  return api.post<HoldPosOrderOutput>(`/api/public/pos/hold`, input).then((data) => _knownEnums(data, {"props":{"discount":{"props":{"type":{"enum":["percent","amount"]}}}}}) as HoldPosOrderOutput);
}

export interface KeepPosCustomerInput {
  companyId: string;
  mobile: string;
  name: string;
}
export interface KeepPosCustomerOutput {
  found: boolean;
  saved: boolean;
  name: string;
}
/** Continue in Customer Details: uses the customer who has this mobile number, or saves a new number with its name as a customer. */
export function keepPosCustomer(input: KeepPosCustomerInput): Promise<KeepPosCustomerOutput> {
  return api.post<KeepPosCustomerOutput>(`/api/public/pos/customer`, input);
}

export interface ListPosBranchesInput {
  companyId: string;
}
export interface ListPosBranchesOutput {
  branches: {
    id: string;
    companyId: string;
    name: string;
  }[];
}
/** The branches of a company the user may open. */
export function listPosBranches(input: ListPosBranchesInput): Promise<ListPosBranchesOutput> {
  return api.get<ListPosBranchesOutput>(`/api/public/pos/branches` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface ListPosHandoversInput {
  companyId: string;
  branchId: string;
}
export interface ListPosHandoversOutput {
  handovers: {
    shiftId: string;
    fromName: string;
    toName: string;
    amount: number;
    countedCash: number;
    correctedByName: string | null;
    reason: string;
    closedAt: string;
  }[];
}
/** For an admin or manager: the cash handed to a next cashier in the branch that still waits to be confirmed. */
export function listPosHandovers(input: ListPosHandoversInput): Promise<ListPosHandoversOutput> {
  return api.get<ListPosHandoversOutput>(`/api/public/pos/shift/handovers` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface ListPosOpenShiftsInput {
  companyId: string;
}
export interface ListPosOpenShiftsOutput {
  branches: {
    branchId: string;
    branchName: string;
    shifts: {
      id: string;
      branchId: string;
      cashierName: string;
      status: "open" | "closed" | "__unknown__";
      openedAt: string;
      closedAt: string | null;
      openingCash: number;
      salesCount: number;
      salesTotal: number;
      payments: {
        name: string;
        amount: number;
      }[];
      cashSales: number;
      cashPurchases?: number;
      expectedCash: number;
      countedCash: number | null;
      difference: number | null;
      note: string;
      openedFromName: string | null;
      handover: {
        kind: "collected" | "transferred" | "__unknown__";
        toName: string;
        status: "pending" | "received" | "__unknown__";
        receivedCash: number | null;
        receivedDifference: number | null;
        correctedCash: number | null;
        correctionReason: string;
        correctedByName: string | null;
      } | null;
      closedByName: string | null;
      refusedName: string | null;
      own: boolean;
    }[];
  }[];
}
/** For an admin or manager: the company's branches they may see that have a shift open right now, with each open shift's figures. */
export function listPosOpenShifts(input: ListPosOpenShiftsInput): Promise<ListPosOpenShiftsOutput> {
  return api.get<ListPosOpenShiftsOutput>(`/api/public/pos/shifts/open` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"branches":{"items":{"props":{"shifts":{"items":{"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}}}}}}}) as ListPosOpenShiftsOutput);
}

export interface ListPosPurchasesInput {
  companyId: string;
  branchId: string;
  from: string;
  to: string;
}
export interface ListPosPurchasesOutput {
  purchases: {
    id: string;
    branchId: string;
    purchaseNumber: string;
    purchaseDate: string;
    createdAt: string;
    createdByName: string;
    supplierName: string;
    currency: string;
    subtotal: number;
    discount: number;
    taxPercent: number;
    pricesIncludeTax: boolean;
    tax: number;
    total: number;
    paid: number;
    lines: {
      name: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      total: number;
      taxIncluded: boolean;
    }[];
    payments: {
      method: string;
      amount: number;
      reference: string;
      cashBox: string;
    }[];
    attachments: {
      id: string;
      name: string;
      type: string;
      url: string;
    }[];
  }[];
}
/** The purchases of a date range (both dates included): every branch of the company for its admin, the open branch otherwise. */
export function listPosPurchases(input: ListPosPurchasesInput): Promise<ListPosPurchasesOutput> {
  return api.get<ListPosPurchasesOutput>(`/api/public/pos/purchase` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface ListPosShiftsInput {
  companyId: string;
  branchId: string;
  from: string;
  to: string;
  onlyBranchId?: string;
  own?: "yes";
}
export interface ListPosShiftsOutput {
  shifts: {
    id: string;
    branchId: string;
    cashierName: string;
    status: "open" | "closed" | "__unknown__";
    openedAt: string;
    closedAt: string | null;
    openingCash: number;
    salesCount: number;
    salesTotal: number;
    payments: {
      name: string;
      amount: number;
    }[];
    cashSales: number;
    cashPurchases?: number;
    expectedCash: number;
    countedCash: number | null;
    difference: number | null;
    note: string;
    openedFromName: string | null;
    handover: {
      kind: "collected" | "transferred" | "__unknown__";
      toName: string;
      status: "pending" | "received" | "__unknown__";
      receivedCash: number | null;
      receivedDifference: number | null;
      correctedCash: number | null;
      correctionReason: string;
      correctedByName: string | null;
    } | null;
    closedByName: string | null;
    refusedName: string | null;
  }[];
}
/** Shifts opened between two moments: every cashier's for the company's admin, the caller's own otherwise. */
export function listPosShifts(input: ListPosShiftsInput): Promise<ListPosShiftsOutput> {
  return api.get<ListPosShiftsOutput>(`/api/public/pos/shifts` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"shifts":{"items":{"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}}}}) as ListPosShiftsOutput);
}

export interface OpenPosShiftInput {
  companyId: string;
  branchId: string;
  openingCash: number;
  fromShiftId?: string;
  deviceId?: string;
}
export interface OpenPosShiftOutput {
  id: string;
  branchId: string;
  cashierName: string;
  status: "open" | "closed" | "__unknown__";
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  salesCount: number;
  salesTotal: number;
  payments: {
    name: string;
    amount: number;
  }[];
  cashSales: number;
  cashPurchases?: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  note: string;
  openedFromName: string | null;
  handover: {
    kind: "collected" | "transferred" | "__unknown__";
    toName: string;
    status: "pending" | "received" | "__unknown__";
    receivedCash: number | null;
    receivedDifference: number | null;
    correctedCash: number | null;
    correctionReason: string;
    correctedByName: string | null;
  } | null;
  closedByName: string | null;
  refusedName: string | null;
}
/** Opens the cashier's shift with the cash in the drawer, or with the cash a previous cashier handed over; a shift already open is given back unchanged. */
export function openPosShift(input: OpenPosShiftInput): Promise<OpenPosShiftOutput> {
  return api.post<OpenPosShiftOutput>(`/api/public/pos/shift`, input).then((data) => _knownEnums(data, {"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}) as OpenPosShiftOutput);
}

export interface PayPosPurchaseInput {
  companyId: string;
  purchaseId: string;
  method: "cash" | "visa" | "mastercard" | "bank_transfer";
  amount: number;
  reference: string;
  shiftId?: string;
  requestId: string;
}
export interface PayPosPurchaseOutput {
  id: string;
  branchId: string;
  purchaseNumber: string;
  purchaseDate: string;
  createdAt: string;
  createdByName: string;
  supplierName: string;
  currency: string;
  subtotal: number;
  discount: number;
  taxPercent: number;
  pricesIncludeTax: boolean;
  tax: number;
  total: number;
  paid: number;
  lines: {
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    total: number;
    taxIncluded: boolean;
  }[];
  payments: {
    method: string;
    amount: number;
    reference: string;
    cashBox: string;
  }[];
  attachments: {
    id: string;
    name: string;
    type: string;
    url: string;
  }[];
}
/** Pays some or all of what a saved purchase still owes its supplier; cash comes out of an open shift of the purchase's branch. Answers the purchase as it is now. */
export function payPosPurchase(input: PayPosPurchaseInput): Promise<PayPosPurchaseOutput> {
  return api.post<PayPosPurchaseOutput>(`/api/public/pos/purchase/pay`, input);
}

export interface RecordPosPurchaseInput {
  companyId: string;
  branchId: string;
  supplierName: string;
  purchaseDate: string;
  discount: number;
  taxPercent: number;
  pricesIncludeTax?: boolean;
  /**
   * @minItems 1
   * @maxItems 300
   */
  lines: {
    materialId: string;
    unit: string;
    quantity: number;
    amount: number;
    taxIncluded?: boolean;
  }[];
  /**
   * @maxItems 20
   */
  payments: {
    method: "cash" | "visa" | "mastercard" | "bank_transfer";
    amount: number;
    reference: string;
    shiftId?: string;
  }[];
  expectedTotal: number;
  requestId: string;
}
export interface RecordPosPurchaseOutput {
  id: string;
  branchId: string;
  purchaseNumber: string;
  purchaseDate: string;
  createdAt: string;
  createdByName: string;
  supplierName: string;
  currency: string;
  subtotal: number;
  discount: number;
  taxPercent: number;
  pricesIncludeTax: boolean;
  tax: number;
  total: number;
  paid: number;
  lines: {
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    total: number;
    taxIncluded: boolean;
  }[];
  payments: {
    method: string;
    amount: number;
    reference: string;
    cashBox: string;
  }[];
  attachments: {
    id: string;
    name: string;
    type: string;
    url: string;
  }[];
}
/** Saves a purchase of raw materials from a supplier: cash payments come out of the chosen open shifts' cash boxes; the server refuses a Net Total the user did not see. */
export function recordPosPurchase(input: RecordPosPurchaseInput): Promise<RecordPosPurchaseOutput> {
  return api.post<RecordPosPurchaseOutput>(`/api/public/pos/purchase`, input);
}

export interface RegisterPosDeviceInput {
  companyId: string;
  branchId: string;
  deviceId: string;
  licenseKey: string;
  name: string;
  platform: "android" | "ios" | "web";
}
export interface RegisterPosDeviceOutput {
  status: "none" | "pending" | "approved" | "removed" | "__unknown__";
  name: string;
}
/** Registers this device under the branch's licence key; it sells only after the admin approves it. */
export function registerPosDevice(input: RegisterPosDeviceInput): Promise<RegisterPosDeviceOutput> {
  return api.post<RegisterPosDeviceOutput>(`/api/public/pos/device`, input).then((data) => _knownEnums(data, {"props":{"status":{"enum":["none","pending","approved","removed"]}}}) as RegisterPosDeviceOutput);
}

export interface RemovePosPurchaseFileInput {
  companyId: string;
  purchaseId: string;
  attachmentId: string;
}
export interface RemovePosPurchaseFileOutput {
  id: string;
  branchId: string;
  purchaseNumber: string;
  purchaseDate: string;
  createdAt: string;
  createdByName: string;
  supplierName: string;
  currency: string;
  subtotal: number;
  discount: number;
  taxPercent: number;
  pricesIncludeTax: boolean;
  tax: number;
  total: number;
  paid: number;
  lines: {
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    total: number;
    taxIncluded: boolean;
  }[];
  payments: {
    method: string;
    amount: number;
    reference: string;
    cashBox: string;
  }[];
  attachments: {
    id: string;
    name: string;
    type: string;
    url: string;
  }[];
}
/** Takes an attachment off a saved purchase. Answers the purchase as it is now. */
export function removePosPurchaseFile(input: RemovePosPurchaseFileInput): Promise<RemovePosPurchaseFileOutput> {
  return api.delete<RemovePosPurchaseFileOutput>(`/api/public/pos/purchase/file` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface ResumePosHeldOrderInput {
  companyId: string;
  branchId: string;
  orderId: string;
}
export interface ResumePosHeldOrderOutput {
  id: string;
  reference: string;
  total: number;
  heldAt: string;
  customer: {
    mobile: string;
    name: string;
    table?: string;
    takeaway?: boolean;
    discountPercent?: number;
    card?: {
      membershipLevel?: string;
      loyaltyPoints?: number;
      prepaidBalance?: number;
    };
  };
  lines: {
    id: string;
    name: string;
    quantity: number;
    unitPrice: number;
    taxIncluded?: boolean;
    /**
     * @maxItems 200
     */
    packs?: {
      batch: string;
      expiry: string;
    }[];
  }[];
  discount?: {
    id: string;
    name: string;
    type: "percent" | "amount" | "__unknown__";
    value: number;
  };
  customerDiscountApplied?: boolean;
}
/** Takes a held order off the list and returns it; only one till can resume it. */
export function resumePosHeldOrder(input: ResumePosHeldOrderInput): Promise<ResumePosHeldOrderOutput> {
  return api.post<ResumePosHeldOrderOutput>(`/api/public/pos/resume`, input).then((data) => _knownEnums(data, {"props":{"discount":{"props":{"type":{"enum":["percent","amount"]}}}}}) as ResumePosHeldOrderOutput);
}

export interface ReturnPosSaleInput {
  companyId: string;
  branchId: string;
  saleId: string;
  /**
   * @minItems 1
   * @maxItems 500
   */
  lines: {
    lineId: string;
    quantity: number;
  }[];
  reason: string;
  note: string;
  expectedTotal: number;
  requestId: string;
}
export interface ReturnPosSaleOutput {
  id: string;
  branchId: string;
  returnNumber: string;
  returnedAt: string;
  invoiceNumber: string;
  cashierName: string;
  reason: string;
  note: string;
  currency: string;
  total: number;
  lines: {
    name: string;
    quantity: number;
    total: number;
  }[];
  refunds: {
    name: string;
    amount: number;
  }[];
}
/** Returns chosen items and quantities of an invoice in the cashier's open shift; the money goes back the way it was paid, and the server refuses a refund total the cashier did not see. */
export function returnPosSale(input: ReturnPosSaleInput): Promise<ReturnPosSaleOutput> {
  return api.post<ReturnPosSaleOutput>(`/api/public/pos/return`, input);
}

export interface SavePosLoginTemplateInput {
  layout: "half" | "full";
  side: "left" | "right";
  footer: boolean;
  slogan: string;
  text: string;
  /**
   * @maxItems 3
   */
  links: {
    label: string;
    url: string;
  }[];
  image?: string | null;
}
export interface SavePosLoginTemplateOutput {
  name: string;
  logo: string | null;
  logoLight: string | null;
  primaryColor: string | null;
  shadeColor: string | null;
  login: {
    layout: "half" | "full" | "__unknown__";
    side: "left" | "right" | "__unknown__";
    footer: boolean;
    slogan: string;
    text: string;
    links: {
      label: string;
      url: string;
    }[];
  };
  loginImage: string | null;
}
/** Saves the app's sign-in screen template (layout, picture and footer) for every till. System admin only. */
export function savePosLoginTemplate(input: SavePosLoginTemplateInput): Promise<SavePosLoginTemplateOutput> {
  return api.put<SavePosLoginTemplateOutput>(`/api/public/pos/login`, input).then((data) => _knownEnums(data, {"props":{"login":{"props":{"layout":{"enum":["half","full"]},"side":{"enum":["left","right"]}}}}}) as SavePosLoginTemplateOutput);
}

export interface SavePosSettingsInput {
  companyId: string;
  branchId: string;
  sellNegativeStock: boolean;
  menuView: "groups" | "items";
  currency: "SAR" | "USD" | "INR";
  taxPercent: number;
  taxIncludedInPrices: boolean;
  /**
   * @maxItems 4
   */
  enabledPaymentMethods: ("cash" | "visa" | "mastercard" | "bank_transfer")[];
  cashNoteButtons: boolean;
  printing?: {
    pos: {
      heading: string;
      footer: string;
      showLogo?: boolean;
      printPreview?: boolean;
      printArabic?: boolean;
      enabled?: boolean;
      printQrCode: boolean;
      qrCodePlace: "top" | "bottom";
    };
    kitchen: {
      heading: string;
      footer: string;
      showLogo?: boolean;
      printPreview?: boolean;
      printArabic?: boolean;
      enabled?: boolean;
      printQrCode: boolean;
      qrCodePlace: "top" | "bottom";
    };
    delivery: {
      heading: string;
      footer: string;
      showLogo?: boolean;
      printPreview?: boolean;
      printArabic?: boolean;
      enabled?: boolean;
      printQrCode: boolean;
      qrCodePlace: "top" | "bottom";
    };
  };
  cardsPerRow?: number;
  displayLayout?: "item_qty_price" | "item_unit_qty_price" | "compact";
  checkoutPrintMode?: "direct" | "slip";
  adsUrl?: string;
  adsSize?: "full" | "half";
  adsRun?: "idle" | "always";
  adsSide?: "left" | "right";
  adsOff?: boolean;
  adsWaitSeconds?: number;
  thankYou?: boolean;
}
export interface SavePosSettingsOutput {
  sellNegativeStock: boolean;
  menuView: "groups" | "items" | "__unknown__";
  currency: string;
  taxPercent: number;
  taxIncludedInPrices: boolean;
  enabledPaymentMethods: string[];
  cashNoteButtons: boolean;
  printing: {
    pos: {
      heading: string;
      footer: string;
      showLogo: boolean;
      printArabic: boolean;
      printQrCode: boolean;
      qrCodePlace: "top" | "bottom" | "__unknown__";
      printPreview: boolean;
      enabled: boolean;
    };
    kitchen: {
      heading: string;
      footer: string;
      showLogo: boolean;
      printArabic: boolean;
      printQrCode: boolean;
      qrCodePlace: "top" | "bottom" | "__unknown__";
      printPreview: boolean;
      enabled: boolean;
    };
    delivery: {
      heading: string;
      footer: string;
      showLogo: boolean;
      printArabic: boolean;
      printQrCode: boolean;
      qrCodePlace: "top" | "bottom" | "__unknown__";
      printPreview: boolean;
      enabled: boolean;
    };
  };
  cardsPerRow: number;
  displayLayout: "item_qty_price" | "item_unit_qty_price" | "compact" | "__unknown__";
  checkoutPrintMode: "direct" | "slip" | "__unknown__";
  adsUrl: string;
  adsSize: "full" | "half" | "__unknown__";
  adsRun: "idle" | "always" | "__unknown__";
  adsSide: "left" | "right" | "__unknown__";
  adsOff: boolean;
  adsWaitSeconds: number;
  thankYou: boolean;
}
/** Saves the settings the phone shows for a branch; the branch's other settings stay as they are. Admins only. */
export function savePosSettings(input: SavePosSettingsInput): Promise<SavePosSettingsOutput> {
  return api.put<SavePosSettingsOutput>(`/api/public/pos/settings`, input).then((data) => _knownEnums(data, {"props":{"menuView":{"enum":["groups","items"]},"printing":{"props":{"pos":{"props":{"qrCodePlace":{"enum":["top","bottom"]}}},"kitchen":{"props":{"qrCodePlace":{"enum":["top","bottom"]}}},"delivery":{"props":{"qrCodePlace":{"enum":["top","bottom"]}}}}},"displayLayout":{"enum":["item_qty_price","item_unit_qty_price","compact"]},"checkoutPrintMode":{"enum":["direct","slip"]},"adsSize":{"enum":["full","half"]},"adsRun":{"enum":["idle","always"]},"adsSide":{"enum":["left","right"]}}}) as SavePosSettingsOutput);
}

export interface SavePosThemeInput {
  name: string;
  primaryColor: string | null;
  shadeColor: string | null;
  logo?: string | null;
  logoLight?: string | null;
}
export interface SavePosThemeOutput {
  name: string;
  logo: string | null;
  logoLight: string | null;
  primaryColor: string | null;
  shadeColor: string | null;
  login: {
    layout: "half" | "full" | "__unknown__";
    side: "left" | "right" | "__unknown__";
    footer: boolean;
    slogan: string;
    text: string;
    links: {
      label: string;
      url: string;
    }[];
  };
  loginImage: string | null;
}
/** Saves the app's name, logo and colours for every till. System admin only. */
export function savePosTheme(input: SavePosThemeInput): Promise<SavePosThemeOutput> {
  return api.put<SavePosThemeOutput>(`/api/public/pos/theme`, input).then((data) => _knownEnums(data, {"props":{"login":{"props":{"layout":{"enum":["half","full"]},"side":{"enum":["left","right"]}}}}}) as SavePosThemeOutput);
}

export interface StartPosAuthenticatorInput {
  companyId: string;
}
export interface StartPosAuthenticatorOutput {
  secret: string;
  link: string;
}
/** Gives the signed-in authorized person a new authenticator key, to be confirmed with a code. */
export function startPosAuthenticator(input: StartPosAuthenticatorInput): Promise<StartPosAuthenticatorOutput> {
  return api.post<StartPosAuthenticatorOutput>(`/api/public/pos/authenticator`, input);
}

export interface SyncPosOfflineSaleInput {
  companyId: string;
  branchId: string;
  sale: {
    requestId: string;
    invoiceNumber: string;
    soldAt: string;
    currency: "SAR" | "USD" | "INR";
    customer: {
      mobile: string;
      name: string;
      table?: string;
      takeaway?: boolean;
    };
    /**
     * @minItems 1
     * @maxItems 500
     */
    lines: {
      id: string;
      name: string;
      quantity: number;
      unitPrice: number;
      discount: number;
      total: number;
      /**
       * @maxItems 200
       */
      packs?: {
        batch: string;
        expiry: string;
      }[];
    }[];
    /**
     * @maxItems 600
     */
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
    payment: {
      method: "cash" | "visa" | "mastercard" | "bank_transfer";
      amount: number;
      tendered: number;
      change: number;
      reference?: string;
    } | null;
  };
  deviceId?: string;
}
export interface SyncPosOfflineSaleOutput {
  invoiceNumber: string;
  alreadySaved: boolean;
}
/** Saves a sale the till made without internet, once, under the number printed on its receipt. */
export function syncPosOfflineSale(input: SyncPosOfflineSaleInput): Promise<SyncPosOfflineSaleOutput> {
  return api.post<SyncPosOfflineSaleOutput>(`/api/public/pos/sync`, input);
}

export interface TakeBackPosHandoverInput {
  companyId: string;
  branchId: string;
  shiftId: string;
  deviceId?: string;
}
export interface TakeBackPosHandoverOutput {
  id: string;
  branchId: string;
  cashierName: string;
  status: "open" | "closed" | "__unknown__";
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  salesCount: number;
  salesTotal: number;
  payments: {
    name: string;
    amount: number;
  }[];
  cashSales: number;
  cashPurchases?: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  note: string;
  openedFromName: string | null;
  handover: {
    kind: "collected" | "transferred" | "__unknown__";
    toName: string;
    status: "pending" | "received" | "__unknown__";
    receivedCash: number | null;
    receivedDifference: number | null;
    correctedCash: number | null;
    correctionReason: string;
    correctedByName: string | null;
  } | null;
  closedByName: string | null;
  refusedName: string | null;
}
/** The closing cashier takes back the cash the next cashier has not confirmed yet; the close is undone and the same shift carries on. */
export function takeBackPosHandover(input: TakeBackPosHandoverInput): Promise<TakeBackPosHandoverOutput> {
  return api.post<TakeBackPosHandoverOutput>(`/api/public/pos/shift/takeback`, input).then((data) => _knownEnums(data, {"props":{"status":{"enum":["open","closed"]},"handover":{"anyOf":{"object":{"props":{"kind":{"enum":["collected","transferred"]},"status":{"enum":["pending","received"]}}}}}}}) as TakeBackPosHandoverOutput);
}
