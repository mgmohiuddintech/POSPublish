import { useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { Banknote, CalendarDays, CircleAlert, Percent, ReceiptText, RefreshCw, type LucideIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, XAxis, YAxis } from "recharts";

import { LoadingState, MessageState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { errorMessage, posApi, type Branch, type Company, type Session } from "@/integrations/beanz";
import { WEB_SALE_OFF } from "@/pos/branding";
import { roleLabel } from "@/pos/dashboard";
import { mayOpen } from "@/pos/permissions";
import { dateKey, reportItems, reportPayments, reportRange, reportSummary, salesByDay, salesByHour, topSellingItems } from "@/pos/reports";
import { formatMoney } from "@/pos/settings";
import { useExpireOnSessionError } from "@/session/session-provider";

const DAYS = 7;
const SLICES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const SALES: ChartConfig = { total: { label: "Net sales", color: "var(--primary)" } };
const QUANTITY: ChartConfig = { quantity: { label: "Sold", color: "var(--primary)" } };
const PAYMENTS: ChartConfig = { amount: { label: "Amount" } };

function Panel({ title, note, children, className }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`min-w-0 rounded-xl border border-border bg-card p-5 shadow-card ${className ?? ""}`}>
      <div className="border-l-4 border-primary pl-3">
        <h2 className="text-base leading-tight font-bold text-foreground">{title}</h2>
        {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

const Empty = ({ children }: { children: string }) => (
  <p className="flex h-56 items-center justify-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground">{children}</p>
);

/**
 * The dashboard's charts: today's figures and the last seven days, from the same sales report the
 * Reports screens read. An admin sees every branch of the company, everyone else the open branch.
 */
export function DashboardCharts({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const today = dateKey(new Date());
  const days = Array.from({ length: DAYS }, (_, index) => dateKey(addDays(new Date(), index - (DAYS - 1))));
  const range = reportRange("custom", days[0], today);
  const allowed = mayOpen("reportSales", company);
  const report = useQuery({
    queryKey: ["dashboard-sales", session.user.id, company.id, branch.id, days[0], today],
    queryFn: () => posApi.getSalesReport(session, company, branch, range!),
    enabled: allowed && !!range,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(report.error);

  if (!allowed) {
    return <MessageState icon={<CircleAlert />} title="No sales figures for you" description="The Sales report is switched off for you, so the dashboard has nothing to draw. Ask your company's admin." />;
  }
  if (report.isPending) return <LoadingState label="Loading the dashboard…" />;
  if (report.isError) {
    return (
      <MessageState tone="error" icon={<CircleAlert />} title="The dashboard couldn't be loaded" description={errorMessage(report.error)}>
        <Button className="h-12 px-5" onClick={() => void report.refetch()} disabled={report.isFetching}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  }

  // One currency per chart: the one most invoices of the week were sold in.
  const counts = new Map<string, number>();
  for (const sale of report.data.sales) counts.set(sale.currency, (counts.get(sale.currency) ?? 0) + 1);
  const currency = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? report.data.sales[0]?.currency;
  const week = report.data.sales.filter((sale) => sale.currency === currency);
  const todays = week.filter((sale) => dateKey(parseISO(sale.soldAt)) === today);
  const money = (amount: number) => (currency ? formatMoney(amount, week[0]!.currency) : amount.toFixed(2));
  const todayTotals = reportSummary(todays);
  const weekTotals = reportSummary(week);
  const byDay = salesByDay(week, days).map((row) => ({ ...row, label: format(parseISO(row.day), "EEE d") }));
  const byHour = salesByHour(week, today);
  const payments = reportPayments(todays);
  const top = topSellingItems(reportItems(todays), 8);
  const tiles: [string, string, string, LucideIcon][] = [
    ["Today's sales", money(todayTotals.total), `${todayTotals.count} invoices`, Banknote],
    ["Average invoice today", money(todayTotals.count ? todayTotals.total / todayTotals.count : 0), "Net Total per invoice", ReceiptText],
    ["Discounts today", money(todayTotals.discount), "Taken off orders", Percent],
    [`Last ${DAYS} days`, money(weekTotals.total), `${weekTotals.count} invoices`, CalendarDays],
  ];

  return (
    <div className="space-y-4" data-testid="dashboard-charts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {company.role === "admin" ? "All branches of the company" : branch.name}
          {counts.size > 1 ? ` · ${currency} sales only` : ""}
        </p>
        <Button variant="outline" className="h-11" onClick={() => void report.refetch()} disabled={report.isFetching}>
          <RefreshCw /> Refresh
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map(([label, value, note, Icon], index) => {
          const tint = SLICES[index % SLICES.length]!;
          return (
            <div key={label} className="rounded-xl border border-border bg-card p-5 shadow-card">
              <span
                aria-hidden="true"
                className="flex size-11 items-center justify-center rounded-lg"
                style={{ color: tint, backgroundColor: `color-mix(in oklab, ${tint} 14%, transparent)` }}
              >
                <Icon className="size-5" />
              </span>
              <p className="mt-4 text-sm font-medium text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-foreground tabular-nums">{value}</p>
              <p className="mt-2 inline-block rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{note}</p>
            </div>
          );
        })}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={`Sales of the last ${DAYS} days`} note="Net Total per day">
          {week.length === 0 ? <Empty>No sales in the last seven days.</Empty> : (
            <ChartContainer config={SALES} className="aspect-auto h-56 w-full">
              <BarChart data={byDay} margin={{ left: 4, right: 4 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={48} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar isAnimationActive={false} dataKey="total" fill="var(--color-total)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </Panel>
        <Panel title="Today by hour" note="Net Total per hour">
          {byHour.length === 0 ? <Empty>No sales yet today.</Empty> : (
            <ChartContainer config={SALES} className="aspect-auto h-56 w-full">
              <BarChart data={byHour} margin={{ left: 4, right: 4 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={48} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar isAnimationActive={false} dataKey="total" fill="var(--color-total)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </Panel>
        <Panel title="Payments today" note="How today's sales were paid">
          {payments.length === 0 ? <Empty>No payments yet today.</Empty> : (
            <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <ChartContainer config={PAYMENTS} className="aspect-auto h-56 w-full">
                <PieChart>
                  <ChartTooltip content={<ChartTooltipContent nameKey="name" hideLabel />} />
                  <Pie isAnimationActive={false} data={payments} dataKey="amount" nameKey="name" innerRadius={52} outerRadius={88} strokeWidth={2}>
                    {payments.map((payment, index) => <Cell key={payment.name} fill={SLICES[index % SLICES.length]!} />)}
                  </Pie>
                </PieChart>
              </ChartContainer>
              <ul className="space-y-2 text-sm">
                {payments.map((payment, index) => (
                  <li key={payment.name} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
                    <span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: SLICES[index % SLICES.length] }} />
                    <span className="truncate">{payment.name}</span>
                    <strong className="tabular-nums">{money(payment.amount)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <Panel title="Top selling items today" note="By quantity sold">
          {top.length === 0 ? <Empty>No items sold yet today.</Empty> : (
            <ChartContainer config={QUANTITY} className="aspect-auto h-56 w-full">
              <BarChart data={top} layout="vertical" margin={{ left: 4, right: 12 }}>
                <CartesianGrid horizontal={false} />
                <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
                <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={120} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar isAnimationActive={false} dataKey="quantity" fill="var(--color-quantity)" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </Panel>
      </div>
    </div>
  );
}

/** Shown in place of the till while the system admin has Web Sale switched off. */
export function WebDashboard({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  return (
    <main className="bg-workspace flex-1 overflow-y-auto">
      <div className="w-full px-3 py-6 sm:px-4 sm:py-8">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Dashboard</h1>
        <p className="mt-1.5 text-muted-foreground">
          {session.user.displayName} · {roleLabel(company.role)} · {company.name}, {branch.name}
        </p>
        <p data-testid="web-sale-off" className="my-4 rounded-lg bg-muted px-3.5 py-3 text-sm font-medium text-foreground">
          {WEB_SALE_OFF}
        </p>
        <DashboardCharts session={session} company={company} branch={branch} />
      </div>
    </main>
  );
}
