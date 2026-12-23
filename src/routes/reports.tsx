import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CalendarIcon, ChartNoAxesCombined, Download, RefreshCw } from "lucide-react";
import { format, parseISO, isValid } from "date-fns";
import { SelectField } from "@/components/beanz/field";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { errorMessage, posApi } from "@/integrations/beanz";
import type { Branch, Company, Session, ReportSale } from "@/integrations/beanz/types";
import { deliverInvoiceFile, invoiceExportWorkbook } from "@/pos/invoice-export";
import { formatMoney } from "@/pos/settings";
import { isReportView, REPORT_SCREENS, REPORT_TITLES, REPORT_VIEWS, type ReportView } from "@/pos/dashboard";
import { mayOpen } from "@/pos/permissions";
import { dateKey, paymentLabel, reportItems, reportPayments, reportRange, reportSummary, topSellingItems, customerSales } from "@/pos/reports";
import { differenceLabel, mayCollect } from "@/pos/shifts";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/reports")({
  validateSearch: (s: Record<string, unknown>): { period?: string; from?: string; to?: string; branchId?: string; page?: number; stockPage?: number; view?: ReportView } => ({
    ...(isReportView(s["view"]) ? { view: s["view"] } : {}),
    ...(typeof s["period"] === "string" ? { period: s["period"] } : {}),
    ...(typeof s["from"] === "string" ? { from: s["from"] } : {}),
    ...(typeof s["to"] === "string" ? { to: s["to"] } : {}),
    ...(typeof s["branchId"] === "string" ? { branchId: s["branchId"] } : {}),
    ...(typeof s["stockPage"] === "number" ? { stockPage: s["stockPage"] } : {}),
    ...(typeof s["page"] === "number" ? { page: s["page"] } : {}),
  }),
  head: () => ({ meta: [
    { title: "Reports · BeanzPOS" }, { name: "description", content: "Branch sales dashboard, payments and invoices by date." },
    { property: "og:title", content: "Reports · BeanzPOS" }, { property: "og:description", content: "Branch sales dashboard, payments and invoices by date." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
  component: ReportsPage,
});
function ReportsPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  if (!allowed || !session || !company || !branch) return <FullScreenLoading />;
  return <ReportsScreen session={session} company={company} branch={branch} />;
}
function DatePicker({ label, value, onChange }: { label: string; value?: string | undefined; onChange: (value: string) => void }) {
  const parsed = parseISO(value ?? "");
  const selected = isValid(parsed) ? parsed : undefined;
  return <div className="space-y-1.5"><p className="text-sm font-medium">{label}</p><Popover>
    <PopoverTrigger asChild><Button variant="outline" aria-label={label} className="h-12 w-full justify-start"><CalendarIcon />{selected ? format(selected, "dd MMM yyyy") : "Pick a date"}</Button></PopoverTrigger>
    <PopoverContent className="w-auto p-0" align="start"><Calendar mode="single" selected={selected} onSelect={(date) => date && onChange(dateKey(date))} className="p-3 pointer-events-auto" /></PopoverContent>
  </Popover></div>;
}
function ReportsScreen({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const admin = company.role === "admin";
  const [exportError, setExportError] = useState<string | null>(null);
  const mayForce = mayCollect(company.role ?? "");
  const period = search.period === "yesterday" || search.period === "custom" ? search.period : "today";
  const range = reportRange(period, search.from, search.to);
  const branchId = admin ? search.branchId : branch.id;
  const report = useQuery({
    queryKey: ["sales-report", session.user.id, company.id, branch.id, range?.from, range?.to, branchId],
    queryFn: () => posApi.getSalesReport(session, company, branch, { ...range!, ...(branchId ? { branchId } : {}) }),
    enabled: !!range, retry: false, staleTime: 0,
  });
  useExpireOnSessionError(report.error);
  const shifts = useQuery({
    queryKey: ["shifts-report", session.user.id, company.id, branch.id, range?.from, range?.to, branchId],
    queryFn: () => posApi.listShifts(session, company, branch, { ...range!, ...(branchId ? { branchId } : {}) }),
    enabled: !!range, retry: false, staleTime: 0,
  });
  useExpireOnSessionError(shifts.error);
  const returnsAllowed = mayOpen("reportReturns", company) && (!search.view || search.view === "returns");
  const returns = useQuery({
    queryKey: ["returns-report", session.user.id, company.id, branch.id, range?.from, range?.to, branchId],
    queryFn: () => posApi.listReturns(session, company, branch, { ...range!, ...(branchId ? { branchId } : {}) }),
    enabled: !!range && returnsAllowed, retry: false, staleTime: 0,
  });
  useExpireOnSessionError(returns.error);
  const setPeriod = (value: string) => void navigate({ search: (prev) => ({ ...prev, period: value, page: 1,
    ...(value === "custom" ? { from: prev.from ?? dateKey(new Date()), to: prev.to ?? dateKey(new Date()) } : {}) }) });
  const sales = report.data?.sales ?? [];
  const stock = report.data?.stock ?? [];
  const items = reportItems(sales);
  const top = topSellingItems(items);
  const customers = customerSales(sales);
  // The side menu opens one report at a time; with no report named, every report is listed as before.
  const shows = (view: ReportView) => (!search.view || search.view === view) && mayOpen(REPORT_SCREENS[view], company);
  const noReport = !REPORT_VIEWS.some(shows);
  const stockPage = Math.min(Math.max(1, Math.floor(search.stockPage ?? 1) || 1), Math.max(1, Math.ceil(stock.length / 25)));
  const page = Math.min(Math.max(1, Math.floor(search.page ?? 1) || 1), Math.max(1, Math.ceil(sales.length / 25)));
  const workbook = useQuery({
    queryKey: ["invoice-workbook", session.user.id, company.id, branch.id, range?.from, range?.to, branchId, report.dataUpdatedAt],
    queryFn: () => invoiceExportWorkbook(company, report.data!),
    enabled: admin && !!range && !!report.data && !report.isFetching && !report.isError && sales.length > 0,
    retry: false, gcTime: 0,
  });
  function exportData() {
    if (!admin || !range || !workbook.data || report.isFetching || report.isError) return;
    setExportError(null);
    const filename = `beanzpos-invoices-${period === "custom" ? `${search.from}_${search.to}` : period}.xlsx`;
    void deliverInvoiceFile(workbook.data, filename)
      .catch(() => setExportError("The file could not be downloaded. Try again in your browser."));
  }
  return <FlowShell wide title={search.view ? `${REPORT_TITLES[search.view]} report` : "Reports"} description={<>{company.name} · {admin ? "All company branches" : branch.name}</>} actions={
    <Button asChild variant="outline" className="h-12"><Link to="/pos"><ArrowLeft /><BackHomeLabel /></Link></Button>
  }><div className="space-y-6">
    <div className="flex flex-wrap gap-2" aria-label="Date filters">{[["today", "Today"], ["yesterday", "Yesterday"], ["custom", "Custom date"]].map(([value, label]) =>
      <Button key={value} className="h-12 px-5" variant={period === value ? "default" : "outline"} aria-pressed={period === value} onClick={() => setPeriod(value!)}>{label}</Button>)}
      <Button variant="outline" className="h-12" disabled={!range || report.isFetching} onClick={() => void report.refetch()}><RefreshCw />Refresh</Button>
    </div>
    {admin ? <section aria-label="Invoice exports" className="space-y-2 rounded-xl border border-border p-4">
      <Button variant="outline" className="h-12" disabled={!range || report.isFetching || report.isError || !sales.length || !workbook.data}
        onClick={exportData}><Download />{workbook.isFetching ? "Preparing workbook…" : "Export Excel workbook"}</Button>
      <p className="text-sm text-muted-foreground">One Excel workbook with Invoices, Items and Payments sheets. Includes every matching invoice, not just this page. Items and payments are linked by Invoice ID.</p>
      {workbook.isError ? <p role="alert" className="text-destructive">The workbook could not be prepared. <Button variant="outline" onClick={() => void workbook.refetch()}>Try export again</Button></p> : null}
      {exportError ? <p role="alert" className="text-destructive">{exportError}</p> : null}
    </section> : null}
    {period === "custom" ? <div className="grid gap-4 sm:grid-cols-2">
      <DatePicker label="From date" value={search.from} onChange={(from) => void navigate({ search: (prev) => ({ ...prev, from, page: 1 }) })} />
      <DatePicker label="To date" value={search.to} onChange={(to) => void navigate({ search: (prev) => ({ ...prev, to, page: 1 }) })} />
    </div> : null}
    {admin ? <SelectField id="report-branch" label="Branch" value={search.branchId ?? ""} onChange={(e) => void navigate({ search: (prev) => ({ ...prev, branchId: e.target.value, page: 1 }) })}>
      <option value="">All branches</option>{report.data?.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </SelectField> : <p className="rounded-lg bg-accent px-4 py-3 text-sm">Showing your open branch only: <strong>{branch.name}</strong></p>}
    <p className="text-sm text-muted-foreground">Dates follow this device’s local time. Custom ranges include both dates. Amounts stay in the currency recorded on each sale.</p>
    {!range ? <p role="alert" className="text-destructive">Choose both dates, with From date on or before To date.</p> : report.isError ? <p role="alert" className="text-destructive">Reports couldn’t be loaded. {errorMessage(report.error)} Use Refresh to try again.</p> : !report.data ? <LoadingState label="Loading reports…" /> : <>
      {noReport ? <p role="alert" className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground" data-testid="report-not-allowed">This report is switched off for you. Ask your company's admin.</p> : null}
      {shows("sales") ? <><section aria-labelledby="dashboard-title"><h2 id="dashboard-title" className="mb-4 flex items-center gap-2 text-lg font-bold"><ChartNoAxesCombined />Sales dashboard</h2>
        {sales.length === 0 ? <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">No sales for this date range.</p> : null}
        {sales.length === 0 ? <ul className="mt-4 divide-y divide-border rounded-lg border border-border" aria-label="Branch dashboard">{report.data.branches.filter((b) => !branchId || b.id === branchId).map((b) => <li key={b.id} className="flex justify-between gap-3 p-3"><span>{b.name}</span><span>0 invoices</span></li>)}</ul> : null}
        {[...new Set(sales.map((s) => s.currency))].map((currency) => <CurrencyDashboard key={currency} sales={sales.filter((s) => s.currency === currency)} branches={report.data!.branches.filter((b) => !branchId || b.id === branchId)} />)}
      </section>
      <section aria-labelledby="invoice-title"><h2 id="invoice-title" className="mb-3 text-lg font-bold">Sales report · {sales.length} invoices</h2>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr>{["Invoice / Date", "Branch / Cashier", "Total", "Discount", "Tax", "Net Total", "Payment"].map((h) => <th key={h} className="p-3 whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody>{sales.slice((page - 1) * 25, page * 25).map((s) => <tr key={s.id} className="border-b border-border"><td className="p-3 font-medium">{s.invoiceNumber}<p className="text-xs text-muted-foreground">{format(parseISO(s.soldAt), "dd MMM yyyy HH:mm")}</p></td><td className="p-3">{report.data!.branches.find((b) => b.id === s.branchId)?.name}<p className="text-xs text-muted-foreground">{s.cashierName}</p></td>{[s.subtotal, s.discount, s.tax, s.total].map((amount, i) => <td key={i} className="p-3 whitespace-nowrap">{formatMoney(amount, s.currency)}</td>)}<td className="p-3">{s.payments.map((p) => paymentLabel(p.name)).join(", ") || "No payment due"}</td></tr>)}</tbody>
        </table></div>
        {sales.length > 25 ? <div className="mt-4 flex items-center justify-between"><Button variant="outline" className="h-12" disabled={page === 1} onClick={() => void navigate({ search: (prev) => ({ ...prev, page: page - 1 }) })}>Previous</Button><span>Page {page} of {Math.ceil(sales.length / 25)}</span><Button variant="outline" className="h-12" disabled={page * 25 >= sales.length} onClick={() => void navigate({ search: (prev) => ({ ...prev, page: page + 1 }) })}>Next</Button></div> : null}
      </section></> : null}
      {shows("shifts") ? <section aria-labelledby="shifts-title"><h2 id="shifts-title" className="mb-3 text-lg font-bold">Shifts</h2>
        <p className="mb-3 text-sm text-muted-foreground">{admin ? "Every cashier's shifts opened in this date range." : mayForce ? "Every cashier's shifts opened in this branch in this date range." : "Your own shifts opened in this date range."}{mayForce ? <> A shift that kept another cashier off its till is closed from <Link to="/force-close" className="font-medium text-primary underline">Force close requests</Link>.</> : null} Expected cash is the opening cash plus the cash sales; the difference is the cash counted minus the expected cash.</p>
        {shifts.isError ? <p role="alert" className="text-destructive">Shifts couldn’t be loaded. {errorMessage(shifts.error)} <Button variant="outline" onClick={() => void shifts.refetch()}>Try again</Button></p>
          : shifts.isPending ? <LoadingState label="Loading shifts" />
          : shifts.data.length === 0 ? <p className="text-sm text-muted-foreground">No shifts for this date range.</p>
          : <div className="overflow-x-auto"><table className="w-full text-left text-sm" data-testid="shifts-table"><thead className="border-b border-border text-muted-foreground"><tr>{["Cashier / Branch", "Opened", "Closed", "Sales", "Opening cash", "Cash sales", "Expected cash", "Cash counted", "Difference"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>{shifts.data.map((shift) => <tr key={shift.id} className="border-b border-border">
              <td className="p-3 font-medium">{shift.cashierName || "—"}<p className="text-xs text-muted-foreground">{report.data!.branches.find((b) => b.id === shift.branchId)?.name ?? ""}</p></td>
              <td className="p-3">{format(parseISO(shift.openedAt), "dd MMM yyyy HH:mm")}</td>
              <td className="p-3">{shift.closedAt ? format(parseISO(shift.closedAt), "dd MMM yyyy HH:mm") : "Still open"}{shift.closedByName ? <p className="text-xs text-muted-foreground">Force closed by {shift.closedByName}</p> : null}{shift.status === "open" && shift.refusedName !== null ? <p className="text-xs text-muted-foreground">{shift.refusedName || "Another cashier"} was refused on this till</p> : null}</td>
              <td className="p-3 tabular-nums">{shift.salesCount} · {shift.salesTotal.toFixed(2)}</td>
              <td className="p-3 tabular-nums">{shift.openingCash.toFixed(2)}</td>
              <td className="p-3 tabular-nums">{shift.cashSales.toFixed(2)}</td>
              <td className="p-3 tabular-nums">{shift.expectedCash.toFixed(2)}</td>
              <td className="p-3 tabular-nums">{shift.countedCash === null ? "—" : shift.countedCash.toFixed(2)}</td>
              <td className="p-3 font-semibold tabular-nums">{shift.difference === null ? "—" : differenceLabel(shift.difference) === "Balanced" ? "Balanced" : `${differenceLabel(shift.difference)} ${Math.abs(shift.difference).toFixed(2)}`}</td>
            </tr>)}</tbody>
          </table></div>}
      </section> : null}
      {shows("items") ? <section aria-labelledby="items-title"><h2 id="items-title" className="mb-3 text-lg font-bold">Item sales report</h2>
        <p className="mb-3 text-sm text-muted-foreground">Saved item totals after item offers, before order-wide discounts and tax. Returns are not subtracted from quantities.</p>
        {items.length === 0 ? <p className="text-sm text-muted-foreground">No item sales for this date range.</p> : <div className="max-h-96 overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{["Item", "Branch", "Quantity sold", "Item total"].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={`${item.branchId}:${item.currency}:${item.name}`} className="border-t border-border"><td className="p-3">{item.name}</td><td className="p-3">{report.data!.branches.find((b) => b.id === item.branchId)?.name}</td><td className="p-3">{item.quantity}</td><td className="p-3 whitespace-nowrap">{formatMoney(item.total, item.currency)}</td></tr>)}</tbody></table></div>}
      </section> : null}
      {shows("top") ? <section aria-labelledby="top-title"><h2 id="top-title" className="mb-3 text-lg font-bold">Top selling items</h2>
        <p className="mb-3 text-sm text-muted-foreground">The {top.length > 1 ? `${top.length} ` : ""}most sold items in this date range, by quantity, added up across the branches shown. Returns are not subtracted.</p>
        {top.length === 0 ? <p className="text-sm text-muted-foreground">No item sales for this date range.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm" data-testid="top-items-table"><thead className="border-b border-border text-muted-foreground"><tr>{["#", "Item", "Quantity sold", "Item total"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead><tbody>{top.map((item, index) => <tr key={`${item.currency}:${item.name}`} className="border-b border-border"><td className="p-3 font-semibold tabular-nums">{index + 1}</td><td className="p-3 font-medium">{item.name}</td><td className="p-3 tabular-nums">{item.quantity}</td><td className="p-3 whitespace-nowrap tabular-nums">{formatMoney(item.total, item.currency)}</td></tr>)}</tbody></table></div>}
      </section> : null}
      {shows("returns") ? <section aria-labelledby="returns-title"><h2 id="returns-title" className="mb-3 text-lg font-bold">Sales returns</h2>
        <p className="mb-3 text-sm text-muted-foreground">Returns made in this date range, with the items that came back and how the money was given back.</p>
        {returns.isError ? <p role="alert" className="text-destructive">Returns couldn’t be loaded. {errorMessage(returns.error)} <Button variant="outline" onClick={() => void returns.refetch()}>Try again</Button></p>
          : returns.isPending ? <LoadingState label="Loading returns" />
          : returns.data.length === 0 ? <p className="text-sm text-muted-foreground">No returns for this date range.</p>
          : <div className="overflow-x-auto"><table className="w-full text-left text-sm" data-testid="returns-table"><thead className="border-b border-border text-muted-foreground"><tr>{["Return / Date", "Invoice", "Branch / Cashier", "Items", "Reason", "Refund", "Given back by"].map((h) => <th key={h} className="p-3 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>{returns.data.map((row) => <tr key={row.id} className="border-b border-border">
              <td className="p-3 font-medium">{row.returnNumber}<p className="text-xs text-muted-foreground">{format(parseISO(row.returnedAt), "dd MMM yyyy HH:mm")}</p></td>
              <td className="p-3">{row.invoiceNumber}</td>
              <td className="p-3">{report.data!.branches.find((b) => b.id === row.branchId)?.name}<p className="text-xs text-muted-foreground">{row.cashierName}</p></td>
              <td className="p-3">{row.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")}</td>
              <td className="p-3">{row.reason}{row.note ? <p className="text-xs text-muted-foreground">{row.note}</p> : null}</td>
              <td className="p-3 font-semibold whitespace-nowrap tabular-nums">{row.currency} {row.total.toFixed(2)}</td>
              <td className="p-3">{row.refunds.map((refund) => `${refund.name} ${refund.amount.toFixed(2)}`).join(", ") || "—"}</td>
            </tr>)}</tbody>
          </table></div>}
      </section> : null}
      {shows("customers") ? <section aria-labelledby="customers-title"><h2 id="customers-title" className="mb-3 text-lg font-bold">Customer sales</h2>
        <p className="mb-3 text-sm text-muted-foreground">Net Total of the invoices in this date range for each customer, by mobile number. Returns are not subtracted.</p>
        {customers.length === 0 ? <p className="text-sm text-muted-foreground">No sales for this date range.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm" data-testid="customer-sales-table"><thead className="border-b border-border text-muted-foreground"><tr>{["Customer", "Mobile", "Invoices", "Net Total"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead><tbody>{customers.map((row) => <tr key={`${row.currency}:${row.mobile}:${row.name}`} className="border-b border-border"><td className="p-3 font-medium">{row.name || "—"}</td><td className="p-3 tabular-nums">{row.mobile || "—"}</td><td className="p-3 tabular-nums">{row.invoices}</td><td className="p-3 whitespace-nowrap tabular-nums">{formatMoney(row.total, row.currency)}</td></tr>)}</tbody></table></div>}
      </section> : null}
      {shows("stock") ? <section aria-labelledby="stock-title"><h2 id="stock-title" className="mb-3 text-lg font-bold">Stock In / Out report</h2>
        {stock.length === 0 ? <p className="text-sm text-muted-foreground">No stock movements for this date range.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["Reference / Date", "Branch", "Type", "Item / Reason", "Change", "Stock after", "User"].map((h) => <th key={h} className="p-3 whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{stock.slice((stockPage - 1) * 25, stockPage * 25).map((t) => <tr key={t.id} className="border-t border-border"><td className="p-3">{t.reference}<p className="text-xs text-muted-foreground">{format(parseISO(t.createdAt), "dd MMM yyyy HH:mm")}</p></td><td className="p-3">{report.data!.branches.find((b) => b.id === t.branchId)?.name}</td><td className="p-3 whitespace-nowrap">{t.type === "stock_in" ? "Stock In" : "Stock Out"}</td><td className="p-3">{t.lines.map((l) => l.name).join(", ")}<p className="text-xs text-muted-foreground">{[t.reason, t.note].filter(Boolean).join(" · ")}</p></td><td className="p-3">{t.stockChange ?? "—"}</td><td className="p-3">{t.stockAfter ?? "—"}</td><td className="p-3">{t.createdBy}</td></tr>)}</tbody></table></div>}
        {stock.length > 25 ? <div className="mt-4 flex items-center justify-between"><Button variant="outline" className="h-12" disabled={stockPage === 1} onClick={() => void navigate({ search: (prev) => ({ ...prev, stockPage: stockPage - 1 }) })}>Previous stock</Button><span>Page {stockPage} of {Math.ceil(stock.length / 25)}</span><Button variant="outline" className="h-12" disabled={stockPage * 25 >= stock.length} onClick={() => void navigate({ search: (prev) => ({ ...prev, stockPage: stockPage + 1 }) })}>Next stock</Button></div> : null}
      </section> : null}
    </>}
  </div></FlowShell>;
}
function CurrencyDashboard({ sales, branches }: { sales: ReportSale[]; branches: Branch[] }) {
  const currency = sales[0]!.currency;
  const totals = reportSummary(sales);
  return <div className="mb-6 space-y-5"><h3 className="text-sm font-semibold text-muted-foreground">{currency}</h3>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[["Invoices", String(totals.count)], ["Total", formatMoney(totals.subtotal, currency)], ["Discount", formatMoney(totals.discount, currency)], ["Tax", formatMoney(totals.tax, currency)], ["Net Total", formatMoney(totals.total, currency)], ["Returns", formatMoney(totals.returned, currency)]].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-background p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-xl font-bold" data-testid={label === "Net Total" ? "report-net-total" : undefined}>{value}</p></div>)}</div>
    <h3 className="font-semibold">Branch dashboard</h3><ul className="divide-y divide-border rounded-lg border border-border">{branches.map((b) => {
      const total = reportSummary(sales.filter((s) => s.branchId === b.id));
      return <li key={b.id} className="flex justify-between gap-3 p-3"><span>{b.name} <span className="text-sm text-muted-foreground">· {total.count} invoices</span></span><strong>{formatMoney(total.total, currency)}</strong></li>;
    })}</ul>
    <h3 className="font-semibold">Payments</h3><ul className="divide-y divide-border rounded-lg border border-border">{reportPayments(sales).map((p) => <li key={p.name} className="flex justify-between gap-3 p-3"><span>{p.name}</span><strong>{formatMoney(p.amount, currency)}</strong></li>)}</ul>
  </div>;
}
