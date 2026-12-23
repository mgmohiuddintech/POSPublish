import { packExpired, packLabel } from "@/pos/lookup";
import {
  CircleAlert,
  CircleCheck,
  Minus,
  Pause,
  Percent,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  UserRound,
} from "lucide-react";

import { Spinner } from "@/components/beanz/states";
import { scrollShare } from "@/pos/order-scroll";
import { SwipeOrderItem } from "@/components/beanz/swipe-order-item";
import { Button } from "@/components/ui/button";
import type { CurrencyCode, OrderCustomer, OrderDiscount } from "@/integrations/beanz";
import { cardSummary, customerLabel } from "@/pos/cart";
import { lineAmount, orderTotals, type OrderLine, type OrderPricing } from "@/pos/order";
import { discountLabel } from "@/pos/promotions";
import { formatMoney } from "@/pos/settings";

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_7.75rem_4rem] items-center gap-2";
const STEP_BUTTON =
  "flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-accent hover:text-accent-foreground [&_svg]:size-4";

export function OrderPanel({
  lines,
  customer,
  discount,
  pricing,
  onEditDiscount,
  currency,
  onChangeQuantity,
  onClear,
  canIncrease,
  onEditCustomer,
  onHold,
  holding,
  holdError,
  notice,
  onCheckout,
  onScrollShare,
}: {
  /** Told how far down the item list is scrolled (0 top, 1 bottom), for the customer display. */
  onScrollShare?: ((share: number) => void) | undefined;
  lines: readonly OrderLine[];
  customer: OrderCustomer;
  /** The cashier's discount on this order, if any. */
  discount: OrderDiscount | undefined;
  /** Offers, the cashier's discount and the card discount that price this order. */
  pricing: OrderPricing;
  /** Left out when the user may not give a discount. */
  onEditDiscount?: (() => void) | undefined;
  currency: CurrencyCode;
  onChangeQuantity: (id: string, delta: number) => void;
  onClear: () => void;
  /** False once all of a product's stock is on the order. */
  canIncrease: (id: string) => boolean;
  onEditCustomer: () => void;
  onHold: () => void;
  holding: boolean;
  /** Shown when the last hold attempt failed; the cart is untouched. */
  holdError: string | null;
  /** A short confirmation, such as "Order H-0001 held." */
  notice: string | null;
  /** Opens the payment step; the sale is saved and its receipt printed from there. */
  onCheckout: () => void;
}) {
  const hasCustomer = customer.name !== "" || customer.mobile !== "";
  const totals = orderTotals(lines, pricing);
  const card = cardSummary(customer.card, currency);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border py-3 pr-20 pl-5 lg:pr-5">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground">Current order</h2>
          <p className="text-sm font-medium text-muted-foreground">
            {totals.itemCount} {totals.itemCount === 1 ? "item" : "items"}
          </p>
        </div>
        {lines.length > 0 ? (
          <Button variant="ghost" className="h-10 px-3 text-muted-foreground" onClick={onClear}>
            <Trash2 /> Clear
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border px-5 py-2.5">
        <span className="flex size-9 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <UserRound aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0">
          <p
            data-testid="order-customer"
            className="truncate text-sm font-semibold text-foreground"
          >
            {customerLabel(customer)}
          </p>
          {customer.takeaway || customer.table ? (
            <p data-testid="order-table" className="truncate text-xs font-semibold text-foreground">
              {customer.takeaway ? "Takeaway" : customer.table}
            </p>
          ) : null}
          {customer.mobile ? (
            <p
              data-testid="order-customer-mobile"
              className="truncate text-xs text-muted-foreground tabular-nums"
            >
              {customer.mobile}
            </p>
          ) : null}
          {card.length > 0 ? (
            <p data-testid="order-customer-card" className="text-xs font-medium text-primary">
              {card.join(" · ")}
            </p>
          ) : null}
        </div>
        <Button variant="outline" className="h-10 px-3" onClick={onEditCustomer}>
          {hasCustomer ? <Pencil /> : <Plus />}
          {hasCustomer ? "Edit customer" : "Add customer"}
        </Button>
      </div>

      <div
        className={`${COLUMNS} border-b border-border px-5 py-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase`}
      >
        <span>Item</span>
        <span className="text-center">Qty</span>
        <span className="text-right">Amount</span>
      </div>

      <div
        className="min-h-40 flex-1 overflow-y-auto"
        data-testid="order-items-scroll"
        onScroll={(event) => {
          const list = event.currentTarget;
          onScrollShare?.(scrollShare(list.scrollTop, list.scrollHeight, list.clientHeight));
        }}
      >
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
            <ReceiptText aria-hidden="true" className="size-10 text-muted-foreground/60" />
            <p className="mt-3 font-semibold text-foreground">No items yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Items added to this order will be listed here.
            </p>
          </div>
        ) : (
          <ul aria-label="Order items">
            {lines.map((line) => (
              <SwipeOrderItem key={line.id} className={`${COLUMNS} border-b border-border px-5 py-2.5 text-sm`} onRemove={() => onChangeQuantity(line.id, -line.quantity)}>
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-foreground">{line.name}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {formatMoney(line.unitPrice, currency)} each
                  </span>
                  {(line.packs ?? []).map((pack, at) => {
                    const expired = packExpired(pack, new Date().toISOString().slice(0, 10));
                    return (
                      <span key={`${pack.batch}-${pack.expiry}-${at}`} className={`block text-xs ${expired ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
                        {packLabel(pack)}
                        {expired ? " · Expired" : ""}
                      </span>
                    );
                  })}
                </span>
                <span className="flex items-center justify-between">
                  <button
                    type="button"
                    className={STEP_BUTTON}
                    onClick={() => onChangeQuantity(line.id, -1)}
                    aria-label={
                      line.quantity === 1 ? `Remove ${line.name}` : `Decrease ${line.name}`
                    }
                  >
                    {line.quantity === 1 ? <Trash2 /> : <Minus />}
                  </button>
                  <span
                    className="w-8 text-center text-base font-bold tabular-nums"
                    aria-label={`Quantity ${line.quantity}`}
                  >
                    {line.quantity}
                  </span>
                  <button
                    type="button"
                    className={`${STEP_BUTTON} disabled:cursor-not-allowed disabled:opacity-40`}
                    disabled={!canIncrease(line.id)}
                    onClick={() => onChangeQuantity(line.id, 1)}
                    aria-label={`Increase ${line.name}`}
                  >
                    <Plus />
                  </button>
                </span>
                <span className="text-right font-semibold tabular-nums">
                  {formatMoney(lineAmount(line), currency)}
                </span>
              </SwipeOrderItem>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-border bg-secondary/60 px-5 py-4">
        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatMoney(totals.subtotal, currency)}</dd>
          </div>
          {totals.offers.map((offer) => (
            <div key={offer.id} data-testid="order-offer" className="flex justify-between gap-3 font-medium text-primary">
              <dt className="min-w-0 truncate">Offer: {offer.name}</dt>
              <dd className="shrink-0 tabular-nums">−{formatMoney(offer.amount, currency)}</dd>
            </div>
          ))}
          {discount ? (
            <div className="flex justify-between gap-3 font-medium text-primary">
              <dt className="min-w-0 truncate">
                {discountLabel(discount)}
              </dt>
              <dd data-testid="order-manual-discount" className="shrink-0 tabular-nums">
                −{formatMoney(totals.manualDiscount, currency)}
              </dd>
            </div>
          ) : null}
          {totals.discountPercent > 0 ? (
            <div className="flex justify-between font-medium text-primary">
              <dt>Customer discount ({totals.discountPercent}%)</dt>
              <dd data-testid="order-discount" className="tabular-nums">
                −{formatMoney(totals.discount, currency)}
              </dd>
            </div>
          ) : null}
          {totals.taxPercent > 0 ? (
            <div className="flex justify-between gap-3 text-muted-foreground">
              <dt>Tax {totals.taxPercent}%</dt>
              <dd data-testid="order-tax" className="shrink-0 tabular-nums">{formatMoney(totals.tax, currency)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-border pt-2 text-xl font-bold text-foreground">
            <dt>Net Total</dt>
            <dd data-testid="order-total" className="tabular-nums">
              {formatMoney(totals.total, currency)}
            </dd>
          </div>
        </dl>
        {holdError ? (
          <p
            role="alert"
            className="mt-3 flex gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive"
          >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{holdError}</span>
          </p>
        ) : notice ? (
          <p
            role="status"
            className="mt-3 flex gap-2 rounded-lg bg-accent px-3 py-2.5 text-sm font-medium text-accent-foreground"
          >
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{notice}</span>
          </p>
        ) : null}
        <div className={`mt-3 grid gap-2 ${onEditDiscount ? "grid-cols-2" : "grid-cols-1"}`}>
        {onEditDiscount ? (
          <Button
            variant="outline"
            className="h-12 min-w-0 px-2 text-base font-semibold"
            onClick={onEditDiscount}
            disabled={lines.length === 0}
          >
            <Percent /> Discounts
          </Button>
        ) : null}
        <Button
          variant="outline"
          className="h-12 min-w-0 px-2 text-base font-semibold"
          onClick={onHold}
          disabled={lines.length === 0 || holding}
        >
          {holding ? <Spinner className="size-4" /> : <Pause />}
          {holdError ? "Retry Hold Order" : "Hold Order"}
        </Button>
        </div>
        <Button
          className="mt-2 h-14 w-full text-base font-semibold"
          onClick={onCheckout}
          disabled={lines.length === 0 || holding}
        >
          Checkout
        </Button>
      </div>
    </div>
  );
}
