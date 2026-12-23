import { useBranding } from "@/branding/branding-provider";
import { webSaleOn } from "@/pos/branding";

/** The way back from an admin screen: the till, or the dashboard while Web Sale is switched off. */
export function BackHomeLabel() {
  const { branding } = useBranding();
  return <>{webSaleOn(branding) ? "Back to POS" : "Back to dashboard"}</>;
}
