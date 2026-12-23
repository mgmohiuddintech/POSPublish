// The app's look, the same on every till: its name, logo and two colours. Only the system admin changes it.
// The server keeps the same limits (src/pos/branding.ts); change both together.
import { defaultLogin, loginImageProblem, normalizeLogin, type LoginTemplate } from "./login-template";

export const DEFAULT_SYSTEM_NAME = "BeanzPOS";
export const SYSTEM_NAME_MAX = 40;
export const SYSTEM_LOGO_MAX_CHARS = 280_000;
export const SYSTEM_LOGO_SIZE = 256;

/** Black and Orange, the look the app starts with. */
export const DEFAULT_PRIMARY = "#e8590c";
export const DEFAULT_SHADE = "#111111";

export interface AppTheme {
  name: string;
  /** An embedded picture; null means the built-in "B". */
  logo: string | null;
  /** The light colour logo, for dark backgrounds; null means `logo` is used there too. */
  logoLight: string | null;
  /** Buttons and whatever is selected. Null means the built-in orange. */
  primaryColor: string | null;
  /** The darker side of the top bar and of the sign-in screen. Null means the built-in black. */
  shadeColor: string | null;
  /** The sign-in screen template and its picture; null means the theme's colours fill that half. */
  login: LoginTemplate;
  loginImage: string | null;
}
type Colours = Pick<AppTheme, "primaryColor" | "shadeColor">;
export const defaultTheme: AppTheme = { name: DEFAULT_SYSTEM_NAME, logo: null, logoLight: null, primaryColor: null, shadeColor: null, login: defaultLogin, loginImage: null };

export const THEMES: readonly { name: string; primary: string; shade: string }[] = [
  { name: "Black and Orange", primary: DEFAULT_PRIMARY, shade: DEFAULT_SHADE },
  { name: "Red and Orange", primary: "#f9560c", shade: "#ec0f3a" },
  { name: "Navy and Blue", primary: "#2563eb", shade: "#0b1f4d" },
  { name: "Forest and Green", primary: "#15803d", shade: "#052e16" },
  { name: "Plum and Purple", primary: "#7c3aed", shade: "#2e1065" },
  { name: "Black and Gold", primary: "#b7791f", shade: "#111111" },
];
export const CUSTOM_THEME = "Custom";

/** The colours offered as swatches; any other colour is typed as a code. */
export const SWATCHES: readonly string[] = [
  "#111111", "#1f2937", "#0b1f4d", "#2563eb", "#0f766e", "#15803d",
  "#b7791f", "#e8590c", "#f9560c", "#ec0f3a", "#be185d", "#7c3aed",
];

/** "#rrggbb" from what was typed: "F60", "ff6600" and " #FF6600 " all count. Null when it is not a colour. */
export function hexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/.test(text)) return `#${text}`;
  if (/^[0-9a-f]{3}$/.test(text)) return `#${text.replace(/./g, (letter) => letter + letter)}`;
  return null;
}

export const primaryOf = (theme: Colours) => hexColor(theme.primaryColor) ?? DEFAULT_PRIMARY;
export const shadeOf = (theme: Colours) => hexColor(theme.shadeColor) ?? DEFAULT_SHADE;

/** The name of the ready-made theme these two colours are, or "Custom". */
export function themeName(primary: string, shade: string): string {
  return THEMES.find((theme) => theme.primary === primary && theme.shade === shade)?.name ?? CUSTOM_THEME;
}

/** What is saved: the built-in colours are saved as "none chosen", so a later change of the built-in look reaches them. */
export function savedColor(color: string, builtIn: string): string | null {
  return color === builtIn ? null : color;
}

export function nameProblem(name: string): string | null {
  const text = name.trim();
  if (!text) return "Enter the system text.";
  if (text.length > SYSTEM_NAME_MAX) return `Use up to ${SYSTEM_NAME_MAX} characters.`;
  return null;
}

export function logoProblem(value: string): string | null {
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)) return "Choose a PNG, JPEG or WebP picture.";
  if (value.length > SYSTEM_LOGO_MAX_CHARS) return "That picture is too large. Choose a smaller one.";
  return null;
}

/** Anything unexpected falls back to the built-in look, so a bad record can never break a screen. */
export function normalizeTheme(raw: unknown): AppTheme {
  const record = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = typeof record["name"] === "string" ? record["name"].trim().slice(0, SYSTEM_NAME_MAX) : "";
  const logo = record["logo"];
  const logoLight = record["logoLight"];
  return {
    name: name || DEFAULT_SYSTEM_NAME,
    logo: typeof logo === "string" && !logoProblem(logo) ? logo : null,
    logoLight: typeof logoLight === "string" && !logoProblem(logoLight) ? logoLight : null,
    primaryColor: hexColor(record["primaryColor"]),
    shadeColor: hexColor(record["shadeColor"]),
    login: normalizeLogin(record["login"]),
    loginImage: typeof record["loginImage"] === "string" && !loginImageProblem(record["loginImage"]) ? record["loginImage"] : null,
  };
}

const parts = (hex: string): [number, number, number] => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)) as [number, number, number];

/** "r g b", the form the screens' colour tokens are written in. */
export const channels = (hex: string): string => parts(hex).join(" ");

/** `share` of `other` mixed into `hex`. */
export function mix(hex: string, other: string, share: number): string {
  const a = parts(hex);
  const b = parts(other);
  return `#${a.map((value, index) => Math.round(value + ((b[index] ?? 0) - value) * share).toString(16).padStart(2, "0")).join("")}`;
}

function luminance(hex: string): number {
  const [r, g, b] = parts(hex).map((value) => {
    const part = value / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How clearly one colour reads on another, from 1 (the same) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const WHITE = "#ffffff";
const NAVY = "#0f1b33";
/** White or navy lettering, whichever reads better on the colour. */
export const readableOn = (hex: string): string => (contrast(hex, WHITE) >= contrast(hex, NAVY) * 0.55 ? WHITE : NAVY);

/** Whether a background is dark or light, by which lettering reads on it. */
export const groundOf = (hex: string): "dark" | "light" => (readableOn(hex) === WHITE ? "dark" : "light");

/**
 * The logo picture for a background: the light colour logo on a dark one, the dark colour logo on a light one.
 * When only one of the two is chosen it is used on both; null means the built-in "B".
 */
export function logoFor(theme: Pick<AppTheme, "logo" | "logoLight">, ground: "dark" | "light"): string | null {
  return ground === "dark" ? (theme.logoLight ?? theme.logo) : (theme.logo ?? theme.logoLight);
}

export interface BrandColors {
  primary: string;
  primaryForeground: string;
  /** The top bar and the sign-in screen run from the shade colour to the primary colour. */
  brandStart: string;
  brandEnd: string;
  /** Lettering on that run. */
  onBrand: string;
  /** Lettering on a button drawn in the `onBrand` colour. */
  brandInk: string;
  /** The plain white the sign-in screen's login box sits on, in the light and the dark look alike, and lettering on it. */
  paper: string;
  onPaper: string;
  /** A thin line on that white. */
  paperLine: string;
  /** A button on that white, and its lettering: the primary colour, darkened when it is too pale to show on white. */
  paperButton: string;
  paperButtonInk: string;
}

/**
 * The colours the screens draw with. A chosen colour is kept as it is wherever it can be read; a primary colour too
 * close to the screen's own ground (black in the dark look, white in the light one) is moved until buttons show.
 */
export function brandColors(theme: Colours, scheme: "light" | "dark"): BrandColors {
  const chosen = primaryOf(theme);
  const shade = shadeOf(theme);
  const ground = scheme === "dark" ? "#0b1220" : WHITE;
  let primary = chosen;
  for (let step = 0; step < 6 && contrast(primary, ground) < 2.2; step += 1) primary = mix(primary, scheme === "dark" ? WHITE : "#000000", 0.2);
  const onBrand = readableOn(mix(shade, chosen, 0.5));
  const ink = [shade, chosen].sort((a, b) => contrast(b, onBrand) - contrast(a, onBrand))[0] ?? shade;
  let paperButton = chosen;
  for (let step = 0; step < 8 && contrast(paperButton, WHITE) < 3; step += 1) paperButton = mix(paperButton, "#000000", 0.2);
  return {
    paper: WHITE,
    onPaper: NAVY,
    paperLine: "#8a93a6",
    paperButton,
    paperButtonInk: readableOn(paperButton),
    primary,
    primaryForeground: readableOn(primary),
    brandStart: shade,
    brandEnd: chosen,
    onBrand,
    brandInk: contrast(ink, onBrand) >= 3 ? ink : onBrand === WHITE ? NAVY : WHITE,
  };
}
