import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { SelectField, TextField } from "@/components/beanz/field";
import { LoadingState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, isApiError, posApi, type Company, type Session } from "@/integrations/beanz";
import {
  cashAmountProblem,
  cashDifference,
  codeProblem,
  differenceLabel,
  SHIFT_NOTE_MAX,
  type Shift,
} from "@/pos/shifts";
import { useExpireOnSessionError } from "@/session/session-provider";

/**
 * A cashier left with their shift open: an admin or manager closes it with the cash counted in the drawer, and
 * the cash goes to an authorized person (with their code) or to the next cashier.
 */
export function ForceCloseDialog({
  session,
  company,
  shift,
  onClose,
  onClosed,
}: {
  session: Session;
  company: Company;
  shift: Shift;
  onClose: () => void;
  onClosed: () => void;
}) {
  const [cash, setCash] = useState("");
  const [note, setNote] = useState("");
  const [goesTo, setGoesTo] = useState<"collected" | "transferred">("collected");
  const [personId, setPersonId] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const people = useQuery({
    queryKey: ["force-close-people", session.user.id, company.id, shift.id],
    queryFn: () => posApi.shiftPeople(session, company, shift),
    retry: false,
    staleTime: 0,
  });
  const close = useMutation({
    mutationFn: (input: Parameters<typeof posApi.forceCloseShift>[3]) => posApi.forceCloseShift(session, company, shift, input),
    onSuccess: () => {
      toast.success(`${shift.cashierName || "The cashier"}'s shift is closed.`);
      onClosed();
      onClose();
    },
  });
  useExpireOnSessionError(people.error);
  useExpireOnSessionError(close.error);

  // Only an authorized person whose code is set up can approve.
  const choices =
    goesTo === "collected" ? (people.data?.collectors.filter((item) => item.ready) ?? []) : (people.data?.cashiers ?? []);
  const typed = cashAmountProblem(cash) === null ? Number(cash) : null;
  const busy = close.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const bad = cashAmountProblem(cash);
    if (bad) return setProblem(bad);
    const person = choices.find((item) => item.id === personId);
    if (!person) {
      return setProblem(
        goesTo === "collected" ? "Choose the authorized person who collects the cash." : "Choose the cashier who takes the cash.",
      );
    }
    if (goesTo === "collected" && codeProblem(code)) return setProblem(codeProblem(code));
    setProblem(null);
    close.mutate({
      countedCash: Number(cash),
      note,
      handover:
        goesTo === "collected"
          ? { kind: "collected", userId: person.id, code: code.trim() }
          : { kind: "transferred", userId: person.id },
    });
  }

  const failed = close.isError && !isApiError(close.error, "session_expired") ? errorMessage(close.error) : null;

  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Force close shift</DialogTitle>
            <DialogDescription>
              {shift.cashierName || "The cashier"} left this shift open. Count the cash in their drawer and say who takes it.
            </DialogDescription>
          </DialogHeader>
          <dl className="rounded-lg border border-border px-4 py-2 text-sm">
            {[
              ["Sales", `${shift.salesCount} · ${shift.salesTotal.toFixed(2)}`],
              ["Opening cash", shift.openingCash.toFixed(2)],
              ["Cash sales", shift.cashSales.toFixed(2)],
              ["Expected cash", shift.expectedCash.toFixed(2)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 py-1.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          <TextField
            id="force-cash"
            label="Cash counted in the drawer"
            inputMode="decimal"
            autoComplete="off"
            value={cash}
            disabled={busy}
            hint={
              typed === null
                ? "Difference: —"
                : differenceLabel(cashDifference(typed, shift.expectedCash)) === "Balanced"
                  ? "Balanced"
                  : `${differenceLabel(cashDifference(typed, shift.expectedCash))} ${Math.abs(cashDifference(typed, shift.expectedCash)).toFixed(2)}`
            }
            onChange={(event) => {
              setCash(event.target.value);
              setProblem(null);
            }}
          />
          <SelectField
            id="force-goes-to"
            label="Cash goes to"
            value={goesTo}
            disabled={busy}
            onChange={(event) => {
              setGoesTo(event.target.value === "transferred" ? "transferred" : "collected");
              setPersonId("");
              setCode("");
              setProblem(null);
            }}
          >
            <option value="collected">Authorized person (collection)</option>
            <option value="transferred">Next cashier (transfer)</option>
          </SelectField>
          {people.isPending ? (
            <LoadingState label="Loading users…" />
          ) : people.isError ? (
            <p role="alert" className="text-sm text-destructive">
              The list of users couldn't be loaded. {errorMessage(people.error)}{" "}
              <Button type="button" variant="outline" onClick={() => void people.refetch()}>
                Try again
              </Button>
            </p>
          ) : choices.length === 0 ? (
            <p className="rounded-lg bg-muted px-3.5 py-3 text-sm text-muted-foreground">
              {goesTo === "collected"
                ? "No authorized person has a collection code yet. Set one up on Users, or as a manager under My collection code."
                : "No other cashier works in this branch."}
            </p>
          ) : (
            <SelectField
              id="force-person"
              label={goesTo === "collected" ? "Authorized person" : "Next cashier"}
              value={personId}
              disabled={busy}
              onChange={(event) => {
                setPersonId(event.target.value);
                setProblem(null);
              }}
            >
              <option value="">Choose…</option>
              {choices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.id === session.user.id ? " (you)" : ""}
                </option>
              ))}
            </SelectField>
          )}
          {goesTo === "collected" && choices.length > 0 ? (
            <TextField
              id="force-code"
              label="Their Google Authenticator code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              disabled={busy}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, ""));
                setProblem(null);
              }}
            />
          ) : null}
          <TextField
            id="force-note"
            label="Note (optional)"
            autoComplete="off"
            maxLength={SHIFT_NOTE_MAX}
            value={note}
            disabled={busy}
            onChange={(event) => setNote(event.target.value)}
          />
          {(problem ?? failed) ? (
            <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{problem ?? failed}</span>
            </div>
          ) : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-12 px-6" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="h-12 px-6" disabled={busy} aria-busy={busy}>
              {busy ? <><Spinner /> Closing…</> : "Force close shift"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
