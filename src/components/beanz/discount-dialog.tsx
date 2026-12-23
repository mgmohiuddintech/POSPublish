import { Check } from "lucide-react";

import { Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CurrencyCode, DiscountOption, OrderDiscount } from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { discountOptionText } from "@/pos/promotions";

const CHOICE =
  "flex min-h-16 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60";
const CHOICE_ON = "border-primary bg-accent text-accent-foreground";
const CHOICE_OFF = "border-border bg-card text-foreground hover:bg-accent";

/**
 * The discounts of the open order. Nothing is typed: the cashier presses one of the company's
 * ready-made discounts, sees the item offers that apply by themselves, and presses Customer
 * Discount to use the discount of the order's customer.
 */
export function DiscountDialog({
  open,
  selected,
  options,
  optionsError,
  onRetryOptions,
  itemOffers,
  customerPercent,
  customerApplied,
  currency,
  onPick,
  onToggleCustomer,
  onClose,
}: {
  open: boolean;
  selected: OrderDiscount | undefined;
  /** Undefined while they load. */
  options: readonly DiscountOption[] | undefined;
  optionsError: string | null;
  onRetryOptions: () => void;
  /** Active item offers; they apply by themselves and are only listed here. */
  itemOffers: readonly { id: string; name: string; summary: string }[];
  /** The discount the order's customer has, 0 when none. */
  customerPercent: number;
  customerApplied: boolean;
  currency: CurrencyCode;
  /** `undefined` removes the picked discount. */
  onPick: (discount: OrderDiscount | undefined) => void;
  onToggleCustomer: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Discounts</DialogTitle>
          <DialogDescription>Press a discount to use it on this order. Press it again to remove it.</DialogDescription>
        </DialogHeader>

        <section aria-labelledby="discount-order-heading" className="space-y-2">
          <h3 id="discount-order-heading" className="text-sm font-semibold text-foreground">
            Order discount
          </h3>
          {optionsError ? (
            <div role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive">
              <p>{optionsError}</p>
              <Button type="button" variant="outline" className="mt-2 h-10" onClick={onRetryOptions}>
                Try again
              </Button>
            </div>
          ) : !options ? (
            <p role="status" className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
              <Spinner /> Loading discounts…
            </p>
          ) : options.length === 0 ? (
            <p className="text-sm text-muted-foreground">No discounts are set up for this company.</p>
          ) : (
            <ul aria-label="Order discounts" className="grid gap-2 sm:grid-cols-2">
              {options.map((option) => {
                const on = selected?.id === option.id;
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      className={cn(CHOICE, on ? CHOICE_ON : CHOICE_OFF)}
                      onClick={() => onPick(on ? undefined : { ...option })}
                    >
                      <span className="min-w-0">
                        <span className="block leading-snug font-semibold">{option.name}</span>
                        <span className="block text-sm text-muted-foreground">
                          {discountOptionText(option, currency)}
                        </span>
                      </span>
                      {on ? <Check aria-hidden="true" className="size-5 shrink-0 text-primary" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="discount-customer-heading" className="space-y-2">
          <h3 id="discount-customer-heading" className="text-sm font-semibold text-foreground">
            Customer discount
          </h3>
          <button
            type="button"
            aria-pressed={customerApplied && customerPercent > 0}
            disabled={customerPercent <= 0}
            className={cn(CHOICE, customerApplied && customerPercent > 0 ? CHOICE_ON : CHOICE_OFF)}
            onClick={onToggleCustomer}
          >
            <span className="min-w-0">
              <span className="block leading-snug font-semibold">Customer Discount</span>
              <span data-testid="customer-discount-text" className="block text-sm text-muted-foreground">
                {customerPercent > 0
                  ? `${customerPercent}% off for this customer`
                  : "This order's customer has no discount."}
              </span>
            </span>
            {customerApplied && customerPercent > 0 ? (
              <Check aria-hidden="true" className="size-5 shrink-0 text-primary" />
            ) : null}
          </button>
        </section>

        <section aria-labelledby="discount-items-heading" className="space-y-2">
          <h3 id="discount-items-heading" className="text-sm font-semibold text-foreground">
            Item offers
          </h3>
          {itemOffers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No item offers are running.</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">These come off by themselves when the items are on the order.</p>
              <ul aria-label="Item offers" className="divide-y divide-border rounded-xl border border-border">
                {itemOffers.map((offer) => (
                  <li key={offer.id} className="px-4 py-2.5">
                    <p className="font-semibold text-foreground">{offer.name}</p>
                    <p className="text-sm text-muted-foreground">{offer.summary}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <DialogFooter className="pt-2">
          <Button type="button" className="h-12 px-8" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
