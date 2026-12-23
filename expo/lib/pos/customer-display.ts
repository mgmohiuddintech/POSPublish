// The till's second, customer-facing screen. Only an Android build that contains the screen's native part can
// reach one; everywhere else (Quick view, iPhone, an older build) these calls do nothing and say why.
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import type { CustomerScreenView } from "./customer-screen";

interface NativeDisplay {
  hasScreen(): boolean;
  show(payload: string): boolean;
  hide(): boolean;
  /** Missing in builds made before ads. */
  openAds?(url: string, done: string): boolean;
  /** Missing in builds made before the customer screen followed the cashier's list. */
  scroll?(share: number): boolean;
}

const native = Platform.OS === "android" ? requireOptionalNativeModule<NativeDisplay>("BeanzCustomerDisplay") : null;

export type CustomerDisplayState = "found" | "none" | "unsupported";

export const customerDisplay = {
  /** Whether this device has a second screen the app can use right now. */
  state(): CustomerDisplayState {
    if (!native) return "unsupported";
    try {
      return native.hasScreen() ? "found" : "none";
    } catch {
      return "none";
    }
  },
  show(view: CustomerScreenView, colours: { brand: string; onBrand: string; text: string; muted: string; background: string; rule: string }) {
    try {
      native?.show(JSON.stringify({ ...view, ...colours }));
    } catch {
      // The second screen is optional: the till keeps working without it.
    }
  },
  /** Whether this build can show the ads page on the till's own screen, where its passcode is typed. */
  canOpenAds(): boolean {
    return typeof native?.openAds === "function";
  },
  /** Opens the ads page on the till's own screen to type its passcode; closing it sends the page back to the customer screen. */
  openAds(url: string, done: string): boolean {
    try {
      return native?.openAds?.(url, done) === true;
    } catch {
      return false;
    }
  },
  /** Moves the customer's item list to the same place as the cashier's: 0 is the top, 1 the newest items. */
  scroll(share: number) {
    try {
      native?.scroll?.(share);
    } catch {
      // The second screen is optional.
    }
  },
  hide() {
    try {
      native?.hide();
    } catch {
      // Nothing was showing.
    }
  },
};

export function customerDisplayText(state: CustomerDisplayState): string {
  if (state === "found") return "A customer screen is connected. It shows the open order by itself.";
  if (state === "none") return "No second screen was found on this device.";
  return Platform.OS === "android" ? "This build of the app cannot use a customer screen yet. Install the newest build." : "A customer screen works only in the Android app on a till with a second screen.";
}
