// The app's sign-in screen template, the same on every till; only the system admin changes it.
// A copy of src/pos/login-template.ts, which the server checks a save with; change both together.
export type LoginLayout = "half" | "full";
export type LoginSide = "left" | "right";
export interface LoginLink {
  label: string;
  /** Always an http(s) address. */
  url: string;
}
export interface LoginTemplate {
  /** "half": a picture on one half and the login box on the other. "full": the theme's colours edge to edge. */
  layout: LoginLayout;
  /** The half the login box sits on when the screen is sideways. Upright, the picture is on top. */
  side: LoginSide;
  /** Whether the footer (system logo, slogan, text and links) shows. */
  footer: boolean;
  slogan: string;
  text: string;
  links: LoginLink[];
}

export const LOGIN_SLOGAN_MAX = 60;
export const LOGIN_TEXT_MAX = 160;
export const LOGIN_LINKS_MAX = 3;
export const LOGIN_LINK_LABEL_MAX = 30;
export const LOGIN_LINK_URL_MAX = 200;
/** The sign-in picture is an embedded JPEG, PNG or WebP; the screen shrinks it first. */
export const LOGIN_IMAGE_MAX_CHARS = 600_000;
export const LOGIN_IMAGE_SIZE = 1280;
/** A sideways screen narrower than this is still drawn as an upright one. */
export const LOGIN_WIDE_FROM = 560;

export const defaultLogin: LoginTemplate = { layout: "half", side: "right", footer: false, slogan: "", text: "", links: [] };

/** A web address as it is opened: "example.com" becomes "https://example.com". Null when it is not one. */
export function linkAddress(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const typed = value.trim();
  if (!typed || typed.length > LOGIN_LINK_URL_MAX || /\s/.test(typed)) return null;
  const address = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
  if (!/^https?:\/\/[^/?#.]+(\.[^/?#.]+)+([/?#].*)?$/i.test(address)) return null;
  return address.length > LOGIN_LINK_URL_MAX ? null : address;
}

const words = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Anything unexpected falls back to the built-in template, so a bad record can never break the sign-in screen. */
export function normalizeLogin(raw: unknown): LoginTemplate {
  const record = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(record["links"]) ? record["links"] : [];
  const links: LoginLink[] = [];
  for (const item of list) {
    const link = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const label = words(link["label"], LOGIN_LINK_LABEL_MAX);
    const url = linkAddress(link["url"]);
    if (label && url && links.length < LOGIN_LINKS_MAX) links.push({ label, url });
  }
  return {
    layout: record["layout"] === "full" ? "full" : "half",
    side: record["side"] === "left" ? "left" : "right",
    footer: record["footer"] === true,
    slogan: words(record["slogan"], LOGIN_SLOGAN_MAX),
    text: words(record["text"], LOGIN_TEXT_MAX),
    links,
  };
}

/** What is wrong with the footer links as typed, in the person's words; null when they can be saved. Empty rows are left out. */
export function linksProblem(rows: readonly { label: string; url: string }[]): string | null {
  for (const row of rows) {
    const label = row.label.trim();
    const url = row.url.trim();
    if (!label && !url) continue;
    if (!label) return "Give each link a name.";
    if (!linkAddress(url)) return `Enter a web address for "${label}", such as example.com.`;
  }
  return null;
}

/** The rows as they are saved: empty rows dropped, addresses completed. */
export function savedLinks(rows: readonly { label: string; url: string }[]): LoginLink[] {
  return normalizeLogin({ links: rows }).links;
}

export function loginImageProblem(value: string): string | null {
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)) return "Choose a PNG, JPEG or WebP picture.";
  if (value.length > LOGIN_IMAGE_MAX_CHARS) return "That picture is too large. Choose a smaller one.";
  return null;
}

/**
 * Whether the screen is sideways (landscape): the two halves then sit side by side, the theme on one and plain white on the other.
 * Upright, the screen is plain white with the picture, when there is one, on top.
 */
export const sideBySide = (width: number, height: number): boolean => width > height && width >= LOGIN_WIDE_FROM;
