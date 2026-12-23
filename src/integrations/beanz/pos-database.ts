import type { Database as GeneratedDatabase } from "@/integrations/supabase/types";

type StaffRole = "admin" | "manager" | "cashier";
type Relationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};
type Table<Row, Relations extends Relationship[] = []> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: Relations;
};

export type BranchRow = {
  active: boolean;
  address: string | null;
  code: string | null;
  company_id: string;
  created_at: string;
  id: string;
  name: string;
  updated_at: string;
};
export type CompanyRow = {
  active: boolean;
  address: string | null;
  business_type: string | null;
  city: string | null;
  code: string | null;
  country: string | null;
  created_at: string;
  email: string | null;
  id: string;
  logo_url: string | null;
  name: string;
  phone: string | null;
  registration_number: string | null;
  updated_at: string;
  vat_registration_name: string | null;
  vat_registration_number: string | null;
};
type BranchSettingsRow = {
  branch_id: string;
  company_id: string;
  created_at: string;
  settings: unknown;
  updated_at: string;
};
export type ProductGroupRow = {
  active: boolean;
  company_id: string;
  created_at: string;
  id: string;
  name: string;
  name_ar: string | null;
  sort_order: number;
  updated_at: string;
};
export type ProductRow = {
  active: boolean;
  barcode?: string | null;
  code: string | null;
  company_id: string;
  created_at: string;
  description: string | null;
  group_id: string;
  id: string;
  image_url: string | null;
  is_include_vat: boolean;
  ingredients: string[];
  international_code?: string | null;
  name: string;
  name_ar: string | null;
  price: number;
  qr_code?: string | null;
  sort_order: number;
  stock_per_unit: number;
  stock_unit: string;
  track_stock: boolean;
  updated_at: string;
  variant_item?: string | null;
  variant_item_ar?: string | null;
  variant_name?: string | null;
  variant_sort?: number;
};
export type ProductStockRow = {
  branch_id: string;
  company_id: string;
  product_id: string;
  quantity: number;
  updated_at: string;
};
export type StockTransactionRow = {
  branch_id: string;
  company_id: string;
  created_at: string;
  created_by: string | null;
  created_by_name: string;
  id: string;
  note: string | null;
  product_id: string | null;
  product_name: string;
  quantity: number;
  reason: string | null;
  reference: string;
  stock_after: number;
  stock_change: number;
  type: "stock_in" | "stock_out";
  unit: string;
};
export type DiscountOptionRow = {
  active: boolean;
  company_id: string;
  created_at: string;
  id: string;
  name: string;
  sort_order: number;
  type: "percent" | "amount";
  updated_at: string;
  value: number;
};
export type PromotionRow = {
  active: boolean;
  amount: number | null;
  buy_quantity: number | null;
  company_id: string;
  created_at: string;
  free_quantity: number | null;
  id: string;
  kind: "percent_off" | "buy_x_get_y" | "amount_off_order";
  min_order: number | null;
  name: string;
  percent: number | null;
  percent_off: number | null;
  scope_group_id: string | null;
  scope_product_id: string | null;
  scope_type: "all" | "category" | "product" | null;
  updated_at: string;
};
export type HeldOrderRow = {
  branch_id: string;
  company_id: string;
  draft: unknown;
  held_at: string;
  held_by: string | null;
  id: string;
  reference: string;
  total: number;
};
export type DiningTableRow = {
  active: boolean;
  branch_id: string;
  company_id: string;
  created_at: string;
  id: string;
  name: string;
  sort_order: number;
  updated_at: string;
};
export type CustomerRow = {
  active: boolean;
  card_number: string | null;
  company_id: string;
  created_at: string;
  discount_percent: number;
  id: string;
  loyalty_points: number;
  membership_level: string | null;
  mobile: string | null;
  name: string;
  prepaid_balance: number;
  updated_at: string;
};
export type PaymentPlatformRow = {
  active: boolean;
  company_id: string;
  created_at: string;
  id: string;
  logo_url: string | null;
  name: string;
  sort_order: number;
  updated_at: string;
};
type PurchaseRow = { id: string; company_id: string; branch_id: string; purchase_number: string; supplier_name: string; supplier_vat_number: string | null; supplier_invoice_number: string | null; purchase_date: string; note: string | null; currency: string; subtotal: number; discount_total: number; invoice_discount: number; tax_percent: number; prices_include_tax: boolean; tax_total: number; total: number; paid_total: number; created_by_name: string; created_at: string };
type PurchaseAttachmentRow = { id: string; purchase_id: string; company_id: string; path: string; file_name: string; content_type: string; size_bytes: number; created_by: string | null; created_at: string };
type RawMaterialRow = { id: string; company_id: string; name: string; unit: string; active: boolean; created_by: string | null; created_at: string };
type PurchaseItemRow = { tax_included: boolean; material_id: string | null; id: string; purchase_id: string; line_number: number; product_id: string | null; product_name: string; quantity: number; unit: string; unit_cost: number; discount_amount: number; line_total: number; stock_change: number };
type PurchasePaymentRow = { client_request_id: string | null; id: string; purchase_id: string; method: string; amount: number; reference: string | null; shift_id: string | null; shift_cashier_name: string | null; paid_at: string };
type RetailReturnRow = { id: string; retail_id: string; company_id: string; branch_id: string; return_number: string; reason: string; note: string | null; total: number; created_by_name: string; returned_at: string; shift_id: string | null };
type RetailReturnItemRow = { id: string; retail_return_id: string; retail_item_id: string; company_id: string; branch_id: string; product_name: string; quantity: number; line_total: number };
type RetailRefundRow = { id: string; retail_return_id: string; retail_payment_id: string | null; company_id: string; branch_id: string; method: string; platform: string | null; amount: number };
type RetailPaymentRow = { id: string; platform_id: string | null; retail_id: string; company_id: string; branch_id: string; method: string; amount: number; platform: string | null; paid_at: string; reference: string | null; tendered: number; change_given: number };
type RetailItemRow = { id: string; retail_id: string; company_id: string; branch_id: string; product_id: string | null; product_name: string; quantity: number; returned_quantity: number; line_subtotal: number; line_number: number; line_total: number; unit_price: number; discount_amount: number; vat_amount: number; product_code: string | null; group_name: string | null; note: string | null; packs?: { batch: string; expiry: string }[] };
type RetailRow = { customer_id?: string | null; id: string; company_id: string; branch_id: string; invoice_number: string; status: string; sold_at: string; cashier_name: string; currency: string; subtotal: number; discount_total: number; vat_total: number; total: number; returned_total: number; customer_name: string | null; customer_mobile: string | null; order_type: string; table_name: string | null; note: string | null; vat_percent: number };
export type RecordedSale = {
  cashier_name: string;
  duplicate: boolean;
  id: string;
  invoice_number: string;
  sold_at: string;
};
type LicenseKeyRow = {
  active: boolean;
  branch_id: string | null;
  company_id: string | null;
  created_at: string;
  id: string;
  key: string;
  plan: string;
  updated_at: string;
};
export type ShiftRow = {
  branch_id: string;
  close_method: "collected" | "transferred" | null;
  handover_cash: number | null;
  handover_reason: string | null;
  handover_fixed_by_user_id: string | null;
  handover_fixed_by_name: string | null;
  handover_fixed_at: string | null;
  handover_status: "pending" | "received" | null;
  handover_user_id: string | null;
  handover_user_name: string | null;
  opening_from_name: string | null;
  opening_from_shift_id: string | null;
  received_at: string | null;
  received_cash: number | null;
  closed_at: string | null;
  blocked_at: string | null;
  blocked_user_name: string | null;
  closed_by_name: string | null;
  closed_by_user_id: string | null;
  device_hash: string | null;
  company_id: string;
  counted_cash: number | null;
  created_at: string;
  id: string;
  note: string | null;
  opened_at: string;
  opening_cash: number;
  status: "open" | "closed";
  updated_at: string;
  user_id: string;
  user_name: string;
};
type UserAuthenticatorRow = {
  confirmed_at: string | null;
  created_at: string;
  last_step: number;
  secret: string;
  updated_at: string;
  user_id: string;
};
type DeviceRow = {
  approved_at: string | null;
  approved_by: string | null;
  branch_id: string;
  company_id: string;
  created_at: string;
  device_hash: string;
  id: string;
  license_key_id: string;
  name: string;
  platform: string;
  removed_at: string | null;
  removed_by: string | null;
  requested_at: string;
  requested_by: string | null;
  status: "pending" | "approved" | "removed";
  updated_at: string;
};
type ProfileRow = {
  active: boolean;
  avatar_url: string | null;
  created_at: string;
  email: string | null;
  full_name: string | null;
  id: string;
  phone: string | null;
  updated_at: string;
  username: string;
};
type StaffCardRow = {
  active: boolean;
  card_number: string;
  created_at: string;
  id: string;
  updated_at: string;
  user_id: string;
};
type UserBranchRow = {
  branch_id: string;
  company_id: string;
  created_at: string;
  id: string;
  user_id: string;
};
type UserCompanyRow = {
  active: boolean;
  hidden_screens: string[];
  extra_screens: string[];
  company_id: string;
  created_at: string;
  id: string;
  role: StaffRole;
  updated_at: string;
  user_id: string;
};
export type SystemBrandingRow = {
  id: boolean;
  /** The mobile app's own colours; null means its built-in Black and Orange. */
  app_primary_color: string | null;
  app_shade_color: string | null;
  /** The app's sign-in screen template and its picture; null means the built-in template with no picture. */
  app_login: unknown;
  app_login_image: string | null;
  app_logo_light: string | null;
  logo_data: string | null;
  name: string;
  primary_color: string | null;
  theme: string;
  updated_by: string | null;
  web_sale_enabled: boolean;
};
type SystemAuditRow = {
  action: string;
  company_id: string | null;
  details: Record<string, unknown>;
  id: string;
  user_id: string;
};
type UserRoleRow = {
  created_at: string;
  id: string;
  role: "admin" | "user";
  updated_at: string;
  user_id: string;
};

/** The generated integration file exposes public only; this is the typed pos schema it omits. */
export type PosDatabase = {
  __InternalSupabase: GeneratedDatabase["__InternalSupabase"];
  public: GeneratedDatabase["public"];
  pos: {
    Tables: {
      branch_settings: Table<
        BranchSettingsRow,
        [
          {
            foreignKeyName: "branch_settings_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: true;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
        ]
      >;
      branches: Table<
        BranchRow,
        [
          {
            foreignKeyName: "branches_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
        ]
      >;
      companies: Table<CompanyRow>;
      customers: Table<CustomerRow>;
      dining_tables: Table<DiningTableRow>;
      discount_options: Table<DiscountOptionRow>;
      held_orders: Table<HeldOrderRow>;
      payment_platforms: Table<PaymentPlatformRow>;
      retail_payments: Table<RetailPaymentRow>;
      retail_returns: Table<RetailReturnRow>;
      raw_materials: Table<RawMaterialRow>;
      purchase_attachments: Table<PurchaseAttachmentRow>;
      purchases: Table<PurchaseRow>;
      purchase_items: Table<PurchaseItemRow>;
      purchase_payments: Table<PurchasePaymentRow>;
      retail_return_items: Table<RetailReturnItemRow>;
      retail_refunds: Table<RetailRefundRow>;
      retails: Table<RetailRow>;
      retail_items: Table<RetailItemRow>;
      product_groups: Table<ProductGroupRow>;
      product_stock: Table<
        ProductStockRow,
        [
          {
            foreignKeyName: "product_stock_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ]
      >;
      products: Table<
        ProductRow,
        [
          {
            foreignKeyName: "products_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "product_groups";
            referencedColumns: ["id"];
          },
        ]
      >;
      promotions: Table<PromotionRow>;
      stock_transactions: Table<StockTransactionRow>;
      license_keys: Table<
        LicenseKeyRow,
        [
          {
            foreignKeyName: "license_keys_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: true;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
        ]
      >;
      profiles: Table<ProfileRow>;
      devices: Table<DeviceRow>;
      shifts: Table<ShiftRow>;
      user_authenticators: Table<UserAuthenticatorRow>;
      staff_cards: Table<
        StaffCardRow,
        [
          {
            foreignKeyName: "staff_cards_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]
      >;
      user_branches: Table<
        UserBranchRow,
        [
          {
            foreignKeyName: "user_branches_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
        ]
      >;
      user_companies: Table<
        UserCompanyRow,
        [
          {
            foreignKeyName: "user_companies_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_companies_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ]
      >;
      user_roles: Table<UserRoleRow>;
      system_branding: Table<SystemBrandingRow>;
      system_audit: Table<SystemAuditRow>;
      price_lists: Table<{ id: string; company_id: string; name: string; is_default: boolean; created_at: string; updated_at: string }>;
      price_list_items: Table<{ price_list_id: string; product_id: string; company_id: string; price: number; created_at: string; updated_at: string }>;
      branch_price_lists: Table<{ branch_id: string; company_id: string; price_list_id: string; created_at: string; updated_at: string }>;
    };
    Views: { [_ in never]: never };
    Functions: {
      apply_stock_change: {
        Args: {
          p_branch_id: string;
          p_company_id: string;
          p_note: string;
          p_product_id: string;
          p_quantity: number;
          p_reason: string;
          p_type: string;
          p_user_id: string;
        };
        Returns: StockTransactionRow;
      };
      record_return: {
        Args: { p_user_id: string; p_company_id: string; p_branch_id: string; p_retail_id: string; p_shift_id: string; p_return: Record<string, unknown> };
        Returns: { id: string; return_number: string; returned_at: string; total: number; duplicate: boolean };
      };
      record_purchase: {
        Args: { p_user_id: string; p_company_id: string; p_branch_id: string; p_purchase: Record<string, unknown> };
        Returns: { id: string; purchase_number: string; duplicate: boolean };
      };
      pay_purchase: {
        Args: { p_user_id: string; p_company_id: string; p_purchase_id: string; p_payment: Record<string, unknown> };
        Returns: { id: string; duplicate: boolean };
      };
      record_material_purchase: {
        Args: { p_user_id: string; p_company_id: string; p_branch_id: string; p_purchase: Record<string, unknown> };
        Returns: { id: string; purchase_number: string; duplicate: boolean };
      };
      record_sale: {
        Args: { p_branch_id: string; p_company_id: string; p_sale: Record<string, unknown>; p_user_id: string };
        Returns: RecordedSale;
      };
      shift_totals: {
        Args: { p_shift_ids: string[] };
        Returns: { shift_id: string; kind: "sales" | "payment" | "refund" | "purchase"; method: string; platform: string; sales_count: number; amount: number }[];
      };
      register_device: {
        Args: {
          p_branch_id: string;
          p_company_id: string;
          p_device_hash: string;
          p_license_key: string;
          p_name: string;
          p_platform: string;
          p_user_id: string;
        };
        Returns: "pending" | "approved";
      };
      add_company_with_license: {
        Args: {
          p_address: string;
          p_branch_name: string;
          p_business_type: string;
          p_city: string;
          p_company_name: string;
          p_company_phone: string;
          p_country: string;
          p_license_key: string;
          p_user_id: string;
        };
        Returns: { company_id: string; branch_id: string }[];
      };
      create_branch_with_license: {
        Args: {
          p_address: string;
          p_code: string;
          p_company_id: string;
          p_license_key: string;
          p_name: string;
        };
        Returns: string;
      };
      move_user_to_company: {
        Args: { p_actor: string; p_user_id: string; p_from: string; p_to: string; p_branch_ids: string[] };
        Returns: undefined;
      };
      price_list_add_items: {
        Args: { p_company_id: string; p_list_id: string; p_group_id: string | null; p_product_id: string | null };
        Returns: number;
      };
      price_list_page: {
        Args: { p_company_id: string; p_list_id: string; p_search: string; p_group_id: string | null; p_limit: number };
        Returns: { product_id: string; name: string; code: string; group_name: string; default_price: number; price: number; total: number }[];
      };
      price_list_counts: { Args: { p_company_id: string }; Returns: { price_list_id: string; items: number }[] };
      set_admin_companies: {
        Args: { p_actor: string; p_user_id: string; p_company_ids: string[] };
        Returns: undefined;
      };
      has_global_role: { Args: { _role: "admin" | "user"; _user_id: string }; Returns: boolean };
      system_company_overview: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; name: string; code: string | null; branches: number; items: number; sales: number }[];
      };
      system_delete_master_data: { Args: { p_company_id: string }; Returns: Record<string, number> };
      system_reset_invoice_numbers: {
        Args: { p_company_id: string; p_delete_sales: boolean };
        Returns: { sales: number };
      };
      has_staff_role: {
        Args: { _company_id: string; _role: StaffRole; _user_id: string };
        Returns: boolean;
      };
      is_company_member: {
        Args: { _company_id: string; _user_id: string };
        Returns: boolean;
      };
      register_company_with_license: {
        Args: {
          p_address: string;
          p_branch_name: string;
          p_business_type: string;
          p_city: string;
          p_company_name: string;
          p_company_phone: string;
          p_country: string;
          p_license_key: string;
          p_owner_email: string;
          p_owner_name: string;
          p_owner_phone: string;
          p_user_id: string;
        };
        Returns: { branch_id: string; company_id: string }[];
      };
    };
    Enums: { staff_role: StaffRole };
    CompositeTypes: { [_ in never]: never };
  };
};
