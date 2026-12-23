/**
 * The backend API contract: endpoint paths, HTTP methods and how a session is attached to
 * requests. Nothing here is guessed. Every entry stays null until the real contract is
 * supplied; fill this file and live.ts in together, then set `contractReady` to true.
 */
import type { Session } from "./types";

export interface EndpointDef {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Path relative to VITE_API_BASE_URL, starting with "/". */
  path: string;
}

export type EndpointName =
  | "login"
  | "loginWithCard"
  | "companies"
  | "branches"
  | "applyContext"
  | "products"
  | "settings"
  | "saveSettings"
  | "tables"
  | "discountOptions"
  | "promotions"
  | "createPromotion"
  | "setPromotionActive"
  | "verifyLicense"
  | "register"
  | "users"
  | "createUser"
  | "setUserActive"
  | "holdOrder"
  | "heldOrders"
  | "resumeHeldOrder"
  | "stockInRules"
  | "stockIn"
  | "stockOut"
  | "stockTransactions"
  | "customerByCard"
  | "logout";

export const endpoints: Record<EndpointName, EndpointDef | null> = {
  login: null,
  loginWithCard: null,
  companies: null,
  branches: null,
  applyContext: null,
  products: null,
  settings: null,
  saveSettings: null,
  tables: null,
  discountOptions: null,
  promotions: null,
  createPromotion: null,
  setPromotionActive: null,
  verifyLicense: null,
  register: null,
  users: null,
  createUser: null,
  setUserActive: null,
  holdOrder: null,
  heldOrders: null,
  resumeHeldOrder: null,
  stockInRules: null,
  stockIn: null,
  stockOut: null,
  stockTransactions: null,
  customerByCard: null,
  logout: null,
};

/** Flip to true only once the endpoints above, `attachSession` and live.ts are complete. */
export const contractReady = false;

/**
 * Attaches the session to an outgoing request using the backend's own mechanism
 * (for example a header, or `credentials: "include"` for cookie sessions).
 * Left untouched until the backend authentication details are supplied.
 */
export function attachSession(init: RequestInit, _session: Session): RequestInit {
  return init;
}
