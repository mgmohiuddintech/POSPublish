import { demoMode, supabaseAuthMode } from "./config";
import { demoApi, linkExternalPreviewBranches, linkExternalPreviewCompanies } from "./demo";
import { liveApi } from "./live";
import { createSupabaseAuthApi } from "./supabase-auth";
import { createSupabaseCatalogApi } from "./supabase-catalog";
import { createSupabasePriceListApi } from "./supabase-price-lists";
import { createSupabaseSystemApi } from "./supabase-system";
import type { PosApi } from "./types";

const dataApi: PosApi = demoMode ? demoApi : liveApi;
/** Real sign-in is independent of sample POS data; a failed call never switches either source. */
export const posApi: PosApi = supabaseAuthMode
  ? {
      ...dataApi,
      ...createSupabaseAuthApi(
        demoMode
          ? { companies: linkExternalPreviewCompanies, branches: linkExternalPreviewBranches }
          : undefined,
      ),
      // Menu, stock, held orders, tables and customers are the database's, never samples.
      ...createSupabaseCatalogApi(),
      ...createSupabasePriceListApi(),
      // The system name, look and Danger Zone belong to the whole system, never to samples.
      ...createSupabaseSystemApi(),
    }
  : dataApi;

export { demoMode, demoReason, integrationStatus, previewMode, supabaseAuthMode } from "./config";
export { ApiError, isApiError } from "./types";
export type {
  ApiErrorKind,
  AuthUser,
  CurrencyCode,
  CustomerCardInfo,
  DiningTable,
  DiscountOption,
  DisplayLayout,
  AdsSize,
  AdsRun,
  AdsSide,
  BranchAppearance,
  KeyboardMode,
  Branch,
  Catalog,
  CatalogCustomer,
  CatalogDiscount,
  CatalogGroup,
  CatalogItem,
  CatalogRecord,
  ItemSave,
  ItemVariant,
  CatalogTable,
  BranchInput,
  ManagedBranch,
  Company,
  CompanyAdmin,
  CompanyDetailsInput,
  ConfigurablePaymentMethod,
  CheckoutInput,
  HeldOrder,
  PaymentInput,
  PaymentMethod,
  PaymentPlatform,
  CatalogPlatform,
  Sale,
  SaleLine,
  SalePayment,
  LicenseInfo,
  MenuView,
  NewPromotion,
  NewCompanyInput,
  NewStaffUser,
  OrderCustomer,
  OrderDiscount,
  OrderDraft,
  OfflineSale,
  OrderLine,
  PosApi,
  PriceList,
  PriceListItem,
  PriceListOverview,
  PriceListPage,
  BranchPriceList,
  Product,
  Promotion,
  PromotionRule,
  PromotionScope,
  StockInInput,
  StockInRule,
  StockOutInput,
  StockTransaction,
  StockTransactionType,
  RegistrationInput,
  Session,
  StaffUser,
  SystemCompany,
  SystemSettings,
  UserRole,
} from "./types";

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "ApiError") {
    switch ((error as { kind?: string }).kind) {
      case "invalid_credentials":
        return "Incorrect username or password.";
      case "network":
        return "Can't reach the server. Check your connection and try again.";
      case "session_expired":
        return "Your session has expired. Sign in again.";
      case "invalid_license":
        return "That license key isn't valid. Check it and try again.";
      case "username_taken":
        return "That username is already in use. Choose another.";
      case "invalid_logo":
        return "Choose a PNG, JPEG or WebP image up to 1 MB.";
      case "duplicate":
        return "That name or card number is already in use. Choose another.";
      case "sales_exist":
        return "This company has saved sales. Tick the box to delete them too, then try again.";
      case "forbidden":
        return "You don't have permission to do that.";
      case "not_found":
        return "That order is no longer on hold. Refresh the list.";
      case "insufficient_stock":
        return "There isn't that much stock to remove.";
      case "unknown_card":
        return "This card isn't registered to a customer.";
      case "unknown_staff_card":
        return "This card isn't registered to a user. Sign in with your username and password.";
      case "price_changed":
        return "A price, offer or discount on this order has changed. Check the order and try again.";
      case "insufficient_balance":
        return "The customer's prepaid balance doesn't cover this order.";
      case "invalid_payment":
        return "The payment couldn't be completed. Check the payment method and amount, then try again.";
      case "offline_payment":
        return "Customer balance and delivery platforms need the internet. Choose Cash, a card or Mada.";
      case "offline_storage":
        return "This device can't keep a sale without internet. Check the connection and try again.";
      case "shift_not_open":
        return "Open your shift before selling.";
      case "held_orders_open":
        return "You still have orders on hold. Complete or clear them before closing the shift.";
      case "shift_not_allowed":
        return "Managers cannot open a shift or sell.";
      case "device_shift_open":
        return "Another cashier's shift is still open on this device. It must be closed first.";
      case "handover_waiting":
        return "That user still has cash to confirm from another shift. Pick someone else.";
      case "handover_unconfirmed":
        return "The cash you handed over is not confirmed yet. Take it back in the app to continue your shift, or wait until it is confirmed.";
      case "sale_not_found":
        return "That invoice was not found in this branch.";
      case "return_too_much":
        return "That is more than can still be returned on this invoice. Look the invoice up again.";
      case "return_changed":
        return "The invoice changed since you looked it up. Look it up again and check the refund.";
      case "purchase_invalid":
        return "The purchase is not complete. Check the supplier, items and payments.";
      case "purchase_changed":
        return "The totals changed since you looked. Check the purchase and save again.";
      case "attachment_invalid":
        return "That file can't be attached. Choose a picture (JPG, PNG or WebP) or a PDF of up to 5 MB; a purchase keeps up to 5.";
      case "cash_box":
        return "That cash box is closed or holds less than the cash entered. Choose another or change the amount.";
      case "already_member":
        return "That user already belongs to that company.";
      case "user_shift_open":
        return "That user still has an open shift or cash waiting to be confirmed there. It must be closed first.";
      case "user_held_orders":
        return "That user still has orders on hold there. They must be completed or cleared first.";
      case "no_company":
        return "An admin needs at least one company.";
      case "web_sale_off":
        return "Selling on the website is switched off. Use the till app to sell.";
      case "invalid_code":
        return "That code is not right. Enter the code showing now and try again.";
      case "authenticator_not_set":
        return "The code is not set up yet. Start the setup again.";
      case "invalid_sale":
        return "The server refused this sale's figures.";
      case "not_configured":
        return "The API connection isn't set up yet.";
      default:
        return "The server couldn't complete the request. Try again.";
    }
  }
  return "Something went wrong. Try again.";
}
