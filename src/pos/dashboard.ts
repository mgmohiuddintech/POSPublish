import { mayOpen, type ScreenAccess, type ScreenKey } from "@/pos/permissions";

/**
 * What the website's dashboard offers each user while Web Sale is switched off. It is the only
 * place that decides which screens a role sees there; every screen still checks its own access.
 */
export type DashboardKey =
  | "reports"
  | "openShifts"
  | "forceClose"
  | "offers"
  | "settings"
  | "users"
  | "menu"
  | "company"
  | "branches"
  | "stock"
  | "companyAdmins"
  | "system";

export interface DashboardEntry {
  key: DashboardKey;
  to: "/reports" | "/open-shifts" | "/force-close" | "/promotions" | "/settings" | "/users" | "/catalog" | "/company" | "/branches" | "/stock" | "/company-admins" | "/system";
  label: string;
  description: string;
}

const ENTRIES: Record<DashboardKey, DashboardEntry> = {
  reports: { key: "reports", to: "/reports", label: "Reports", description: "Sales, payments, items and shifts." },
  openShifts: { key: "openShifts", to: "/open-shifts", label: "Open shifts", description: "The branches with a shift open now, with force close." },
  forceClose: { key: "forceClose", to: "/force-close", label: "Force close requests", description: "Shifts left open that kept another cashier out." },
  offers: { key: "offers", to: "/promotions", label: "Offers", description: "The offers and discounts in use." },
  settings: { key: "settings", to: "/settings", label: "Settings", description: "Printers, templates, payments and screens of this branch." },
  users: { key: "users", to: "/users", label: "Users", description: "Add users, reset passwords and set up collection codes." },
  menu: { key: "menu", to: "/catalog", label: "Menu", description: "Items, groups, discounts, offers and platforms." },
  company: { key: "company", to: "/company", label: "Company", description: "Logo, registration and VAT information." },
  branches: { key: "branches", to: "/branches", label: "Branches", description: "Branches, their users, devices and ads link." },
  stock: { key: "stock", to: "/stock", label: "Stock", description: "Stock In and Stock Out." },
  companyAdmins: { key: "companyAdmins", to: "/company-admins", label: "Company Admins", description: "Choose the companies each admin handles." },
  system: { key: "system", to: "/system", label: "Danger Zone", description: "System name and look, Web Sale, data and invoice numbers." },
};

export function dashboardMenu(who: ScreenAccess | string | null | undefined, systemAdmin: boolean): DashboardEntry[] {
  const access: ScreenAccess = typeof who === "string" || who == null ? { role: who } : who;
  const any = (...screens: ScreenKey[]) => screens.some((screen) => mayOpen(screen, access));
  const keys: DashboardKey[] = [];
  if (any("reportSales", "reportShifts", "reportItems", "reportTop", "reportReturns", "reportCustomers", "reportStock")) keys.push("reports");
  if (any("shiftClose")) keys.push("openShifts", "forceClose");
  if (any("offers")) keys.push("offers");
  if (any("settings")) keys.push("settings");
  if (any("users")) keys.push("users");
  if (any("items", "groups", "discounts", "customers")) keys.push("menu");
  if (any("companies")) keys.push("company");
  if (any("branches")) keys.push("branches");
  if (any("stock")) keys.push("stock");
  if (systemAdmin) keys.push("companyAdmins", "system");
  return keys.map((key) => ENTRIES[key]);
}

export function roleLabel(role: string | null | undefined): string {
  if (role === "admin") return "Admin";
  if (role === "manager") return "Manager";
  return "Cashier";
}

/** One part of the Reports screen; the side menu opens each as a screen of its own. */
export const REPORT_VIEWS = ["sales", "shifts", "items", "top", "returns", "customers", "stock"] as const;
export type ReportView = (typeof REPORT_VIEWS)[number];
export const isReportView = (value: unknown): value is ReportView => REPORT_VIEWS.some((view) => view === value);
export const REPORT_TITLES: Record<ReportView, string> = {
  sales: "Sales",
  shifts: "Shift Sale",
  items: "Items",
  top: "Top Selling Items",
  returns: "Sales Return",
  customers: "Customer Sales",
  stock: "Stock In / Out",
};

export type SideMenuKey = "home" | "sales" | "invoices" | "system" | "companyAdmins" | "openShifts" | ScreenKey;

export type SideMenuLine = { key: SideMenuKey; label: string } & (
  | { to: "/pos" | "/dashboard" | "/users" | "/permissions" | "/settings" | "/force-close" | "/open-shifts" | "/system" | "/company-admins" | "/company" | "/branches" | "/promotions" | "/stock" | "/returns" | "/price-lists" | "/purchases" }
  | { to: "/catalog"; tab: "item" | "group" | "discount" | "customer" }
  | { to: "/reports"; view: ReportView }
  | { to: "/invoices"; kind: "sales" | "returns" }
);

export interface SideMenuSection {
  /** Empty for the first line, which stands alone above the groups. */
  title: "" | "Administrator" | "Master" | "Transactions" | "Reports";
  lines: SideMenuLine[];
}

/** Which screen permission each report needs. */
export const REPORT_SCREENS: Record<ReportView, ScreenKey> = {
  sales: "reportSales",
  shifts: "reportShifts",
  items: "reportItems",
  top: "reportTop",
  customers: "reportCustomers",
  returns: "reportReturns",
  stock: "reportStock",
};

/**
 * The website's side menu, in the groups the owner asked for: the till (or the dashboard while Web
 * Sale is off) first, then Administrator, Master, Transactions and Reports. A line shows only when
 * `mayOpen` allows its screen for this user; a group with no line left is left out.
 */
export function sideMenu(who: ScreenAccess | string | null | undefined, systemAdmin: boolean, webSale: boolean): SideMenuSection[] {
  const access: ScreenAccess = typeof who === "string" || who == null ? { role: who } : who;
  const open = (lines: (SideMenuLine & { key: ScreenKey })[]): SideMenuLine[] => lines.filter((line) => mayOpen(line.key, access));
  const administrator = open([
    { key: "users", label: "Users", to: "/users" },
    { key: "permissions", label: "Permissions", to: "/permissions" },
    { key: "settings", label: "Settings", to: "/settings" },
    { key: "shiftClose", label: "Shift Close", to: "/force-close" },
  ]);
  // Every shift open now, by branch, sits with Shift Close: whoever may force close sees both.
  if (mayOpen("shiftClose", access)) administrator.splice(-1, 0, { key: "openShifts", label: "Open Shifts", to: "/open-shifts" });
  // Which companies each admin handles is the system admin's choice alone.
  if (systemAdmin) administrator.push({ key: "companyAdmins", label: "Company Admins", to: "/company-admins" }, { key: "system", label: "Danger Zone", to: "/system" });
  // Selling is Transactions → Sales; while Web Sale is off there is nothing to sell with. The dashboard always leads the menu.
  const transactions = open([
    { key: "offers", label: "Offers", to: "/promotions" },
    { key: "discounts", label: "Discounts", to: "/catalog", tab: "discount" },
    { key: "stock", label: "Stock Control", to: "/stock" },
  ]);
  transactions.push(...open([{ key: "purchases", label: "Purchase", to: "/purchases" }]));
  // The selling screen is POS; Sales and Sales Return list what was saved, with the details of each.
  if (webSale) transactions.push({ key: "sales", label: "POS", to: "/pos" });
  if (mayOpen("reportSales", access)) transactions.push({ key: "invoices", label: "Sales", to: "/invoices", kind: "sales" });
  // Without the list, a cashier still reaches the screen that makes a return.
  if (mayOpen("reportReturns", access)) transactions.push({ key: "salesReturn", label: "Sales Return", to: "/invoices", kind: "returns" });
  else transactions.push(...open([{ key: "salesReturn", label: "Sales Return", to: "/returns" }]));
  const sections: SideMenuSection[] = [
    { title: "", lines: [{ key: "home", label: "Dashboard", to: "/dashboard" }] },
    { title: "Administrator", lines: administrator },
    {
      title: "Master",
      lines: open([
        { key: "companies", label: "Companies", to: "/company" },
        { key: "branches", label: "Branches", to: "/branches" },
        { key: "groups", label: "Groups", to: "/catalog", tab: "group" },
        { key: "items", label: "Items", to: "/catalog", tab: "item" },
        { key: "customers", label: "Customers", to: "/catalog", tab: "customer" },
        { key: "priceLists", label: "Price Lists", to: "/price-lists" },
      ]),
    },
    {
      title: "Transactions",
      lines: transactions,
    },
    {
      title: "Reports",
      lines: open([
        { key: "reportSales", label: "Sales", to: "/reports", view: "sales" },
        { key: "reportShifts", label: "Shift Sale", to: "/reports", view: "shifts" },
        { key: "reportItems", label: "Items", to: "/reports", view: "items" },
        { key: "reportTop", label: "Top Selling Items", to: "/reports", view: "top" },
        { key: "reportReturns", label: "Sales Return", to: "/reports", view: "returns" },
        { key: "reportCustomers", label: "Customer Sales", to: "/reports", view: "customers" },
        { key: "reportStock", label: "Stock In / Out", to: "/reports", view: "stock" },
      ]),
    },
  ];
  return sections.filter((section) => section.lines.length > 0);
}
