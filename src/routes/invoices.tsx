import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { addDays } from "date-fns";
import { Eye, Plus, RefreshCw, Search } from "lucide-react";
import { useState } from "react";

import { TextField } from "@/components/beanz/field";
import { FlowShell } from "@/components/beanz/flow-shell";
import { InvoiceDetailsDialog, type InvoiceDetails } from "@/components/beanz/invoice-details-dialog";
import { FullScreenLoading, LoadingState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, posApi, type Branch, type Company, type Session } from "@/integrations/beanz";
import { INVOICE_LIST_LIMIT, matchesInvoice } from "@/pos/invoice-copy";
import { mayOpen } from "@/pos/permissions";
import { receiptDate } from "@/pos/receipt";
import { dateKey, reportRange } from "@/pos/reports";
import { formatMoney } from "@/pos/settings";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

type Kind = "sales" | "returns";

export const Route = createFileRoute("/invoices")({
  validateSearch: (search: Record<string, unknown>): { kind?: Kind; from?: string; to?: string; q?: string } => ({
    ...(search["kind"] === "returns" ? { kind: "returns" as const } : search["kind"] === "sales" ? { kind: "sales" as const } : {}),
    ...(typeof search["from"] === "string" ? { from: search["from"] } : {}),
    ...(typeof search["to"] === "string" ? { to: search["to"] } : {}),
    ...(typeof search["q"] === "string" && search["q"] !== "" ? { q: search["q"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Sales and returns · BeanzPOS" },
      { name: "description", content: "Saved invoices and sales returns, with full details and a printed copy." },
      { property: "og:title", content: "Sales and returns · BeanzPOS" },
      { property: "og:description", content: "Saved invoices and sales returns, with full details and a printed copy." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: InvoicesPage,
});

function InvoicesPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  if (!allowed || !session || !company || !branch) return <FullScreenLoading />;
  return <Invoices key={branch.id} session={session} company={company} branch={branch} />;
}

const CELL = "px-3 py-3";

function Invoices({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const kind: Kind = search.kind ?? "sales";
  const [details, setDetails] = useState<(InvoiceDetails & { branchName: string }) | null>(null);
  const today = dateKey(new Date());
  const from = search.from ?? dateKey(addDays(new Date(), -6));
  const to = search.to ?? today;
  const range = reportRange("custom", from, to);
  const typed = search.q ?? "";
  const may = mayOpen(kind === "sales" ? "reportSales" : "reportReturns", company);

  const sales = useQuery({
    queryKey: ["invoice-list", session.user.id, company.id, branch.id, range?.from, range?.to],
    queryFn: () => posApi.getSalesReport(session, company, branch, range!),
    enabled: may && kind === "sales" && !!range, retry: false, staleTime: 0,
  });
  useExpireOnSessionError(sales.error);
  const returns = useQuery({
    queryKey: ["return-list", session.user.id, company.id, branch.id, range?.from, range?.to],
    queryFn: () => posApi.listReturns(session, company, branch, range!),
    enabled: may && kind === "returns" && !!range, retry: false, staleTime: 0,
  });
  useExpireOnSessionError(returns.error);
  const branches = useQuery({
    queryKey: ["invoice-branches", session.user.id, company.id],
    queryFn: () => posApi.listBranches(session, company.id),
    enabled: may && kind === "returns", retry: false,
  });
  // The copy prints with this branch's POS template and printer.
  const settings = useQuery({
    queryKey: ["settings", session.user.id, company.id, branch.id],
    queryFn: () => posApi.getSettings(session, company, branch),
    enabled: may, retry: false,
  });

  const active = kind === "sales" ? sales : returns;
  const nameOf = (branchId: string) =>
    (sales.data?.branches ?? branches.data ?? []).find((item) => item.id === branchId)?.name ?? (branchId === branch.id ? branch.name : "");
  const saleRows = (sales.data?.sales ?? []).filter((sale) => matchesInvoice(sale, typed));
  const returnRows = (returns.data ?? []).filter((ret) => matchesInvoice(ret, typed));
  const count = kind === "sales" ? saleRows.length : returnRows.length;
  const set = (change: { from?: string; to?: string; q?: string }) =>
    void navigate({ to: ".", search: (prev) => { const next = { ...prev, ...change }; if (!next.q) delete next.q; return next; }, replace: true });
  const view = (
    <>
      <Eye /> View details
    </>
  );

  return (
    <FlowShell
      title={kind === "sales" ? "Sales" : "Sales Return"}
      description={<>{kind === "sales" ? "Saved invoices" : "Saved returns"} of {company.name} · {company.role === "admin" ? "all branches" : branch.name}</>}
      actions={
        <>
          {kind === "returns" && mayOpen("salesReturn", company) ? (
            <Button asChild className="h-12"><Link to="/returns"><Plus /> New return</Link></Button>
          ) : null}
          <Button variant="outline" className="h-12" disabled={!range || active.isFetching} onClick={() => void active.refetch()}><RefreshCw /> Refresh</Button>
        </>
      }
    >
      {!may ? (
        <p role="alert" className="text-muted-foreground" data-testid="invoices-not-allowed">This list is switched off for you. Ask your company's admin.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[12rem_12rem_minmax(0,1fr)]">
            <TextField id="invoices-from" label="From date" type="date" max={to} value={from} onChange={(event) => set({ from: event.target.value })} />
            <TextField id="invoices-to" label="To date" type="date" min={from} max={today} value={to} onChange={(event) => set({ to: event.target.value })} />
            <div className="relative">
              <TextField
                id="invoices-search"
                label="Search"
                type="search"
                placeholder={kind === "sales" ? "Invoice number, customer, mobile or cashier" : "Return number, invoice or cashier"}
                className="pl-10"
                value={typed}
                onChange={(event) => set({ q: event.target.value })}
              />
              <Search aria-hidden="true" className="pointer-events-none absolute bottom-3.5 left-3 size-5 text-muted-foreground" />
            </div>
          </div>
          {!range ? (
            <p role="alert" className="text-destructive">Choose both dates, with From date on or before To date.</p>
          ) : active.isError ? (
            <p role="alert" className="text-destructive">
              The list couldn't be loaded. {errorMessage(active.error)}{" "}
              <Button variant="outline" onClick={() => void active.refetch()}>Try again</Button>
            </p>
          ) : active.isPending ? (
            <LoadingState label="Loading…" />
          ) : count === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
              {typed ? "Nothing matches your search." : kind === "sales" ? "No invoices for these dates." : "No returns for these dates."}
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {count > INVOICE_LIST_LIMIT ? `Showing the newest ${INVOICE_LIST_LIMIT} of ${count}. Narrow the dates or search to see the rest.` : `${count} ${kind === "sales" ? "invoices" : "returns"}`}
              </p>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-sm" data-testid="invoices-table">
                  <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                    <tr>
                      {(kind === "sales" ? ["Invoice", "Date", "Branch", "Cashier", "Customer", "Net Total", "Returned", ""] : ["Return", "Date", "Invoice", "Branch", "Cashier", "Reason", "Money given back", ""]).map((head, index) => (
                        <th key={index} scope="col" className={`${CELL} font-medium whitespace-nowrap`}>{head}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {kind === "sales"
                      ? saleRows.slice(0, INVOICE_LIST_LIMIT).map((sale) => (
                          <tr key={sale.id} className="hover:bg-muted/40">
                            <th scope="row" className={`${CELL} font-semibold whitespace-nowrap`}>{sale.invoiceNumber}</th>
                            <td className={`${CELL} whitespace-nowrap`}>{receiptDate(sale.soldAt)}</td>
                            <td className={CELL}>{nameOf(sale.branchId)}</td>
                            <td className={CELL}>{sale.cashierName}</td>
                            <td className={CELL}>
                              {sale.customerName || "Walk-in Customer"}
                              {sale.customerMobile ? <span className="block text-xs text-muted-foreground">{sale.customerMobile}</span> : null}
                            </td>
                            <td className={`${CELL} font-semibold whitespace-nowrap tabular-nums`}>{formatMoney(sale.total, sale.currency)}</td>
                            <td className={`${CELL} whitespace-nowrap tabular-nums`}>{sale.returned > 0 ? formatMoney(sale.returned, sale.currency) : "—"}</td>
                            <td className={`${CELL} text-right`}>
                              <Button variant="outline" className="h-11" aria-label={`View details of ${sale.invoiceNumber}`} onClick={() => setDetails({ kind: "sale", sale, branchName: nameOf(sale.branchId) })}>{view}</Button>
                            </td>
                          </tr>
                        ))
                      : returnRows.slice(0, INVOICE_LIST_LIMIT).map((ret) => (
                          <tr key={ret.id} className="hover:bg-muted/40">
                            <th scope="row" className={`${CELL} font-semibold whitespace-nowrap`}>{ret.returnNumber}</th>
                            <td className={`${CELL} whitespace-nowrap`}>{receiptDate(ret.returnedAt)}</td>
                            <td className={`${CELL} whitespace-nowrap`}>{ret.invoiceNumber}</td>
                            <td className={CELL}>{nameOf(ret.branchId)}</td>
                            <td className={CELL}>{ret.cashierName}</td>
                            <td className={CELL}>{ret.reason}</td>
                            <td className={`${CELL} font-semibold whitespace-nowrap tabular-nums`}>{ret.currency} {ret.total.toFixed(2)}</td>
                            <td className={`${CELL} text-right`}>
                              <Button variant="outline" className="h-11" aria-label={`View details of ${ret.returnNumber}`} onClick={() => setDetails({ kind: "return", ret, branchName: nameOf(ret.branchId) })}>{view}</Button>
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
      {details ? (
        <InvoiceDetailsDialog details={details} company={company} branchName={details.branchName || branch.name} settings={settings.data} onClose={() => setDetails(null)} />
      ) : null}
    </FlowShell>
  );
}
