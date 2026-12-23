import { AlertCircle, CircleCheck, Nfc } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";

import { SelectField, TextField } from "@/components/beanz/field";
import { TouchKeyboard } from "@/components/beanz/touch-keyboard";
import { Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, type CurrencyCode, type DiningTable, type OrderCustomer } from "@/integrations/beanz";
import { NO_CUSTOMER, cardSummary, cleanCustomer, discountPercentOf } from "@/pos/cart";
import { CardReadError, cardReadMessage, readCardNumber } from "@/pos/nfc";
import { useExpireOnSessionError } from "@/session/session-provider";

/**
 * Customer details for an order. In "new" mode it sits in front of a new cart (Continue, Skip,
 * Cancel); in "edit" mode it changes the details on the cart already open (Save, Cancel).
 */
export function CustomerDialog({
  open,
  mode,
  initial,
  currency,
  findByCard,
  tables = [],
  touchKeyboard = false,
  onSubmit,
  onCancel,
}: {
  open: boolean;
  mode: "new" | "edit";
  initial: OrderCustomer;
  currency: CurrencyCode;
  /** The branch's tables for the Table dropdown; empty until they load. */
  tables?: readonly DiningTable[];
  /** Show the on-screen keyboard instead of the device's own. */
  touchKeyboard?: boolean;
  /** Looks up the customer a tapped card belongs to. */
  findByCard: (cardNumber: string) => Promise<OrderCustomer>;
  onSubmit: (customer: OrderCustomer) => void;
  onCancel: () => void;
}) {
  const mobileRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onCancel())}>
      <DialogContent
        className="max-h-dvh overflow-y-auto"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          mobileRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Customer Details</DialogTitle>
          <DialogDescription>
            {mode === "new"
              ? "Every field is optional. Skip for a walk-in customer."
              : "Every field is optional. Leave them blank for a walk-in customer."}
          </DialogDescription>
        </DialogHeader>
        {/* Mounted with the dialog, so the fields start from `initial` every time it opens. */}
        <CustomerForm
          mode={mode}
          initial={initial}
          mobileRef={mobileRef}
          currency={currency}
          findByCard={findByCard}
          tables={tables}
          touchKeyboard={touchKeyboard}
          onSubmit={onSubmit}
          onCancel={onCancel}
        />
      </DialogContent>
    </Dialog>
  );
}

function CustomerForm({
  mode,
  initial,
  mobileRef,
  currency,
  findByCard,
  tables,
  touchKeyboard,
  onSubmit,
  onCancel,
}: {
  mode: "new" | "edit";
  initial: OrderCustomer;
  currency: CurrencyCode;
  tables: readonly DiningTable[];
  touchKeyboard: boolean;
  mobileRef: RefObject<HTMLInputElement | null>;
  findByCard: (cardNumber: string) => Promise<OrderCustomer>;
  onSubmit: (customer: OrderCustomer) => void;
  onCancel: () => void;
}) {
  const [mobile, setMobile] = useState(initial.mobile);
  const [name, setName] = useState(initial.name);
  const [table, setTable] = useState(initial.table ?? "");
  const [takeaway, setTakeaway] = useState(initial.takeaway === true);
  /** The field the on-screen keyboard types into. */
  const [typingIn, setTypingIn] = useState<"mobile" | "name">("mobile");
  // A resumed order keeps its table even when the list no longer has it.
  const tableNames = [...new Set([...tables.map((t) => t.name), ...(initial.table ? [initial.table] : [])])];
  /** What the tapped card brought: its discount and account details. Typing other details removes them. */
  const [discountPercent, setDiscountPercent] = useState(discountPercentOf(initial));
  const [cardInfo, setCardInfo] = useState(initial.card);
  const summary = cardSummary(cardInfo, currency);

  function forgetCard() {
    setDiscountPercent(0);
    setCardInfo(undefined);
  }
  function editMobile(next: string) {
    setMobile(next.slice(0, 20));
    forgetCard();
  }
  function editName(next: string) {
    setName(next.slice(0, 80));
    forgetCard();
  }
  const [card, setCard] = useState<
    { state: "idle" } | { state: "waiting" | "finding" } | { state: "found" | "problem"; text: string }
  >({ state: "idle" });
  const [lookupError, setLookupError] = useState<unknown>(null);
  const listening = useRef<AbortController | null>(null);
  useExpireOnSessionError(lookupError);

  // Stop listening for a card when the dialog closes.
  useEffect(() => () => listening.current?.abort(), []);

  const busy = card.state === "waiting" || card.state === "finding";

  async function tapCard() {
    if (busy) {
      listening.current?.abort();
      return;
    }
    const controller = new AbortController();
    listening.current = controller;
    setLookupError(null);
    setCard({ state: "waiting" });
    try {
      const cardNumber = await readCardNumber(controller.signal);
      setCard({ state: "finding" });
      const customer = await findByCard(cardNumber);
      if (controller.signal.aborted) return;
      // The fields are filled in; the cashier still confirms with Continue or Save.
      setMobile(customer.mobile);
      setName(customer.name);
      setDiscountPercent(discountPercentOf(customer));
      setCardInfo(customer.card);
      setCard({ state: "found", text: "Card read. Check the details, then continue." });
    } catch (error) {
      if (error instanceof CardReadError) {
        const text = cardReadMessage(error.problem);
        setCard(text ? { state: "problem", text } : { state: "idle" });
      } else if (!controller.signal.aborted) {
        setLookupError(error);
        setCard({ state: "problem", text: errorMessage(error) });
      }
    } finally {
      controller.abort();
      if (listening.current === controller) listening.current = null;
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(cleanCustomer({ mobile, name, discountPercent, table, takeaway, ...(cardInfo ? { card: cardInfo } : {}) }));
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Button type="button" variant="outline" className="h-12 w-full" onClick={() => void tapCard()}>
          {busy ? <Spinner /> : <Nfc />} {busy ? "Cancel Card Tap" : "Tap Customer Card"}
        </Button>
        {card.state === "waiting" || card.state === "finding" ? (
          <p role="status" className="text-sm font-medium text-foreground">
            {card.state === "waiting"
              ? "Hold the customer's card against the back of this device…"
              : "Finding the customer…"}
          </p>
        ) : null}
        {card.state === "found" ? (
          <p role="status" className="flex items-start gap-2 text-sm font-medium text-foreground">
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>{card.text}</span>
          </p>
        ) : null}
        {card.state === "problem" ? (
          <p role="alert" className="flex items-start gap-2 text-sm font-medium text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{card.text}</span>
          </p>
        ) : null}
      </div>
      <label htmlFor="customer-takeaway" className="flex cursor-pointer items-center gap-3 py-2 font-semibold text-foreground">
        <Checkbox
          id="customer-takeaway"
          checked={takeaway}
          onCheckedChange={(checked) => {
            setTakeaway(checked === true);
            if (checked === true) setTable("");
          }}
          className="size-5"
        />
        Takeaway
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField id="customer-table" label="Table Number" optional disabled={takeaway} value={takeaway ? "" : table} onChange={(e) => setTable(e.target.value)}>
          <option value="">No table</option>
          {tableNames.map((tableName) => (
            <option key={tableName} value={tableName}>
              {tableName}
            </option>
          ))}
        </SelectField>
        <TextField
          id="customer-mobile"
          label="Mobile Number"
          optional
          ref={mobileRef}
          type="tel"
          inputMode={touchKeyboard ? "none" : "numeric"}
          autoComplete="off"
          enterKeyHint="next"
          maxLength={20}
          value={mobile}
          onFocus={() => setTypingIn("mobile")}
          onChange={(e) => editMobile(e.target.value)}
        />
        <TextField
          id="customer-name"
          label="Customer Name"
          optional
          inputMode={touchKeyboard ? "none" : "text"}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={80}
          value={name}
          onFocus={() => setTypingIn("name")}
          onChange={(e) => editName(e.target.value)}
        />
      </div>
      {touchKeyboard ? (
        <TouchKeyboard
          key={typingIn}
          layout={typingIn === "mobile" ? "numeric" : "text"}
          onKey={(c) => (typingIn === "mobile" ? editMobile(mobile + c) : editName(name + c))}
          onBackspace={() => (typingIn === "mobile" ? editMobile(mobile.slice(0, -1)) : editName(name.slice(0, -1)))}
        />
      ) : null}
      {discountPercent > 0 || summary.length > 0 ? (
        <div className="space-y-1 rounded-lg bg-accent px-4 py-3 text-sm text-accent-foreground">
          {summary.length > 0 ? (
            <p data-testid="card-info" className="font-medium">
              {summary.join(" · ")}
            </p>
          ) : null}
          {discountPercent > 0 ? (
            <p data-testid="card-discount" className="font-semibold">
              Customer discount available: {discountPercent}%. Press Discounts on the order to use it.
            </p>
          ) : null}
        </div>
      ) : null}
      <DialogFooter className="gap-2 pt-2 sm:gap-2">
        <Button type="button" variant="ghost" className="h-12 px-5" onClick={onCancel}>
          Cancel
        </Button>
        {mode === "new" ? (
          <Button
            type="button"
            variant="outline"
            className="h-12 px-5"
            onClick={() => onSubmit(cleanCustomer({ ...NO_CUSTOMER, table, takeaway }))}
          >
            Skip
          </Button>
        ) : null}
        <Button type="submit" className="h-12 px-6">
          {mode === "new" ? "Continue" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}
