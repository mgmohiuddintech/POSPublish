import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { useBrand } from "@/lib/brand";
import { customerDisplay } from "@/lib/pos/customer-display";
import { afterOrderSeconds, customerScreenView, welcomeScreenView, type AfterOrder } from "@/lib/pos/customer-screen";
import { usePictures } from "@/lib/pos/picture-store";
import { shownPicture } from "@/lib/pos/pictures";
import { usePos } from "@/lib/pos/store";
import { pictureUri } from "@/lib/pos/till";
import { useThemeColors } from "@/lib/theme";

/** What follows an order that just ended: the thank-you after a sale, or the branch's wait before the ads. */
function useAfterOrder(count: number, saleId: string | undefined, wait: number, thankYou: boolean): AfterOrder | null {
  const [state, setState] = useState<AfterOrder | null>(null);
  const before = useRef(count);
  const thanked = useRef(saleId);
  useEffect(() => {
    const had = before.current > 0;
    before.current = count;
    if (count > 0) {
      setState(null);
      return;
    }
    if (saleId !== thanked.current) {
      thanked.current = saleId;
      if (saleId !== undefined && thankYou) {
        setState("thanks");
        return;
      }
    }
    if (had && wait > 0) setState((current) => current ?? "rest");
  }, [count, saleId, wait, thankYou]);
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(null), afterOrderSeconds(state, wait) * 1000);
    return () => clearTimeout(timer);
  }, [state, wait, saleId]);
  return state;
}

/**
 * Keeps the till's second screen showing the open order while a branch is open, and a welcome before that, so the
 * customer never sees the sign-in screen. Draws nothing on the till itself.
 */
export function CustomerScreen() {
  const pos = usePos();
  const c = useThemeColors();
  const systemName = useBrand().name;
  const { saved } = usePictures();
  const { company, branch, order, totals } = pos;
  const signedIn = pos.user !== null;
  const currency = pos.settings.currency;
  const layout = pos.settings.displayLayout;
  const adsUrl = pos.settings.adsOff ? "" : pos.settings.adsUrl;
  const { adsSize, adsRun, adsSide } = pos.settings;
  const after = useAfterOrder(order.lines.length, pos.lastSale?.id, pos.settings.adsWaitSeconds, pos.settings.thankYou);
  const saleTotal = pos.lastSale?.total;
  const logo = shownPicture(saved, pictureUri(company?.logo));
  const companyName = company?.name ?? "";
  const branchName = branch?.name ?? "";
  const open = signedIn && company !== null && branch !== null;

  useEffect(() => {
    const view = open
      ? customerScreenView({ companyName, branchName, logo, order, totals, currency, layout, adsUrl, adsOptions: { adsSize, adsRun, adsSide }, after, saleTotal })
      : welcomeScreenView({ systemName, companyName: signedIn ? companyName : "", logo: signedIn ? logo : "" });
    const push = () =>
      customerDisplay.show(view, {
        brand: c.brandStart,
        onBrand: c.onBrand,
        text: c.foreground,
        muted: c.mutedForeground,
        background: c.background,
        rule: c.border,
      });
    push();
    // Coming back to the app, or plugging the screen in meanwhile, shows the order again.
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") push();
    });
    return () => listener.remove();
  }, [open, signedIn, systemName, companyName, branchName, logo, order, totals, currency, layout, adsUrl, adsSize, adsRun, adsSide, after, saleTotal, c]);

  useEffect(() => () => customerDisplay.hide(), []);
  return null;
}
