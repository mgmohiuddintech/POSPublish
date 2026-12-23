import { format, parseISO } from "date-fns";
import { useState, type FormEvent } from "react";

import { TextField } from "@/components/beanz/field";
import { Spinner } from "@/components/beanz/states";
import { TouchKeyboard } from "@/components/beanz/touch-keyboard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CurrencyCode } from "@/integrations/beanz";
import { paymentLabel } from "@/pos/reports";
import { formatMoney } from "@/pos/settings";
import {
  cashAmountProblem,
  cashDifference,
  differenceLabel,
  SHIFT_NOTE_MAX,
  type Shift,
} from "@/pos/shifts";

export type ShiftStep = "open" | "close" | "closed";

function Row({
  label,
  value,
  strong,
  testId,
}: {
  label: string;
  value: string;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className={strong ? "font-semibold text-foreground" : "text-muted-foreground"}>
        {label}
      </dt>
      <dd
        data-testid={testId}
        className={
          strong
            ? "text-lg font-bold tabular-nums text-foreground"
            : "font-medium tabular-nums text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  );
}

function differenceText(difference: number, money: (value: number) => string) {
  const label = differenceLabel(difference);
  return label === "Balanced" ? "Balanced" : `${label} ${money(Math.abs(difference))}`;
}

/**
 * Opening a shift with the cash in the drawer, and closing it by counting the drawer. It only collects the
 * amounts; the caller saves them.
 */
export function ShiftDialog({
  step,
  shift,
  currency,
  touchKeyboard,
  pending,
  error,
  blocked,
  refused = null,
  onOpen,
  onClose,
  onDismiss,
}: {
  /** Why this user may not open a shift at all, such as being a manager; shown in place of the opening form. */
  refused?: string | null;
  /** null keeps the dialog shut. "closed" shows the result of the shift just closed. */
  step: ShiftStep | null;
  /** The open shift for "close", the closed one for "closed". */
  shift: Shift | null;
  currency: CurrencyCode;
  touchKeyboard: boolean;
  pending: boolean;
  error: string | null;
  /** Why the shift can't be closed yet, such as sales still waiting on this device. */
  blocked: string | null;
  onOpen: (openingCash: number) => void;
  onClose: (input: { countedCash: number; note: string }) => void;
  onDismiss: () => void;
}) {
  const [cash, setCash] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const money = (value: number) => formatMoney(value, currency);
  const typed = cashAmountProblem(cash) === null ? Number(cash) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const bad = cashAmountProblem(cash);
    if (bad) return setProblem(bad);
    setProblem(null);
    if (step === "open") onOpen(Number(cash));
    else if (step === "close") onClose({ countedCash: Number(cash), note });
  }

  const cashField = (label: string) => (
    <>
      <TextField
        id="shift-cash"
        label={label}
        inputMode={touchKeyboard ? "none" : "decimal"}
        autoComplete="off"
        autoFocus
        value={cash}
        disabled={pending}
        onChange={(event) => {
          setCash(event.target.value);
          setProblem(null);
        }}
      />
      {touchKeyboard ? (
        <TouchKeyboard
          layout="numeric"
          decimal
          onKey={(c) => {
            setCash((value) => (c === "." && value.includes(".") ? value : value + c));
            setProblem(null);
          }}
          onBackspace={() => setCash((value) => value.slice(0, -1))}
        />
      ) : null}
    </>
  );

  return (
    <Dialog
      open={step !== null}
      onOpenChange={(next) => (next || pending ? undefined : onDismiss())}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        {step === "open" && refused ? (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>No shift for managers</DialogTitle>
              <DialogDescription>You can collect the cash when a cashier closes their shift.</DialogDescription>
            </DialogHeader>
            <p role="alert" className="rounded-lg bg-muted px-3.5 py-3 text-base font-medium text-foreground">
              {refused}
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" className="h-14 px-6 text-base" onClick={onDismiss}>
                Close
              </Button>
            </DialogFooter>
          </div>
        ) : null}

        {step === "open" && !refused ? (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <DialogHeader>
              <DialogTitle>Open shift</DialogTitle>
              <DialogDescription>
                Count the cash in the drawer before you start. Sales can be completed once your
                shift is open.
              </DialogDescription>
            </DialogHeader>
            {cashField("Opening cash")}
            {(problem ?? error) ? (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive"
              >
                {problem ?? error}
              </p>
            ) : null}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-14 px-6 text-base"
                disabled={pending}
                onClick={onDismiss}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-14 flex-1 px-6 text-base font-semibold"
                disabled={pending}
                aria-busy={pending}
              >
                {pending ? (
                  <>
                    <Spinner className="size-5" /> Opening…
                  </>
                ) : (
                  "Open shift"
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : null}

        {step === "close" && shift ? (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <DialogHeader>
              <DialogTitle>Close shift</DialogTitle>
              <DialogDescription>
                {shift.cashierName ? `${shift.cashierName} · ` : ""}Opened{" "}
                {format(parseISO(shift.openedAt), "dd MMM yyyy HH:mm")}
              </DialogDescription>
            </DialogHeader>
            <dl className="rounded-lg border border-border px-4 py-2 text-sm">
              <Row
                label="Sales"
                value={`${shift.salesCount} · ${money(shift.salesTotal)}`}
                testId="shift-sales"
              />
              {shift.payments.map((payment) => (
                <Row
                  key={payment.name}
                  label={paymentLabel(payment.name)}
                  value={money(payment.amount)}
                />
              ))}
              <div className="my-1 border-t border-border" />
              <Row label="Opening cash" value={money(shift.openingCash)} />
              <Row label="Cash sales" value={money(shift.cashSales)} />
              {shift.cashRefunds > 0 ? <Row label="Cash refunds (returns)" value={`− ${money(shift.cashRefunds)}`} /> : null}
              {shift.cashPurchases > 0 ? <Row label="Cash paid for purchases" value={`− ${money(shift.cashPurchases)}`} /> : null}
              <Row
                label="Expected cash"
                value={money(shift.expectedCash)}
                strong
                testId="shift-expected"
              />
            </dl>
            {cashField("Cash counted in the drawer")}
            <div className="flex items-baseline justify-between gap-3 rounded-lg border border-border px-4 py-3">
              <span className="text-sm font-semibold text-foreground">Difference</span>
              <span
                data-testid="shift-difference"
                className="text-2xl font-bold tabular-nums text-foreground"
              >
                {typed === null
                  ? "—"
                  : differenceText(cashDifference(typed, shift.expectedCash), money)}
              </span>
            </div>
            <TextField
              id="shift-note"
              label="Note"
              optional
              maxLength={SHIFT_NOTE_MAX}
              autoComplete="off"
              value={note}
              disabled={pending}
              onChange={(event) => setNote(event.target.value)}
            />
            {(problem ?? blocked ?? error) ? (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive"
              >
                {problem ?? blocked ?? error}
              </p>
            ) : null}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-14 px-6 text-base"
                disabled={pending}
                onClick={onDismiss}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-14 flex-1 px-6 text-base font-semibold"
                disabled={pending || blocked !== null}
                aria-busy={pending}
              >
                {pending ? (
                  <>
                    <Spinner className="size-5" /> Closing…
                  </>
                ) : (
                  "Close shift"
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : null}

        {step === "closed" && shift ? (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>Shift closed</DialogTitle>
              <DialogDescription>Open a new shift before the next sale.</DialogDescription>
            </DialogHeader>
            <dl className="rounded-lg border border-border px-4 py-2 text-sm">
              <Row label="Sales" value={`${shift.salesCount} · ${money(shift.salesTotal)}`} />
              <Row label="Expected cash" value={money(shift.expectedCash)} />
              <Row label="Cash counted" value={money(shift.countedCash ?? 0)} />
              <Row
                label="Difference"
                value={differenceText(shift.difference ?? 0, money)}
                strong
                testId="shift-result"
              />
            </dl>
            <DialogFooter>
              <Button
                type="button"
                className="h-14 px-6 text-base font-semibold"
                onClick={onDismiss}
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
