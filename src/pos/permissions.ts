/**
 * Website screen permissions. A user's role gives them a set of screens; on the Permissions screen
 * the company's admin can take any of those away from one user (`hiddenScreens`) and give the
 * screens in `GRANTABLE` to a user whose role does not have them (`extraScreens`). `mayOpen` is the
 * only place that decides, for the side menu, each screen's own guard and the server alike.
 */
export const SCREEN_GROUPS = ["Administrator", "Master", "Transactions", "Reports"] as const;
export type ScreenGroup = (typeof SCREEN_GROUPS)[number];

export const SCREENS = [
  { key: "users", label: "Users", group: "Administrator" },
  { key: "permissions", label: "Permissions", group: "Administrator" },
  { key: "settings", label: "Settings", group: "Administrator" },
  { key: "shiftClose", label: "Shift Close", group: "Administrator" },
  { key: "companies", label: "Companies", group: "Master" },
  { key: "branches", label: "Branches", group: "Master" },
  { key: "groups", label: "Groups", group: "Master" },
  { key: "items", label: "Items", group: "Master" },
  { key: "customers", label: "Customers", group: "Master" },
  { key: "priceLists", label: "Price Lists", group: "Master" },
  { key: "offers", label: "Offers", group: "Transactions" },
  { key: "discounts", label: "Discounts", group: "Transactions" },
  { key: "stock", label: "Stock Control", group: "Transactions" },
  { key: "salesReturn", label: "Sales Return", group: "Transactions" },
  { key: "purchases", label: "Purchase", group: "Transactions" },
  { key: "reportSales", label: "Sales", group: "Reports" },
  { key: "reportShifts", label: "Shift Sale", group: "Reports" },
  { key: "reportItems", label: "Items", group: "Reports" },
  { key: "reportTop", label: "Top Selling Items", group: "Reports" },
  { key: "reportReturns", label: "Sales Return", group: "Reports" },
  { key: "reportCustomers", label: "Customer Sales", group: "Reports" },
  { key: "reportStock", label: "Stock In / Out", group: "Reports" },
] as const satisfies readonly { key: string; label: string; group: ScreenGroup }[];

export type ScreenKey = (typeof SCREENS)[number]["key"];
export const isScreenKey = (value: unknown): value is ScreenKey => SCREENS.some((screen) => screen.key === value);

/** What decides a user's screens: their role in the company and what the admin ticked for them. */
export interface ScreenAccess {
  role?: string | null | undefined;
  hiddenScreens?: readonly string[] | undefined;
  extraScreens?: readonly string[] | undefined;
}

const REPORTS: ScreenKey[] = ["reportSales", "reportShifts", "reportItems", "reportTop", "reportReturns", "reportCustomers", "reportStock"];

/** The screens a role has before any tick: an admin has all, a manager Shift Close and the reports, a cashier the reports. */
export function roleScreens(role: string | null | undefined): ScreenKey[] {
  if (role === "admin") return SCREENS.map((screen) => screen.key);
  if (role === "manager") return ["shiftClose", ...REPORTS];
  // A return gives cash back from the cashier's own shift, and managers have no shift.
  return ["salesReturn", ...REPORTS];
}

/**
 * Screens the admin may give a user whose role lacks them. Users, Permissions, Settings, Companies
 * and Branches decide who gets in and what a branch owes, and Shift Close takes the cash, so those
 * stay with the role.
 */
export const GRANTABLE: readonly ScreenKey[] = ["groups", "items", "offers", "discounts", "stock", "purchases"];

/** The boxes shown for a user on the Permissions screen. Permissions itself is the admin's, never a tick. */
export function tickableScreens(role: string | null | undefined): ScreenKey[] {
  const own = roleScreens(role);
  return SCREENS.map((screen) => screen.key).filter((key) => key !== "permissions" && (own.includes(key) || GRANTABLE.includes(key)));
}

export function mayOpen(screen: ScreenKey, access: ScreenAccess | null | undefined): boolean {
  if (!access) return false;
  if (screen === "permissions") return access.role === "admin";
  if (roleScreens(access.role).includes(screen)) return !(access.hiddenScreens ?? []).includes(screen);
  return GRANTABLE.includes(screen) && (access.extraScreens ?? []).includes(screen);
}

/** The boxes that are ticked for this user now. */
export function tickedScreens(access: ScreenAccess): ScreenKey[] {
  return tickableScreens(access.role).filter((key) => mayOpen(key, access));
}

/** Turns the ticked boxes into what is saved; anything the role cannot be given is dropped. */
export function screenChoice(role: string | null | undefined, ticked: readonly string[]): { hidden: ScreenKey[]; extra: ScreenKey[] } {
  const own = roleScreens(role);
  const boxes = tickableScreens(role);
  return {
    hidden: boxes.filter((key) => own.includes(key) && !ticked.includes(key)),
    extra: boxes.filter((key) => !own.includes(key) && ticked.includes(key)),
  };
}

/** Which screen a record of the Menu screen belongs to; tables and platforms stay the admin's. */
export function catalogScreen(kind: string): ScreenKey | null {
  if (kind === "item") return "items";
  if (kind === "group") return "groups";
  if (kind === "discount") return "discounts";
  if (kind === "offer") return "offers";
  if (kind === "customer") return "customers";
  return null;
}

/** Whether this user may see and change that kind of record on the Menu screen. */
export function mayManageCatalog(kind: string, access: ScreenAccess | null | undefined): boolean {
  const screen = catalogScreen(kind);
  return screen ? mayOpen(screen, access) : access?.role === "admin";
}
