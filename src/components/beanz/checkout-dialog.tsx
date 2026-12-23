import { Banknote, CreditCard, Truck, Wallet } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import { TextField } from "@/components/beanz/field";
import { Spinner } from "@/components/beanz/states";
import { TouchKeyboard } from "@/components/beanz/touch-keyboard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ConfigurablePaymentMethod, CurrencyCode, PaymentInput, PaymentMethod, PaymentPlatform } from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { CASH_NOTE_VALUES, addCashNote, PAYMENT_METHODS, paymentMethodEnabled, paymentProblem, quickCashAmounts, settlePayment } from "@/pos/checkout";
import { formatMoney } from "@/pos/settings";

const ICONS: Record<PaymentMethod, ReactNode> = {
  cash: <Banknote aria-hidden="true" />,
  card: <CreditCard aria-hidden="true" />,
  visa: <CreditCard aria-hidden="true" />,
  mastercard: <CreditCard aria-hidden="true" />,
  bank_transfer: <CreditCard aria-hidden="true" />,
  prepaid_balance: <Wallet aria-hidden="true" />,
  platform: <Truck aria-hidden="true" />,
};

const CHOICE =
  "flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 px-2 py-2 text-center text-sm font-semibold transition-colors [&_svg]:size-5";
const chosen = (on: boolean) =>
  on ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-foreground hover:bg-accent";

/** The payment step of Checkout. It only collects how the customer pays; the sale is saved by the caller. */
export function CheckoutDialog({ open, total, tax, taxPercent, itemCount, currency, enabledPaymentMethods, cashNoteButtons = false, prepaidBalance, platforms, touchKeyboard, pending, error, onCancel, onPay }: {
  open: boolean;
  total: number;
  /** The tax added after discounts, and the branch's rate; nothing is shown when the rate is 0. */
  tax: number;
  taxPercent: number;
  itemCount: number;
  currency: CurrencyCode;
  /** The methods the branch allows at Checkout. */
  enabledPaymentMethods: readonly ConfigurablePaymentMethod[];
  cashNoteButtons?: boolean;
  /** The customer's prepaid balance, when the order has such a customer. */
  prepaidBalance: number | undefined;
  /** The delivery platforms the company has switched on. */
  platforms: readonly PaymentPlatform[];
  touchKeyboard: boolean;
  pending: boolean;
  /** Why the last attempt was refused; the order is untouched. */
  error: string | null;
  onCancel: () => void;
  onPay: (payment: PaymentInput) => void;
}) {
  const methods = PAYMENT_METHODS.filter(
    (item) =>
      item.value !== "card" &&
      paymentMethodEnabled(item.value, enabledPaymentMethods) &&
      (item.value !== "platform" || platforms.length > 0),
  );
  const [method, setMethod] = useState<PaymentMethod>(methods[0]?.value ?? "cash");
  const [given, setGiven] = useState("");
  const [reference, setReference] = useState("");
  const [platformId, setPlatformId] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const money = (amount: number) => formatMoney(amount, currency);
  const methodAvailable = methods.some((item) => item.value === method);
  const tendered = given.trim() === "" ? total : Number(given);
  const payment: PaymentInput = {
    method,
    tendered: method === "cash" ? tendered : total,
    ...(reference.trim() && (method === "bank_transfer" || method === "platform") ? { reference: reference.trim() } : {}),
    ...(method === "platform" && platformId ? { platformId } : {}),
  };
  const settled = !methodAvailable || paymentProblem(total, payment, prepaidBalance) ? null : settlePayment(total, payment);

  function choose(next: PaymentMethod) {
    setMethod(next);
    setProblem(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const found = !methodAvailable ? "That payment method is not enabled for this branch." : paymentProblem(total, payment, prepaidBalance);
    setProblem(found);
    if (!found) onPay(payment);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !pending) onCancel(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Checkout</DialogTitle>
          <DialogDescription>
            {itemCount} {itemCount === 1 ? "item" : "items"}. Choose how the customer pays.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="rounded-lg bg-accent px-4 py-3 text-accent-foreground">
            {taxPercent > 0 ? (
              <div className="mb-1 flex justify-between gap-3 text-sm">
                <span>Tax {taxPercent}%</span>
                <span data-testid="checkout-tax" className="tabular-nums">{money(tax)}</span>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-semibold">Net Total to pay</span>
              <span data-testid="checkout-total" className="text-3xl font-bold tabular-nums">{money(total)}</span>
            </div>
          </div>

          {total > 0 ? (
            <>
              {methods.length === 0 ? (
                <p role="alert" className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
                  No payment methods are enabled for this branch. An admin can enable them in Settings → Payment methods.
                </p>
              ) : null}
              <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {methods.map((item) => (
                  <button key={item.value} type="button" role="radio" aria-checked={method === item.value} disabled={pending}
                    onClick={() => choose(item.value)} className={cn(CHOICE, chosen(method === item.value))}>
                    {ICONS[item.value]}
                    {item.label}
                  </button>
                ))}
              </div>

              {methodAvailable && method === "cash" ? (
                <div className="space-y-3">
                  <TextField id="checkout-given" label="Amount given" inputMode={touchKeyboard ? "none" : "decimal"} autoComplete="off"
                    placeholder={total.toFixed(2)} value={given} disabled={pending}
                    onChange={(event) => { setGiven(event.target.value.replace(/[^\d.]/g, "")); setProblem(null); }} />
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(cashNoteButtons ? [total] : quickCashAmounts(total)).map((amount, index) => (
                      <Button key={amount} type="button" variant="outline" className="h-12 px-2 text-base tabular-nums" disabled={pending}
                        onClick={() => { setGiven(amount.toFixed(2)); setProblem(null); }}>
                        {index === 0 ? "Exact" : money(amount)}
                      </Button>
                    ))}
                  </div>
                  {cashNoteButtons ? <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Tap each note received. Every tap adds its value.</p>
                    <div role="group" aria-label="Cash note values" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {CASH_NOTE_VALUES[currency].map((note) => <Button key={note} type="button" variant="outline"
                        aria-label={`Add ${currency} ${note} note`} className="h-14 text-base tabular-nums" disabled={pending}
                        onClick={() => { setGiven((value) => addCashNote(value, note)); setProblem(null); }}>+ {money(note)}</Button>)}
                      <Button type="button" variant="outline" className="h-14" disabled={pending}
                        onClick={() => { setGiven("0.00"); setProblem(null); }}>Clear amount</Button>
                    </div>
                  </div> : null}
                  {touchKeyboard ? (
                    <TouchKeyboard layout="numeric" decimal onKey={(c) => { setGiven((value) => (c === "." && value.includes(".") ? value : value + c)); setProblem(null); }}
                      onBackspace={() => setGiven((value) => value.slice(0, -1))} />
                  ) : null}
                  <div className="flex items-baseline justify-between gap-3 rounded-lg border border-border px-4 py-3">
                    <span className="text-sm font-semibold text-foreground">Change</span>
                    <span data-testid="checkout-change" className="text-2xl font-bold tabular-nums text-foreground">{settled ? money(settled.change) : "—"}</span>
                  </div>
                </div>
              ) : null}

              {methodAvailable && (method === "card" || method === "visa" || method === "mastercard") ? (
                <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
                  Take {money(total)} on your card machine, then complete the sale. BeanzPOS only records the card payment.
                </p>
              ) : null}

              {methodAvailable && method === "prepaid_balance" ? (
                <p data-testid="checkout-balance" className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
                  {prepaidBalance === undefined
                    ? "This order has no customer with a prepaid balance. Tap the customer's card in Customer Details first."
                    : `Customer balance ${money(prepaidBalance)}. ${money(total)} will be taken from it.`}
                </p>
              ) : null}

              {methodAvailable && method === "platform" ? (
                <div role="radiogroup" aria-label="Delivery platform" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {platforms.map((platform) => (
                    <button key={platform.id} type="button" role="radio" aria-checked={platformId === platform.id} disabled={pending}
                      onClick={() => { setPlatformId(platform.id); setProblem(null); }} className={cn(CHOICE, "min-h-24", chosen(platformId === platform.id))}>
                      {platform.logoUrl ? <img src={platform.logoUrl} alt="" className="size-12 rounded-lg object-cover" /> : <Truck aria-hidden="true" />}
                      <span className="max-w-full truncate">{platform.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {methodAvailable && (method === "bank_transfer" || method === "platform") ? (
                <TextField id="checkout-reference" label={method === "platform" ? "Platform order number" : "Mada reference"} optional
                  maxLength={100} autoComplete="off" value={reference} disabled={pending} onChange={(event) => setReference(event.target.value)} />
              ) : null}
            </>
          ) : (
            <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">Nothing is left to pay on this order.</p>
          )}

          {problem ?? error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">{problem ?? error}</p>
          ) : null}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-14 px-6 text-base" disabled={pending} onClick={onCancel}>Cancel</Button>
            <Button type="submit" className="h-14 flex-1 px-6 text-base font-semibold" disabled={pending || (total > 0 && methods.length === 0)} aria-busy={pending}>
              {pending ? <><Spinner className="size-5" /> Saving sale…</> : "Complete sale"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
