import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { addDays } from "date-fns";
import { ArrowLeft, Banknote, Eye, FileText, Image as ImageIcon, Paperclip, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { SelectField, TextField } from "@/components/beanz/field";
import { SearchSelect } from "@/components/beanz/search-select";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorMessage, isApiError, posApi, type Branch, type Company, type Session } from "@/integrations/beanz";
import { mayOpen } from "@/pos/permissions";
import { PURCHASE_ATTACHMENTS_MAX, PURCHASE_ATTACHMENT_TYPES, PURCHASE_METHODS, PURCHASE_UNITS, attachmentProblem, materialProblem, purchaseDue, purchasePaymentProblem, purchaseProblem, purchaseTotals, unitPrice, type Purchase, type PurchaseCashBox, type PurchaseInput, type PurchaseMethod, type RawMaterial } from "@/pos/purchases";
import { dateKey, paymentLabel } from "@/pos/reports";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/purchases")({
  validateSearch: (search: Record<string, unknown>): { from?: string; to?: string } => ({
    ...(typeof search["from"] === "string" ? { from: search["from"] } : {}),
    ...(typeof search["to"] === "string" ? { to: search["to"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Purchase · BeanzPOS" },
      { name: "description", content: "Purchases of raw materials from suppliers." },
      { property: "og:title", content: "Purchase · BeanzPOS" },
      { property: "og:description", content: "Purchases of raw materials from suppliers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PurchasesPage,
});

function PurchasesPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  if (!allowed || !session || !company || !branch) return <FullScreenLoading />;
  return <Purchases key={branch.id} session={session} company={company} branch={branch} />;
}

const CELL = "px-3 py-3";
const money = (amount: number, currency: string) => `${currency} ${amount.toFixed(2)}`;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function Purchases({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [adding, setAdding] = useState(false);
  const [details, setDetails] = useState<Purchase | null>(null);
  const [paying, setPaying] = useState<Purchase | null>(null);
  const today = dateKey(new Date());
  const from = search.from ?? dateKey(addDays(new Date(), -29));
  const to = search.to ?? today;
  const valid = DAY.test(from) && DAY.test(to) && from <= to;
  const may = mayOpen("purchases", company);
  const listKey = ["purchases", session.user.id, company.id, branch.id];

  const list = useQuery({
    queryKey: [...listKey, from, to],
    queryFn: () => posApi.listPurchases(session, company, branch, { from, to }),
    enabled: may && valid && !adding,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(list.error);
  const set = (change: { from?: string; to?: string }) => void navigate({ to: ".", search: (prev) => ({ ...prev, ...change }), replace: true });

  if (adding && may) {
    return (
      <FlowShell
        bare
        title="New purchase"
        description={<>Raw materials bought for {branch.name} of {company.name}, such as milk, beans or tissue.</>}
        actions={<Button variant="outline" className="h-12" onClick={() => setAdding(false)}><ArrowLeft /> Back to purchases</Button>}
      >
        <NewPurchase
          session={session}
          company={company}
          branch={branch}
          onSaved={(saved) => {
            setAdding(false);
            setDetails(saved);
          }}
        />
      </FlowShell>
    );
  }

  return (
    <FlowShell
      title="Purchase"
      description={<>Purchases of {company.name} · {company.role === "admin" ? "all branches" : branch.name}</>}
      actions={
        may ? (
          <>
            <Button className="h-12" onClick={() => setAdding(true)}><Plus /> New purchase</Button>
            <Button variant="outline" className="h-12" disabled={!valid || list.isFetching} onClick={() => void list.refetch()}><RefreshCw /> Refresh</Button>
          </>
        ) : null
      }
    >
      {!may ? (
        <p role="alert" className="text-muted-foreground">Purchase is switched off for you. Ask your company's admin.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[12rem_12rem]">
            <TextField id="purchases-from" label="From date" type="date" max={to} value={from} onChange={(event) => set({ from: event.target.value })} />
            <TextField id="purchases-to" label="To date" type="date" min={from} value={to} onChange={(event) => set({ to: event.target.value })} />
          </div>
          {!valid ? (
            <p role="alert" className="text-destructive">Choose both dates, with From date on or before To date.</p>
          ) : list.isError ? (
            <p role="alert" className="text-destructive">
              The purchases couldn't be loaded. {errorMessage(list.error)} <Button variant="outline" onClick={() => void list.refetch()}>Try again</Button>
            </p>
          ) : list.isPending ? (
            <LoadingState label="Loading…" />
          ) : list.data.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">No purchases for these dates.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm" data-testid="purchases-table">
                <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                  <tr>
                    {["Purchase", "Date", "Supplier", "Net Total", "Paid", "Due", ""].map((head, index) => (
                      <th key={index} scope="col" className={`${CELL} font-medium whitespace-nowrap`}>{head}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {list.data.map((purchase) => (
                    <tr key={purchase.id} className="hover:bg-muted/40">
                      <th scope="row" className={`${CELL} font-semibold whitespace-nowrap`}>{purchase.purchaseNumber}</th>
                      <td className={`${CELL} whitespace-nowrap`}>{purchase.purchaseDate}</td>
                      <td className={CELL}>{purchase.supplierName}</td>
                      <td className={`${CELL} font-semibold whitespace-nowrap tabular-nums`}>{money(purchase.total, purchase.currency)}</td>
                      <td className={`${CELL} whitespace-nowrap tabular-nums`}>{money(purchase.paid, purchase.currency)}</td>
                      <td className={`${CELL} whitespace-nowrap tabular-nums`}>{purchaseDue(purchase.total, [{ amount: purchase.paid }]) > 0 ? money(purchaseDue(purchase.total, [{ amount: purchase.paid }]), purchase.currency) : "—"}</td>
                      <td className={`${CELL} space-x-2 text-right whitespace-nowrap`}>
                        {purchaseDue(purchase.total, [{ amount: purchase.paid }]) > 0 ? (
                          <Button className="h-11" aria-label={`Pay ${purchase.purchaseNumber}`} onClick={() => setPaying(purchase)}><Banknote /> Pay</Button>
                        ) : null}
                        <Button variant="outline" className="h-11" aria-label={`View details of ${purchase.purchaseNumber}`} onClick={() => setDetails(purchase)}><Eye /> View details</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {details ? (
        <PurchaseDetails
          session={session}
          company={company}
          canChange={may}
          purchase={details}
          onChange={setDetails}
          onClose={() => setDetails(null)}
          onPay={may ? () => { setPaying(details); setDetails(null); } : undefined}
        />
      ) : null}
      {paying ? (
        <PayDialog
          session={session}
          company={company}
          branch={branch}
          purchase={paying}
          onClose={() => setPaying(null)}
          onPaid={(saved) => {
            setPaying(null);
            setDetails(saved);
          }}
        />
      ) : null}
    </FlowShell>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
    <dd className="font-semibold break-words text-foreground">{children}</dd>
  </div>
);

const ACCEPT = PURCHASE_ATTACHMENT_TYPES.join(",");
const FileIcon = ({ type }: { type: string }) => (type === "application/pdf" ? <FileText className="size-5 shrink-0 text-muted-foreground" /> : <ImageIcon className="size-5 shrink-0 text-muted-foreground" />);

/** The "Add attachment" button with its hidden file chooser. `onPick` gets each chosen file. */
function AttachButton({ id, disabled, busy, onPick }: { id: string; disabled: boolean; busy?: boolean; onPick: (files: File[]) => void }) {
  const chooser = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={chooser}
        id={id}
        type="file"
        multiple
        accept={ACCEPT}
        aria-label="Attachment file"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          // Emptied so the same file can be chosen again after it was removed.
          event.target.value = "";
          if (chosen.length > 0) onPick(chosen);
        }}
      />
      <Button variant="outline" className="h-12" disabled={disabled || busy} onClick={() => chooser.current?.click()}><Paperclip /> {busy ? "Adding…" : "Add attachment"}</Button>
    </>
  );
}

function PurchaseDetails({ session, company, canChange, purchase, onChange, onClose, onPay }: {
  session: Session; company: Company; canChange: boolean; purchase: Purchase; onChange: (saved: Purchase) => void; onClose: () => void; onPay?: (() => void) | undefined;
}) {
  const queryClient = useQueryClient();
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const show = (amount: number) => money(amount, purchase.currency);
  const due = purchaseDue(purchase.total, [{ amount: purchase.paid }]);
  const changed = async (saved: Purchase) => {
    onChange(saved);
    await queryClient.invalidateQueries({ queryKey: ["purchases"] });
  };
  const failed = (error: unknown) => {
    if (!isApiError(error, "session_expired")) setFileProblem(errorMessage(error));
  };
  const attach = useMutation({
    // One after the other, so each is counted against the purchase's limit.
    mutationFn: async (files: File[]) => {
      let latest = purchase;
      for (const file of files) {
        latest = await posApi.attachPurchaseFile(session, company, purchase.id, file);
        onChange(latest);
      }
      return latest;
    },
    onSuccess: async (saved, files) => {
      await changed(saved);
      toast.success(files.length === 1 ? "The attachment is added." : `${files.length} attachments are added.`);
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (attachmentId: string) => posApi.removePurchaseAttachment(session, company, purchase.id, attachmentId),
    onSuccess: async (saved) => {
      await changed(saved);
      toast.success("The attachment is removed.");
    },
    onError: failed,
  });
  useExpireOnSessionError(attach.error ?? remove.error);
  function pick(files: File[]) {
    const found = files.map((file, index) => attachmentProblem(file, purchase.attachments.length + index)).find((item) => item !== null) ?? null;
    setFileProblem(found);
    if (!found) attach.mutate(files);
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Purchase {purchase.purchaseNumber}</DialogTitle>
          <DialogDescription>Entered by {purchase.createdByName}</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact label="Supplier">{purchase.supplierName}</Fact>
          <Fact label="Purchase date">{purchase.purchaseDate}</Fact>
          <Fact label="Tax">{purchase.taxPercent}%</Fact>
        </dl>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-muted-foreground">
              <tr>{["Raw material", "UOM", "Qty", "Unit price", "Total amount", "Tax"].map((head) => <th key={head} scope="col" className={`${CELL} font-medium`}>{head}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {purchase.lines.map((line, index) => (
                <tr key={index}>
                  <th scope="row" className={`${CELL} font-semibold`}>{line.name}</th>
                  <td className={CELL}>{line.unit}</td>
                  <td className={`${CELL} tabular-nums`}>{line.quantity}</td>
                  <td className={`${CELL} tabular-nums`}>{line.unitPrice.toFixed(2)}</td>
                  <td className={`${CELL} tabular-nums`}>{line.total.toFixed(2)}</td>
                  <td className={`${CELL} whitespace-nowrap`}>{line.taxIncluded ? "Included" : "Added on top"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Total</dt><dd className="text-right tabular-nums">{show(purchase.subtotal)}</dd>
          <dt className="text-muted-foreground">Discount</dt><dd className="text-right tabular-nums">{show(purchase.discount)}</dd>
          <dt className="text-muted-foreground">Tax</dt><dd className="text-right tabular-nums">{show(purchase.tax)}</dd>
          <dt className="font-bold">Net Total</dt><dd className="text-right font-bold tabular-nums">{show(purchase.total)}</dd>
          <dt className="text-muted-foreground">Paid</dt><dd className="text-right tabular-nums">{show(purchase.paid)}</dd>
          <dt className="text-muted-foreground">Due to supplier</dt><dd className="text-right tabular-nums">{show(Math.max(0, due))}</dd>
        </dl>
        {purchase.payments.length > 0 ? (
          <ul aria-label="Payments" className="divide-y divide-border rounded-xl border border-border text-sm">
            {purchase.payments.map((payment, index) => (
              <li key={index} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <span>
                  <strong className="font-semibold">{paymentLabel(payment.method)}</strong>
                  {payment.cashBox ? ` · from ${payment.cashBox}'s cash box` : ""}
                  {payment.reference ? ` · ${payment.reference}` : ""}
                </span>
                <span className="tabular-nums">{show(payment.amount)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing was paid when this purchase was entered.</p>
        )}
        <section aria-label="Attachments" className="space-y-3">
          <h3 className="text-sm font-bold text-foreground">Attachments</h3>
          {purchase.attachments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attachment yet.{canChange ? " Add a picture or PDF of the supplier's bill." : ""}</p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border text-sm">
              {purchase.attachments.map((file) => (
                <li key={file.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
                  <a href={file.url} target="_blank" rel="noreferrer" className="flex min-h-11 min-w-0 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline">
                    <FileIcon type={file.type} />
                    <span className="truncate">{file.name}</span>
                  </a>
                  {canChange ? (
                    <Button variant="outline" size="icon" className="size-11" aria-label={`Remove ${file.name}`} disabled={remove.isPending || attach.isPending} onClick={() => { setFileProblem(null); remove.mutate(file.id); }}><Trash2 /></Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canChange ? <AttachButton id="details-attachment" disabled={purchase.attachments.length >= PURCHASE_ATTACHMENTS_MAX || remove.isPending} busy={attach.isPending} onPick={pick} /> : null}
          {fileProblem ? <p role="alert" className="text-sm font-medium text-destructive">{fileProblem}</p> : null}
        </section>
        <DialogFooter>
          {due > 0 && onPay ? <Button className="h-12 px-6" onClick={onPay}><Banknote /> Pay</Button> : null}
          <Button variant={due > 0 && onPay ? "outline" : "default"} className="h-12 px-6" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pays some or all of what a saved purchase still owes. Cash comes out of an open shift of the purchase's own branch. */
function PayDialog({ session, company, branch, purchase, onClose, onPaid }: {
  session: Session; company: Company; branch: Branch; purchase: Purchase; onClose: () => void; onPaid: (saved: Purchase) => void;
}) {
  const queryClient = useQueryClient();
  const due = purchaseDue(purchase.total, [{ amount: purchase.paid }]);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const [method, setMethod] = useState<PurchaseMethod>("cash");
  const [amount, setAmount] = useState(due.toFixed(2));
  const [shiftId, setShiftId] = useState("");
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // An admin sees every branch's purchases: the cash boxes are those of the purchase's own branch.
  const boxes = useQuery({
    queryKey: ["purchase-cash-boxes", session.user.id, company.id, purchase.branchId],
    queryFn: () => posApi.purchaseCashBoxes(session, company, { ...branch, id: purchase.branchId }),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(boxes.error);
  const cashBoxes: PurchaseCashBox[] = boxes.data ?? [];
  const only = cashBoxes.length === 1 ? (cashBoxes[0]?.shiftId ?? "") : "";
  const box = shiftId || only;
  const show = (value: number) => money(value, purchase.currency);
  const payment = { method, amount: amount.trim() === "" ? 0 : Number(amount), reference, ...(method === "cash" && box ? { shiftId: box } : {}) };

  const pay = useMutation({
    mutationFn: (requestId: string) => posApi.payPurchase(session, company, purchase.id, { ...payment, requestId }),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries();
      toast.success(`${show(payment.amount)} is paid on ${saved.purchaseNumber}.`);
      onPaid(saved);
    },
    onError: (error) => {
      if (isApiError(error, "session_expired")) return;
      setProblem(isApiError(error, "purchase_changed") ? "What is due changed since you looked. Close and open the purchase again." : errorMessage(error));
      if (isApiError(error, "cash_box")) void boxes.refetch();
    },
  });
  useExpireOnSessionError(pay.error);
  function submit() {
    const found = purchasePaymentProblem(due, payment, cashBoxes);
    setProblem(found);
    if (found) return;
    const key = JSON.stringify(payment);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    pay.mutate(attempt.current.id);
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !pay.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pay {purchase.purchaseNumber}</DialogTitle>
          <DialogDescription>{purchase.supplierName} · Net Total {show(purchase.total)} · paid {show(purchase.paid)} · due {show(due)}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField id="pay-method" label="Paid by" value={method} onChange={(event) => setMethod(event.target.value as PurchaseMethod)}>
            {PURCHASE_METHODS.map((item) => <option key={item} value={item}>{paymentLabel(item)}</option>)}
          </SelectField>
          <TextField id="pay-amount" label="Amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => { setAmount(event.target.value); setProblem(null); }} hint={`Up to ${show(due)}.`} />
          <div className="sm:col-span-2">
            {method === "cash" ? (
              <SelectField id="pay-box" label="Cash box" value={box} onChange={(event) => setShiftId(event.target.value)} hint="The cash is taken out of this cash box and shows on that cashier's shift.">
                <option value="">{boxes.isPending ? "Loading…" : cashBoxes.length === 0 ? "No shift is open in this purchase's branch" : "Choose the cash box…"}</option>
                {cashBoxes.map((item) => <option key={item.shiftId} value={item.shiftId}>{item.cashierName} · holds {show(item.cash)}</option>)}
              </SelectField>
            ) : (
              <TextField id="pay-reference" label="Reference" optional maxLength={60} value={reference} onChange={(event) => setReference(event.target.value)} />
            )}
          </div>
        </div>
        {problem ? <p role="alert" className="text-sm font-medium text-destructive">{problem}</p> : null}
        <DialogFooter>
          <Button variant="outline" className="h-12" disabled={pay.isPending} onClick={onClose}>Cancel</Button>
          <Button className="h-12 px-6" disabled={pay.isPending} onClick={submit}>{pay.isPending ? "Paying…" : "Pay"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type LineRow = { key: number; materialId: string; unit: string; quantity: string; amount: string; taxIncluded: boolean };
type PaymentRow = { key: number; method: PurchaseMethod; amount: string; reference: string; shiftId: string };
const number = (typed: string) => (typed.trim() === "" ? 0 : Number(typed));
const INPUT = "h-11 w-full rounded-lg border border-input bg-background px-3 text-base tabular-nums outline-hidden focus-visible:ring-3 focus-visible:ring-ring";

function NewPurchase({ session, company, branch, onSaved }: { session: Session; company: Company; branch: Branch; onSaved: (saved: Purchase) => void }) {
  const queryClient = useQueryClient();
  const nextKey = useRef(1);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(dateKey(new Date()));
  const [lines, setLines] = useState<LineRow[]>([]);
  const [discount, setDiscount] = useState("");
  const [taxPercent, setTaxPercent] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [newMaterial, setNewMaterial] = useState(false);
  const [files, setFiles] = useState<{ key: number; file: File }[]>([]);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const materialsKey = ["raw-materials", session.user.id, company.id];
  const materials = useQuery({ queryKey: materialsKey, queryFn: () => posApi.listRawMaterials(session, company, branch), retry: false, staleTime: 0 });
  useExpireOnSessionError(materials.error);
  const settings = useQuery({ queryKey: ["settings", session.user.id, company.id, branch.id], queryFn: () => posApi.getSettings(session, company, branch), retry: false });
  const boxesKey = ["purchase-cash-boxes", session.user.id, company.id, branch.id];
  const boxes = useQuery({ queryKey: boxesKey, queryFn: () => posApi.purchaseCashBoxes(session, company, branch), retry: false, staleTime: 0 });
  useExpireOnSessionError(boxes.error);

  const currency = settings.data?.currency ?? "SAR";
  const tax = taxPercent ?? String(settings.data?.taxPercent ?? 15);
  const nameOf = (id: string) => materials.data?.find((item) => item.id === id)?.name ?? "Raw material";
  const cashBoxes: PurchaseCashBox[] = boxes.data ?? [];

  const input: Omit<PurchaseInput, "expectedTotal" | "requestId"> = {
    supplierName,
    purchaseDate,
    discount: number(discount),
    taxPercent: number(tax),
    lines: lines.map((line) => ({ materialId: line.materialId, unit: line.unit, quantity: number(line.quantity), amount: number(line.amount), taxIncluded: line.taxIncluded })),
    payments: payments.map((payment) => ({
      method: payment.method,
      amount: number(payment.amount),
      reference: payment.reference,
      ...(payment.method === "cash" && payment.shiftId ? { shiftId: payment.shiftId } : {}),
    })),
  };
  const totals = purchaseTotals(input.lines.map((line) => ({ amount: line.amount || 0, taxIncluded: line.taxIncluded })), { discount: input.discount || 0, taxPercent: input.taxPercent || 0 });
  const due = purchaseDue(totals.total, input.payments.map((payment) => ({ amount: payment.amount || 0 })));
  const show = (amount: number) => money(amount, currency);

  const save = useMutation({
    mutationFn: async (data: PurchaseInput) => {
      let saved = await posApi.recordPurchase(session, company, branch, data);
      // The purchase is saved from here on: a file that fails is reported, never a reason to save it again.
      let missed = 0;
      for (const { file } of files) {
        try {
          saved = await posApi.attachPurchaseFile(session, company, saved.id, file);
        } catch {
          missed += 1;
        }
      }
      return { saved, missed };
    },
    onSuccess: async ({ saved, missed }) => {
      // The cash boxes and the shifts that paid changed with it.
      await queryClient.invalidateQueries();
      toast.success(`Purchase ${saved.purchaseNumber} is saved.`);
      if (missed > 0) toast.error(`${missed === 1 ? "One attachment" : `${missed} attachments`} could not be added. Add ${missed === 1 ? "it" : "them"} here with Add attachment.`);
      onSaved(saved);
    },
    onError: (error) => {
      if (isApiError(error, "session_expired")) return;
      setProblem(errorMessage(error));
      if (isApiError(error, "cash_box")) void boxes.refetch();
    },
  });
  useExpireOnSessionError(save.error);

  function submit() {
    const found = purchaseProblem(input, cashBoxes);
    setProblem(found);
    if (found) return;
    // The same purchase sent twice (a retry after a lost reply) is saved once.
    const key = JSON.stringify(input);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    save.mutate({ ...input, expectedTotal: totals.total, requestId: attempt.current.id });
  }

  const addLine = (material: RawMaterial | undefined) => {
    if (!material) return;
    setLines((rows) => [...rows, { key: nextKey.current++, materialId: material.id, unit: material.unit, quantity: "", amount: "", taxIncluded: false }]);
  };
  const changeLine = (key: number, change: Partial<LineRow>) => setLines((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const changePayment = (key: number, change: Partial<PaymentRow>) => setPayments((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const addPayment = () =>
    setPayments((rows) => [...rows, { key: nextKey.current++, method: "cash", amount: due > 0 ? due.toFixed(2) : "", reference: "", shiftId: cashBoxes.length === 1 ? (cashBoxes[0]?.shiftId ?? "") : "" }]);

  if (materials.isPending) return <LoadingState label="Loading raw materials…" />;
  if (materials.isError) {
    return (
      <p role="alert" className="text-destructive">
        The raw materials couldn't be loaded. {errorMessage(materials.error)} <Button variant="outline" onClick={() => void materials.refetch()}>Try again</Button>
      </p>
    );
  }
  const CARD = "rounded-xl border border-border bg-card p-4 shadow-card sm:p-5";
  const TITLE = "mb-4 flex items-center gap-2 text-base font-bold text-foreground before:h-5 before:w-1 before:rounded-full before:bg-primary";

  return (
    <div className="space-y-5">
      <section aria-label="Purchase header" className={CARD}>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <TextField id="purchase-supplier" label="Supplier name" maxLength={120} value={supplierName} onChange={(event) => setSupplierName(event.target.value)} />
          <TextField id="purchase-date" label="Date" type="date" value={purchaseDate} onChange={(event) => setPurchaseDate(event.target.value)} />
        </div>
      </section>

      <section aria-label="Purchase lines" className={CARD}>
        <h2 className={TITLE}>Raw materials</h2>
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <SelectField id="purchase-add-material" label="Add raw material" value="" onChange={(event) => addLine(materials.data.find((item) => item.id === event.target.value))}>
            <option value="">Choose milk, beans, tissue…</option>
            {materials.data.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </SelectField>
          <Button variant="outline" className="h-12" onClick={() => setNewMaterial(true)}><Plus /> New raw material</Button>
        </div>
        {lines.length === 0 ? (
          <p className="mt-4 rounded-lg bg-muted px-3.5 py-6 text-center text-sm text-muted-foreground">No lines yet. Choose a raw material above, or add one that is not in the list with New raw material.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[50rem] text-left text-sm" data-testid="purchase-lines">
              <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                <tr>{["Raw material", "UOM", "Qty", "Total amount", "Tax included", "Unit price", ""].map((head, index) => <th key={index} scope="col" className={`${CELL} font-medium`}>{head}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((line) => {
                  const name = nameOf(line.materialId);
                  const price = unitPrice(number(line.quantity), number(line.amount));
                  return (
                    <tr key={line.key}>
                      <th scope="row" className={`${CELL} font-semibold`}>{name}</th>
                      <td className={`${CELL} w-40`}>
                        <SearchSelect id={`purchase-unit-${line.key}`} aria-label={`UOM of ${name}`} className="h-11 bg-background text-base" value={line.unit} onChange={(event) => changeLine(line.key, { unit: event.target.value })}>
                          {PURCHASE_UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                        </SearchSelect>
                      </td>
                      <td className={`${CELL} w-32`}>
                        <input type="text" inputMode="decimal" aria-label={`Qty of ${name}`} placeholder="0" value={line.quantity} onChange={(event) => changeLine(line.key, { quantity: event.target.value })} className={INPUT} />
                      </td>
                      <td className={`${CELL} w-36`}>
                        <input type="text" inputMode="decimal" aria-label={`Total amount of ${name}`} placeholder="0.00" value={line.amount} onChange={(event) => changeLine(line.key, { amount: event.target.value })} className={INPUT} />
                      </td>
                      <td className={`${CELL} w-28`}>
                        <label className="flex size-11 cursor-pointer items-center justify-center">
                          <input type="checkbox" className="size-5 accent-primary" aria-label={`Tax included in ${name}`} checked={line.taxIncluded} onChange={(event) => changeLine(line.key, { taxIncluded: event.target.checked })} />
                        </label>
                      </td>
                      <td className={`${CELL} whitespace-nowrap tabular-nums`} data-testid={`unit-price-${line.key}`}>{price > 0 ? price.toFixed(2) : "—"}</td>
                      <td className={`${CELL} text-right`}>
                        <Button variant="outline" size="icon" className="size-11" aria-label={`Remove ${name}`} onClick={() => setLines((rows) => rows.filter((row) => row.key !== line.key))}><Trash2 /></Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-label="Tax and discount" className={CARD}>
          <h2 className={TITLE}>Tax and discount</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="purchase-discount" label="Discount" optional inputMode="decimal" placeholder="0.00" value={discount} onChange={(event) => setDiscount(event.target.value)} hint="An amount off the whole invoice." />
            <TextField id="purchase-tax" label="Tax %" inputMode="decimal" value={tax} onChange={(event) => setTaxPercent(event.target.value)} hint="0 means no tax." />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">Tick Tax included on a line when its amount already contains the tax; on the other lines the tax is added on top.</p>
          <dl className="mt-4 grid grid-cols-2 gap-y-1.5 border-t border-border pt-4 text-sm" data-testid="purchase-totals">
            <dt className="text-muted-foreground">Total</dt><dd className="text-right tabular-nums">{show(totals.subtotal)}</dd>
            <dt className="text-muted-foreground">Discount</dt><dd className="text-right tabular-nums">{show(totals.discount)}</dd>
            <dt className="text-muted-foreground">Tax</dt><dd className="text-right tabular-nums">{show(totals.tax)}</dd>
            <dt className="text-base font-bold">Net Total</dt><dd className="text-right text-base font-bold tabular-nums">{show(totals.total)}</dd>
          </dl>
        </section>

        <section aria-label="Payments" className={CARD}>
          <h2 className={TITLE}>Payments</h2>
          {payments.length === 0 ? (
            <p className="rounded-lg bg-muted px-3.5 py-4 text-sm text-muted-foreground">No payment entered: the whole Net Total stays due to the supplier.</p>
          ) : (
            <ul className="space-y-4">
              {payments.map((payment, index) => (
                <li key={payment.key} className="grid items-end gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
                  <SelectField id={`purchase-pay-method-${payment.key}`} label={`Payment ${index + 1}`} value={payment.method} onChange={(event) => changePayment(payment.key, { method: event.target.value as PurchaseMethod })}>
                    {PURCHASE_METHODS.map((method) => <option key={method} value={method}>{paymentLabel(method)}</option>)}
                  </SelectField>
                  <TextField id={`purchase-pay-amount-${payment.key}`} label="Amount" inputMode="decimal" placeholder="0.00" value={payment.amount} onChange={(event) => changePayment(payment.key, { amount: event.target.value })} />
                  {payment.method === "cash" ? (
                    <SelectField id={`purchase-pay-box-${payment.key}`} label="Cash box" value={payment.shiftId} onChange={(event) => changePayment(payment.key, { shiftId: event.target.value })}>
                      <option value="">{cashBoxes.length === 0 ? "No shift is open in this branch" : "Choose the cash box…"}</option>
                      {cashBoxes.map((box) => <option key={box.shiftId} value={box.shiftId}>{box.cashierName} · holds {show(box.cash)}</option>)}
                    </SelectField>
                  ) : (
                    <TextField id={`purchase-pay-ref-${payment.key}`} label="Reference" optional maxLength={60} value={payment.reference} onChange={(event) => changePayment(payment.key, { reference: event.target.value })} />
                  )}
                  <Button variant="outline" className="h-12" onClick={() => setPayments((rows) => rows.filter((row) => row.key !== payment.key))}><Trash2 /> Remove payment</Button>
                </li>
              ))}
            </ul>
          )}
          <Button variant="outline" className="mt-4 h-12" disabled={payments.length >= 20} onClick={addPayment}><Plus /> Add payment</Button>
          <p className="mt-2 text-sm text-muted-foreground">Cash is taken out of the cash box you choose and shows on that cashier's shift.</p>
          <dl className="mt-4 grid grid-cols-2 gap-y-1.5 border-t border-border pt-4 text-sm">
            <dt className="text-muted-foreground">Paid</dt><dd className="text-right tabular-nums">{show(totals.total - due)}</dd>
            <dt className="font-bold">Due to supplier</dt><dd className={`text-right font-bold tabular-nums ${due < 0 ? "text-destructive" : ""}`}>{show(due)}</dd>
          </dl>
        </section>
      </div>

      <section aria-label="Attachments" className={CARD}>
        <h2 className={TITLE}>Attachments</h2>
        <p className="mb-3 text-sm text-muted-foreground">A picture or PDF of the supplier's bill, up to {PURCHASE_ATTACHMENTS_MAX} files of 5 MB each. Optional.</p>
        {files.length > 0 ? (
          <ul className="mb-3 divide-y divide-border rounded-xl border border-border text-sm" data-testid="purchase-files">
            {files.map(({ key, file }) => (
              <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
                <span className="flex min-w-0 items-center gap-2 font-semibold"><FileIcon type={file.type} /><span className="truncate">{file.name}</span></span>
                <Button variant="outline" size="icon" className="size-11" aria-label={`Remove ${file.name}`} disabled={save.isPending} onClick={() => setFiles((rows) => rows.filter((row) => row.key !== key))}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        ) : null}
        <AttachButton
          id="purchase-attachment"
          disabled={files.length >= PURCHASE_ATTACHMENTS_MAX || save.isPending}
          onPick={(chosen) => {
            const found = chosen.map((file, index) => attachmentProblem(file, files.length + index)).find((item) => item !== null) ?? null;
            setFileProblem(found);
            if (!found) setFiles((rows) => [...rows, ...chosen.map((file) => ({ key: nextKey.current++, file }))]);
          }}
        />
        {fileProblem ? <p role="alert" className="mt-3 text-sm font-medium text-destructive">{fileProblem}</p> : null}
      </section>

      {problem ? <p role="alert" className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">{problem}</p> : null}
      <div className="flex justify-end">
        <Button className="h-12 px-8" disabled={save.isPending} onClick={submit}>{save.isPending ? "Saving…" : "Save purchase"}</Button>
      </div>

      {newMaterial ? (
        <NewMaterialDialog
          session={session}
          company={company}
          branch={branch}
          onClose={() => setNewMaterial(false)}
          onSaved={(made) => {
            setNewMaterial(false);
            queryClient.setQueryData<RawMaterial[]>(materialsKey, (list) => [...(list ?? []).filter((item) => item.id !== made.id), made].sort((a, b) => a.name.localeCompare(b.name)));
            addLine(made);
          }}
        />
      ) : null}
    </div>
  );
}

/** A raw material that is not in the list yet: its name and the unit it is bought in. */
function NewMaterialDialog({ session, company, branch, onClose, onSaved }: {
  session: Session; company: Company; branch: Branch; onClose: () => void; onSaved: (made: RawMaterial) => void;
}) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState<string>(PURCHASE_UNITS[0]);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => posApi.addRawMaterial(session, company, branch, { name: name.trim(), unit }),
    onSuccess: (made) => {
      toast.success(`${made.name} is added to the raw materials.`);
      onSaved(made);
    },
    onError: (error) => {
      if (!isApiError(error, "session_expired")) setProblem(errorMessage(error));
    },
  });
  useExpireOnSessionError(save.error);
  function submit() {
    const found = materialProblem(name, unit);
    setProblem(found);
    if (!found) save.mutate();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New raw material</DialogTitle>
          <DialogDescription>Something you buy to work with, such as milk, beans or tissue. It is not sold at the till.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
          <TextField id="new-material-name" label="Name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
          <SelectField id="new-material-unit" label="UOM" value={unit} onChange={(event) => setUnit(event.target.value)}>
            {PURCHASE_UNITS.map((item) => <option key={item} value={item}>{item}</option>)}
          </SelectField>
        </div>
        {problem ? <p role="alert" className="text-sm font-medium text-destructive">{problem}</p> : null}
        <DialogFooter>
          <Button variant="outline" className="h-12" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button className="h-12 px-6" disabled={save.isPending} onClick={submit}>{save.isPending ? "Adding…" : "Add raw material"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
