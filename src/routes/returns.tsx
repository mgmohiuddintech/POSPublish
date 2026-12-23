import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CircleCheck, Minus, Plus, Search, Undo2 } from "lucide-react";
import { format, parseISO } from "date-fns";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { SelectField, TextField } from "@/components/beanz/field";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError, posApi, type Branch, type Company, type CurrencyCode, type Session } from "@/integrations/beanz";
import { mayOpen } from "@/pos/permissions";
import { RETURN_NOTE_MAX, RETURN_REASONS, returnAmounts, returnProblem, returnable, type ReturnableSale, type SaleReturn } from "@/pos/returns";
import { formatMoney } from "@/pos/settings";
import { MANAGER_NO_SHIFT, maySell } from "@/pos/shifts";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/returns")({
  head: () => ({
    meta: [
      { title: "Sales Return · BeanzPOS" },
      { name: "description", content: "Return items of an invoice and give the money back the way it was paid." },
      { property: "og:title", content: "Sales Return · BeanzPOS" },
      { property: "og:description", content: "Return items of an invoice and give the money back the way it was paid." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ReturnsPage,
});

function ReturnsPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  const navigate = useNavigate();
  const permitted = mayOpen("salesReturn", company);

  useEffect(() => {
    if (allowed && !permitted) void navigate({ to: "/pos", replace: true });
  }, [allowed, permitted, navigate]);

  if (!allowed || !permitted || !session || !company || !branch) return <FullScreenLoading />;
  return <ReturnsScreen key={branch.id} session={session} company={company} branch={branch} />;
}

function ReturnsScreen({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState("");
  const [sale, setSale] = useState<ReturnableSale | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [done, setDone] = useState<SaleReturn | null>(null);
  /** One request id per attempt at the same return, so a retry after a lost reply saves it once. */
  const attempt = useRef<{ key: string; id: string } | null>(null);

  // A return gives cash back from the cashier's own cash box, so it needs their open shift.
  const seller = maySell(company.role ?? "");
  const shift = useQuery({
    queryKey: ["shift", session.user.id, company.id, branch.id],
    queryFn: () => posApi.getShift(session, company, branch),
    enabled: seller,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(shift.error);

  const find = useMutation({
    mutationFn: (invoiceNumber: string) => posApi.findSaleForReturn(session, company, branch, invoiceNumber),
    onSuccess: (found, invoiceNumber) => {
      setSale(found);
      setMissing(found ? null : invoiceNumber);
      setQuantities({});
      setReason("");
      setNote("");
      setDone(null);
    },
  });
  useExpireOnSessionError(find.error);

  const lines = sale ? sale.lines.flatMap((line) => ((quantities[line.id] ?? 0) > 0 ? [{ lineId: line.id, quantity: quantities[line.id] ?? 0 }] : [])) : [];
  const amounts = sale ? returnAmounts(sale, lines) : null;
  const problem = sale ? returnProblem(sale, lines, reason, note) : null;
  const money = (amount: number) => formatMoney(amount, (sale?.currency ?? done?.currency ?? "SAR") as CurrencyCode);

  const save = useMutation({
    mutationFn: () => {
      const key = JSON.stringify([sale!.id, lines, reason, note]);
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      return posApi.returnSale(session, company, branch, {
        saleId: sale!.id,
        lines,
        reason,
        note,
        expectedTotal: amounts!.total,
        requestId: attempt.current.id,
      });
    },
    onSuccess: async (saved) => {
      setDone(saved);
      setSale(null);
      setTyped("");
      attempt.current = null;
      await queryClient.invalidateQueries({ queryKey: ["shift", session.user.id, company.id, branch.id] });
    },
  });
  useExpireOnSessionError(save.error);

  const submitFind = (event: FormEvent) => {
    event.preventDefault();
    if (typed.trim()) find.mutate(typed.trim());
  };
  const setQuantity = (lineId: string, quantity: number, most: number) => {
    save.reset();
    setQuantities((now) => ({ ...now, [lineId]: Math.min(most, Math.max(0, quantity)) }));
  };

  const blocked = !seller ? `${MANAGER_NO_SHIFT} A return gives cash back from a cashier's shift.` : shift.isSuccess && !shift.data ? "Open your shift on the selling screen first. The cash you give back comes off your shift's cash." : null;

  return (
    <FlowShell
      wide
      title="Sales Return"
      description={<>Return items of an invoice of <strong className="font-semibold text-foreground">{branch.name}</strong>. The money goes back the same way it was paid.</>}
      actions={
        <Button asChild variant="outline" className="h-12">
          <Link to="/pos">
            <ArrowLeft />
            <BackHomeLabel />
          </Link>
        </Button>
      }
    >
      <div className="space-y-6">
        {blocked ? (
          <p role="alert" data-testid="return-blocked" className="rounded-lg bg-muted px-3.5 py-3 text-sm font-medium text-foreground">
            {blocked}
          </p>
        ) : null}

        <form onSubmit={submitFind} className="grid items-end justify-start gap-3 sm:grid-cols-[24rem_auto]">
          <TextField
            id="return-invoice"
            label="Invoice number"
            placeholder="INV-000012 or just 12"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
          />
          <Button type="submit" className="h-12 px-5" disabled={!typed.trim() || find.isPending}>
            {find.isPending ? <Spinner /> : <Search />} Find invoice
          </Button>
        </form>
        {find.isError && !isApiError(find.error, "session_expired") ? (
          <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(find.error)}</p>
        ) : null}
        {missing ? (
          <p role="alert" className="text-sm font-medium text-destructive">No invoice “{missing}” in this branch.</p>
        ) : null}

        {done ? (
          <section aria-label="Return saved" data-testid="return-saved" className="rounded-2xl border border-border p-4">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <CircleCheck aria-hidden="true" className="text-primary" /> Return {done.returnNumber} saved
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Invoice {done.invoiceNumber} · {done.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")}</p>
            <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
              {done.refunds.length === 0 ? <li className="p-3 text-sm text-muted-foreground">Nothing to give back.</li> : null}
              {done.refunds.map((refund) => (
                <li key={refund.name} className="flex justify-between gap-3 p-3">
                  <span>Give back by {refund.name}</span>
                  <strong className="tabular-nums">{money(refund.amount)}</strong>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {sale && amounts ? (
          <section aria-label={`Invoice ${sale.invoiceNumber}`} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Invoice", sale.invoiceNumber],
                ["Sold", `${format(parseISO(sale.soldAt), "dd MMM yyyy HH:mm")} · ${sale.cashierName}`],
                ["Net Total paid", money(sale.total)],
                ["Already returned", money(sale.returnedTotal)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-border bg-background p-3">
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="mt-0.5 font-bold">{value}</p>
                </div>
              ))}
            </div>
            {sale.customerName ? <p className="text-sm text-muted-foreground">Customer: {sale.customerName}</p> : null}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm" data-testid="return-lines">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>{["Item", "Sold", "Returned before", "Return now", "Refund"].map((head) => <th key={head} className="p-3 font-medium">{head}</th>)}</tr>
                </thead>
                <tbody>
                  {sale.lines.map((line) => {
                    const left = returnable(line);
                    const quantity = quantities[line.id] ?? 0;
                    const refund = amounts.lines.find((row) => row.lineId === line.id)?.total ?? 0;
                    return (
                      <tr key={line.id} className="border-b border-border">
                        <td className="p-3 font-medium">{line.name}</td>
                        <td className="p-3 tabular-nums">{line.quantity}</td>
                        <td className="p-3 tabular-nums">{line.returnedQuantity}</td>
                        <td className="p-3">
                          {left <= 0 ? (
                            <span className="text-muted-foreground">All returned</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <Button type="button" variant="outline" size="icon" className="size-11" aria-label={`Return one less ${line.name}`} disabled={quantity <= 0} onClick={() => setQuantity(line.id, quantity - 1, left)}>
                                <Minus />
                              </Button>
                              <span aria-label={`${line.name} to return`} className="w-10 text-center text-base font-bold tabular-nums">{quantity}</span>
                              <Button type="button" variant="outline" size="icon" className="size-11" aria-label={`Return one more ${line.name}`} disabled={quantity >= left} onClick={() => setQuantity(line.id, quantity + 1, left)}>
                                <Plus />
                              </Button>
                              <Button type="button" variant="ghost" className="h-11" disabled={quantity >= left} onClick={() => setQuantity(line.id, left, left)}>
                                All {left}
                              </Button>
                            </div>
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap tabular-nums">{quantity > 0 ? money(refund) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-4">
                <SelectField id="return-reason" label="Reason" value={reason} onChange={(event) => { save.reset(); setReason(event.target.value); }}>
                  <option value="">Choose a reason</option>
                  {RETURN_REASONS.map((item) => <option key={item} value={item}>{item}</option>)}
                </SelectField>
                <TextField id="return-note" label="Note" optional={reason !== "Other"} maxLength={RETURN_NOTE_MAX} value={note} onChange={(event) => { save.reset(); setNote(event.target.value); }} />
              </div>
              <div className="rounded-2xl border border-border p-4" data-testid="return-refund">
                <p className="text-sm text-muted-foreground">Money to give back</p>
                <p className="text-3xl font-bold tabular-nums" data-testid="return-total">{money(amounts.total)}</p>
                <ul className="mt-3 space-y-1 text-sm">
                  {amounts.refunds.map((refund) => (
                    <li key={refund.paymentId} className="flex justify-between gap-3">
                      <span>By {refund.name}</span>
                      <strong className="tabular-nums">{money(refund.amount)}</strong>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">Returned items go back into stock. Order discounts and tax are given back in proportion.</p>
              </div>
            </div>

            {lines.length > 0 && problem ? <p role="alert" className="text-sm font-medium text-destructive">{problem}</p> : null}
            {save.isError && !isApiError(save.error, "session_expired") ? (
              <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(save.error)}</p>
            ) : null}
            <Button className="h-12 px-5" disabled={Boolean(problem) || Boolean(blocked) || save.isPending || (seller && !shift.isSuccess)} onClick={() => save.mutate()}>
              {save.isPending ? <Spinner /> : <Undo2 />} Complete return
            </Button>
          </section>
        ) : null}
      </div>
    </FlowShell>
  );
}
