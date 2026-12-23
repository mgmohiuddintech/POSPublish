import { Monitor, ReceiptText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import type { Branch, Company, CurrencyCode, DisplayLayout } from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { cartPricing, customerLabel, type Cart } from "@/pos/cart";
import { lineAmount, orderTotals, type OrderPricing } from "@/pos/order";
import { nativeDisplayContent } from "@/pos/native-display";
import { hideNativeCustomerDisplay, nativePrintMessage, nativePrintingAvailable, updateNativeCustomerDisplay } from "@/pos/native-printing";
import { scrollOffset, type ScrollLink } from "@/pos/order-scroll";
import { discountLabel } from "@/pos/promotions";
import { adsLink, adsPlacement, adsWait, afterOrderSeconds, formatMoney, type AdsOptions, type AfterOrder } from "@/pos/settings";

type DisplayProps = {
  cart: Cart;
  company: Company;
  branch: Branch;
  currency: CurrencyCode;
  /** The offers and discounts pricing the cart; without it only the cart's own discounts apply. */
  pricing?: OrderPricing;
  /** The item columns, from System Settings; "compact" when left out. */
  layout?: DisplayLayout;
  /** The branch's ads page, shown while the order has no items. */
  adsUrl?: string | undefined;
  /** The branch's choices for the ads: full or half screen, always or only while idle, and their side. */
  ads?: AdsOptions | undefined;
  /** The last completed sale, for the thank-you after it. */
  sale?: { id: string; total: number } | undefined;
  /** The cashier's scrolling of the order list; the customer cannot touch this screen. */
  scroll?: ScrollLink | undefined;
};

const LAYOUT_GRID: Record<Exclude<DisplayLayout, "compact">, string> = {
  item_qty_price: "grid grid-cols-[minmax(0,1fr)_5rem_minmax(6rem,auto)] gap-4",
  item_unit_qty_price: "grid grid-cols-[minmax(0,1fr)_minmax(6rem,auto)_4rem_minmax(6rem,auto)] gap-4",
};

/** In a BeanzPOS mobile app the device's own second screen is used; in a browser, a second window. */
export function CustomerDisplayControl(props: DisplayProps) {
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(nativePrintingAvailable()), []);
  return inApp ? <AppDisplayControl {...props} /> : <WindowDisplayControl {...props} />;
}

/**
 * Sends the open order to the app's customer screen as it changes. It starts by itself when a
 * second screen is connected, stays quiet when none is, and hides the order when the workspace leaves.
 */
function AppDisplayControl({ cart, company, currency, pricing }: DisplayProps) {
  const [wanted, setWanted] = useState(true);
  const [asked, setAsked] = useState(false);
  const [showing, setShowing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const content = JSON.stringify(nativeDisplayContent(cart, company.name, currency, pricing ?? cartPricing(cart)));
  const active = useRef(false);

  useEffect(() => {
    if (!wanted) return;
    let current = true;
    updateNativeCustomerDisplay(JSON.parse(content))
      .then(() => {
        if (!current) return;
        active.current = true;
        setShowing(true);
        setProblem(null);
      })
      .catch((error: unknown) => {
        if (!current) return;
        active.current = false;
        setShowing(false);
        setWanted(false);
        if (asked) setProblem(nativePrintMessage(error));
      });
    return () => {
      current = false;
    };
  }, [content, wanted, asked]);

  useEffect(
    () => () => {
      if (active.current) void hideNativeCustomerDisplay().catch(() => undefined);
      active.current = false;
    },
    [],
  );

  function stop() {
    setWanted(false);
    setShowing(false);
    active.current = false;
    hideNativeCustomerDisplay().catch((error: unknown) => setProblem(nativePrintMessage(error)));
  }

  return (
    <div className="col-span-2 min-w-0 xl:col-span-1">
      <div className="flex gap-2">
        <Button
          variant="outline"
          className="h-14 min-w-0 flex-1 px-3 font-semibold"
          aria-pressed={showing}
          onClick={() => {
            setProblem(null);
            setAsked(true);
            setWanted(true);
          }}
        >
          <Monitor /> Customer Display
        </Button>
        {showing ? (
          <Button variant="outline" size="icon" className="h-14 w-11 shrink-0" aria-label="Close customer display" title="Close customer display" onClick={stop}>
            <X />
          </Button>
        ) : null}
      </div>
      {showing ? <p role="status" className="mt-2 text-sm text-muted-foreground">Showing on the customer screen.</p> : null}
      {problem ? <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p> : null}
    </div>
  );
}

/** Render-only second window: the active order stays in the cashier's React tree and memory. */
function WindowDisplayControl(props: DisplayProps) {
  const [display, setDisplay] = useState<Window | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (!display) return;
    const timer = window.setInterval(() => {
      if (display.closed) setDisplay(null);
    }, 500);
    return () => {
      window.clearInterval(timer);
      display.close();
    };
  }, [display]);

  function openDisplay() {
    if (display && !display.closed) {
      display.focus();
      return;
    }
    const next = window.open("", "", "popup,width=1100,height=800");
    if (!next) {
      setBlocked(true);
      return;
    }
    const doc = next.document;
    doc.title = `Customer display · ${props.company.name} · BeanzPOS`;
    doc.documentElement.lang = "en";
    doc.documentElement.className = document.documentElement.className;
    const base = doc.createElement("base");
    base.href = document.baseURI;
    doc.head.append(base);
    const viewport = doc.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    doc.head.append(viewport);
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
      doc.head.append(node.cloneNode(true));
    });
    setBlocked(false);
    setDisplay(next);
  }

  return (
    <div className="col-span-2 min-w-0 xl:col-span-1">
      <div className="flex gap-2">
        <Button variant="outline" className="h-14 min-w-0 flex-1 px-3 font-semibold" onClick={openDisplay}>
          <Monitor /> Customer Display
        </Button>
        {display ? (
          <Button variant="outline" size="icon" className="h-14 w-11 shrink-0" aria-label="Close customer display" title="Close customer display" onClick={() => setDisplay(null)}>
            <X />
          </Button>
        ) : null}
      </div>
      {blocked ? <p role="alert" className="mt-2 text-sm text-destructive">Allow popups for this site, then try Customer Display again.</p> : null}
      {display && !display.closed ? createPortal(<CustomerDisplay {...props} />, display.document.body) : null}
    </div>
  );
}

/**
 * The customer's window: the branch's ads and the order, placed by the branch's ads choices.
 * The ads page keeps its place in the page and is only resized or shrunk, so it is never reloaded and its
 * passcode is asked for once, not after every order.
 */
/** What follows an order that just ended: the thank-you after a sale, or the branch's wait before the ads. */
function useAfterOrder(count: number, saleId: string | undefined, wait: number, thankYou: boolean): AfterOrder | null {
  const [state, setState] = useState<AfterOrder | null>(null);
  const before = useRef(count);
  // A sale made before this display opened is not thanked again.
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

export function CustomerDisplay(props: DisplayProps) {
  const ads = adsLink(props.adsUrl);
  const after = useAfterOrder(props.cart.lines.length, props.sale?.id, adsWait(props.ads?.adsWaitSeconds), props.ads?.thankYou === true);
  const thanks = after === "thanks" ? props.sale?.total : undefined;
  if (!ads) {
    return (
      <div className="h-dvh">
        <CustomerOrder {...props} thanks={thanks} />
      </div>
    );
  }
  const placement = adsPlacement(props.ads, props.cart.lines.length > 0 || after !== null);
  const right = props.ads?.adsSide === "right";
  // Side by side on a wide display, one above the other on a tall one.
  const first = "top-0 left-0 h-full w-1/2 portrait:h-1/2 portrait:w-full";
  const second = "top-0 right-0 h-full w-1/2 portrait:top-auto portrait:bottom-0 portrait:h-1/2 portrait:w-full";
  return (
    <>
      {/* In half screen the ads page keeps the whole display's size and is drawn at half scale, so the
          whole ad shows, smaller, instead of being cut to fit. */}
      <div
        data-testid="customer-display-ads-area"
        className={cn("fixed overflow-hidden bg-black", placement === "half" ? (right ? second : first) : "inset-0 size-full")}
      >
        <iframe
          src={ads}
          title="Ads"
          data-testid="customer-display-ads"
          data-placement={placement}
          allow="autoplay; fullscreen"
          className={cn(
            "border-0 bg-black",
            placement === "half" ? "absolute top-1/2 left-1/2 h-dvh w-screen max-w-none -translate-x-1/2 -translate-y-1/2 scale-50" : "size-full",
          )}
        />
      </div>
      {placement !== "full" ? (
        <div
          data-testid="customer-display-order"
          className={cn("fixed z-10", placement === "half" ? (right ? first : second) : "inset-0")}
        >
          <CustomerOrder {...props} thanks={thanks} />
        </div>
      ) : null}
    </>
  );
}

function CustomerOrder({ cart, company, branch, currency, pricing, layout = "compact", scroll, thanks }: DisplayProps & { thanks?: number | undefined }) {
  const totals = orderTotals(cart.lines, pricing ?? cartPricing(cart));
  const list = useRef<HTMLElement>(null);
  const count = cart.lines.length;
  const shown = useRef(0);

  // A new item goes to the bottom of the list: bring it into view, so older items move up.
  useEffect(() => {
    const box = list.current;
    if (box && count > shown.current) box.scrollTop = box.scrollHeight;
    shown.current = count;
  }, [count]);

  // The customer cannot scroll this screen, so it follows the cashier's order list.
  useEffect(
    () =>
      scroll?.listen((share) => {
        const box = list.current;
        if (box) box.scrollTop = scrollOffset(share, box.scrollHeight, box.clientHeight);
      }),
    [scroll],
  );
  return (
    <main className="flex h-full flex-col bg-background text-foreground">
      <header className="shrink-0 border-b border-border bg-card px-6 py-5 sm:px-10">
        <div className="mx-auto flex max-w-5xl items-center gap-4">
          {company.logoUrl ? <img src={company.logoUrl} alt={company.name} className="size-20 shrink-0 rounded-lg bg-card object-contain" /> : null}
          <div className="min-w-0">
            <h1 className="text-2xl font-bold break-words sm:text-3xl">{company.name}</h1>
            <p className="mt-1 text-muted-foreground">{branch.name}</p>
          </div>
        </div>
      </header>
      <section ref={list} data-testid="customer-display-items" className="min-h-0 w-full flex-1 overflow-y-auto" aria-label="Customer order">
        <div className="mx-auto w-full max-w-5xl px-6 py-6 sm:px-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold break-words">
            {customerLabel(cart.customer)}
            {cart.customer.takeaway || cart.customer.table ? <span data-testid="customer-display-table" className="text-muted-foreground"> · {cart.customer.takeaway ? "Takeaway" : cart.customer.table}</span> : null}
          </h2>
          <p className="text-muted-foreground">{totals.itemCount} {totals.itemCount === 1 ? "item" : "items"}</p>
        </div>
        {cart.lines.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center text-center">
            <ReceiptText aria-hidden="true" className="size-14 text-primary" />
            <p data-testid="customer-display-greeting" className="mt-5 text-2xl font-semibold">{thanks === undefined ? "Welcome" : "Thank you"}</p>
            <p className="mt-2 text-muted-foreground">{thanks === undefined ? "Your order will appear here" : `Total ${formatMoney(thanks, currency)}`}</p>
          </div>
        ) : layout !== "compact" ? (
          <table aria-label="Customer order items" data-layout={layout} className="block w-full border-y border-border">
            <thead className="block border-b border-border text-sm font-semibold tracking-wide text-muted-foreground uppercase">
              <tr className={cn(LAYOUT_GRID[layout], "py-3")}>
                <th scope="col" className="text-left font-semibold">Item</th>
                {layout === "item_unit_qty_price" ? <th scope="col" className="text-right font-semibold">Unit Price</th> : null}
                <th scope="col" className="text-center font-semibold">Qty</th>
                <th scope="col" className="text-right font-semibold">Price</th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-border">
              {cart.lines.map((line) => (
                <tr key={line.id} className={cn(LAYOUT_GRID[layout], "items-center py-5 text-lg sm:text-xl")}>
                  <td className="min-w-0 font-semibold break-words">{line.name}</td>
                  {layout === "item_unit_qty_price" ? <td className="text-right text-muted-foreground tabular-nums">{formatMoney(line.unitPrice, currency)}</td> : null}
                  <td className="text-center font-semibold tabular-nums">{line.quantity}</td>
                  <td className="text-right font-bold tabular-nums">{formatMoney(lineAmount(line), currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul aria-label="Customer order items" className="divide-y divide-border border-y border-border">
            {cart.lines.map((line) => (
              <li key={line.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-5">
                <div className="min-w-0">
                  <p className="text-lg font-semibold break-words sm:text-xl">{line.name}</p>
                  <p className="mt-1 text-muted-foreground tabular-nums">{line.quantity} × {formatMoney(line.unitPrice, currency)}</p>
                </div>
                <p className="self-center text-lg font-bold tabular-nums sm:text-xl">{formatMoney(lineAmount(line), currency)}</p>
              </li>
            ))}
          </ul>
        )}
        </div>
      </section>
      <footer className="shrink-0 border-t border-border bg-card px-6 py-6 sm:px-10">
        <dl className="mx-auto max-w-5xl space-y-2">
          <div className="flex justify-between gap-4 text-muted-foreground"><dt>Total</dt><dd className="tabular-nums">{formatMoney(totals.subtotal, currency)}</dd></div>
          {totals.offers.map((offer) => (
            <div key={offer.id} className="flex justify-between gap-4 font-medium text-primary"><dt>Offer: {offer.name}</dt><dd className="tabular-nums">−{formatMoney(offer.amount, currency)}</dd></div>
          ))}
          {cart.discount ? (
            <div className="flex justify-between gap-4 font-medium text-primary"><dt>{discountLabel(cart.discount)}</dt><dd className="tabular-nums">−{formatMoney(totals.manualDiscount, currency)}</dd></div>
          ) : null}
          {totals.discountPercent > 0 ? (
            <div className="flex justify-between gap-4 font-medium text-primary"><dt>Customer discount ({totals.discountPercent}%)</dt><dd data-testid="customer-display-discount" className="tabular-nums">−{formatMoney(totals.discount, currency)}</dd></div>
          ) : null}
          {totals.taxPercent > 0 ? (
            <div className="flex justify-between gap-4 text-muted-foreground"><dt>Tax {totals.taxPercent}%</dt><dd data-testid="customer-display-tax" className="tabular-nums">{formatMoney(totals.tax, currency)}</dd></div>
          ) : null}
          <div className="flex flex-wrap justify-between gap-3 border-t border-border pt-4 text-3xl font-bold"><dt>Net Total</dt><dd data-testid="customer-display-total" className="text-primary tabular-nums">{formatMoney(totals.total, currency)}</dd></div>
        </dl>
      </footer>
    </main>
  );
}