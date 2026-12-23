/** System-wide look and name, changed only by the system admin in the Danger Zone. */
export const DEFAULT_SYSTEM_NAME = "BeanzPOS";
export const SYSTEM_NAME_MAX = 40;
/** A stored logo is a small embedded PNG, JPEG or WebP; the screen shrinks the picture first. */
export const SYSTEM_LOGO_MAX_CHARS = 280_000;
export const SYSTEM_LOGO_SIZE = 256;

export type ThemeMode = "light" | "dark";

export interface SystemBranding {
  name: string;
  theme: ThemeMode;
  /** "#rrggbb"; absent means the built-in red. */
  primaryColor?: string;
  /** Absent means the built-in logo. */
  logoUrl?: string;
  /** Present only while the system admin has switched selling on the website off. */
  webSaleOff?: true;
}

/** Selling on the website is on unless the system admin switched it off. The mobile app is never affected. */
export function webSaleOn(branding: Pick<SystemBranding, "webSaleOff"> | null | undefined): boolean {
  return branding?.webSaleOff !== true;
}
export const WEB_SALE_OFF = "Selling on the website is switched off. Use the till app to sell.";

export interface SystemBrandingInput {
  name: string;
  theme: ThemeMode;
  primaryColor: string | null;
  /** A new embedded image, null to go back to the built-in logo, or left out to keep the current one. */
  logo?: string | null;
}

export const defaultBranding: SystemBranding = { name: DEFAULT_SYSTEM_NAME, theme: "light" };

export const BRAND_COLORS: readonly { name: string; value: string | null }[] = [
  { name: "Beanz red", value: null },
  { name: "Blue", value: "#2563eb" },
  { name: "Teal", value: "#0f766e" },
  { name: "Green", value: "#15803d" },
  { name: "Purple", value: "#7c3aed" },
  { name: "Orange", value: "#c2410c" },
  { name: "Navy", value: "#1e3a8a" },
];

export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(text) ? text : null;
}

export function logoDataProblem(value: string): string | null {
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)) {
    return "Choose a PNG, JPEG or WebP image.";
  }
  if (value.length > SYSTEM_LOGO_MAX_CHARS) return "That image is too large. Choose a smaller one.";
  return null;
}

export type BrandingProblems = Partial<Record<"name" | "primaryColor" | "logo", string>>;

export function brandingProblems(input: SystemBrandingInput): BrandingProblems {
  const problems: BrandingProblems = {};
  const name = input.name.trim();
  if (!name) problems.name = "Enter the system name.";
  else if (name.length > SYSTEM_NAME_MAX) problems.name = `Use up to ${SYSTEM_NAME_MAX} characters.`;
  if (input.primaryColor !== null && !normalizeHexColor(input.primaryColor)) {
    problems.primaryColor = "Choose a colour.";
  }
  if (typeof input.logo === "string") {
    const problem = logoDataProblem(input.logo);
    if (problem) problems.logo = problem;
  }
  return problems;
}

/** Anything unexpected falls back to the built-in look, so a bad record can never break a screen. */
export function normalizeBranding(raw: unknown): SystemBranding {
  const record = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = typeof record["name"] === "string" ? record["name"].trim().slice(0, SYSTEM_NAME_MAX) : "";
  const color = normalizeHexColor(record["primaryColor"]);
  const logo = record["logoUrl"];
  return {
    name: name || DEFAULT_SYSTEM_NAME,
    theme: record["theme"] === "dark" ? "dark" : "light",
    ...(color ? { primaryColor: color } : {}),
    ...(typeof logo === "string" && !logoDataProblem(logo) ? { logoUrl: logo } : {}),
    ...(record["webSaleOff"] === true ? { webSaleOff: true as const } : {}),
  };
}

/** White or navy text, whichever reads better on the chosen colour. */
export function readableOn(hex: string): "#ffffff" | "#14213d" {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.45 ? "#14213d" : "#ffffff";
}

/** The colour tokens a custom main colour replaces; empty for the built-in red. */
export function brandingCssVars(branding: SystemBranding): Record<string, string> {
  const color = branding.primaryColor;
  if (!color) return {};
  return {
    "--primary": color,
    "--primary-foreground": readableOn(color),
    "--ring": color,
    "--primary-glow": `color-mix(in oklab, ${color} 78%, white)`,
    "--accent": `color-mix(in oklab, ${color} 10%, var(--background))`,
    "--accent-foreground": `color-mix(in oklab, ${color} 70%, var(--foreground))`,
  };
}

/** A Danger Zone action runs only after the company's exact name has been typed. */
export function dangerConfirmed(typed: string, companyName: string): boolean {
  return companyName.trim().length > 0 && typed.trim() === companyName.trim();
}

/** What "Delete master data" removes, in the order shown to the system admin. */
export const MASTER_DATA_LABELS: Record<string, string> = {
  groups: "Groups",
  items: "Items",
  discounts: "Discounts",
  offers: "Offers",
  tables: "Tables",
  customers: "Customers",
  held_orders: "Held orders",
  stock_transactions: "Stock history",
};
