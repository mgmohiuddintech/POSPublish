import { Redirect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { ReceiptRow } from "@/components/ReceiptRow";
import { Section } from "@/components/Section";
import { DateField, SegmentedControl, useNow } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { dayRange, formatMoney } from "@/lib/pos/money";
import { reportFigures } from "@/lib/pos/report";
import { differenceLabel, handoverLine, type Shift } from "@/lib/pos/shift";
import { paymentLabel } from "@/lib/pos/till";
import { customerLabel, usePos } from "@/lib/pos/store";
import { hairline, space, useThemeColors } from "@/lib/theme";

type Period = "today" | "yesterday" | "custom";
type View_ = "sales" | "items" | "returns" | "purchases" | "stock" | "shifts";

export default function ReportsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const pos = usePos();
  const now = useNow("minute");
  const [period, setPeriod] = useState<Period>("today");
  const [from, setFrom] = useState(() => new Date());
  const [to, setTo] = useState(() => new Date());
  const [view, setView] = useState<View_>("sales");

  const range = useMemo(() => {
    if (period === "today") return dayRange(now, 0);
    if (period === "yesterday") return dayRange(now, 1);
    const first = from <= to ? from : to;
    const last = from <= to ? to : from;
    return { from: dayRange(first, 0).from, to: dayRange(last, 0).to };
  }, [period, now, from, to]);

  // The report is always the open branch only, for admins too. The server answers for one period; the newest request is the one shown.
  const [loaded, setLoaded] = useState<"loading" | "ready" | "failed">("loading");
  const [problem, setProblem] = useState("");
  const openBranchId = pos.branch?.id ?? null;
  const branchIdRef = useRef(openBranchId);
  branchIdRef.current = openBranchId;
  const request = useRef(0);
  const loadReport = useRef(pos.loadReport);
  loadReport.current = pos.loadReport;
  const fromTime = range.from.getTime();
  const toTime = range.to.getTime();
  const load = useCallback(async () => {
    const mine = (request.current += 1);
    setLoaded("loading");
    const result = await loadReport.current(
      { from: new Date(fromTime), to: new Date(toTime) },
      branchIdRef.current,
    );
    if (request.current !== mine) return;
    setProblem(result.ok ? "" : result.problem);
    setLoaded(result.ok ? "ready" : "failed");
  }, [fromTime, toTime, openBranchId]);
  useEffect(() => {
    void load();
  }, [load]);

  // Shifts opened in the same period: every cashier's for the admin, the user's own otherwise.
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [shiftsLoaded, setShiftsLoaded] = useState<"loading" | "ready" | "failed">("loading");
  const listShifts = useRef(pos.listShifts);
  listShifts.current = pos.listShifts;
  const shiftRequest = useRef(0);
  const loadShifts = useCallback(async () => {
    const mine = (shiftRequest.current += 1);
    setShiftsLoaded("loading");
    const result = await listShifts.current({ from: new Date(fromTime), to: new Date(toTime) });
    if (shiftRequest.current !== mine) return;
    setShifts(result.ok ? result.shifts : []);
    setShiftsLoaded(result.ok ? "ready" : "failed");
  }, [fromTime, toTime, openBranchId]);
  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const ready = loaded === "ready" && pos.report !== null;
  const sales = useMemo(() => (ready ? (pos.report?.sales ?? []) : []), [ready, pos.report]);
  const moves = useMemo(() => (ready ? (pos.report?.stock ?? []) : []), [ready, pos.report]);
  const returns = useMemo(() => (ready ? (pos.report?.returns ?? []) : []), [ready, pos.report]);
  // Null for a user who may not open Purchase: the report then leaves purchases out.
  const purchases = ready ? (pos.report?.purchases ?? null) : null;

  const summary = useMemo(() => {
    const cents = (value: number) => Math.round(value * 100);
    let total = 0;
    let tax = 0;
    let discount = 0;
    const byMethod = new Map<string, number>();
    const byItem = new Map<string, { name: string; quantity: number; cents: number }>();
    for (const sale of sales) {
      total += cents(sale.total);
      tax += cents(sale.tax);
      discount += sale.discounts.reduce((sum, item) => sum + cents(item.amount), 0);
      for (const payment of sale.payments) {
        const label = paymentLabel(payment);
        byMethod.set(label, (byMethod.get(label) ?? 0) + cents(payment.amount));
      }
      for (const line of sale.lines) {
        const entry = byItem.get(line.name) ?? { name: line.name, quantity: 0, cents: 0 };
        entry.quantity += line.quantity;
        entry.cents += cents(line.total);
        byItem.set(line.name, entry);
      }
    }
    return {
      total: total / 100,
      tax: tax / 100,
      discount: discount / 100,
      methods: [...byMethod].map(([label, amount]) => ({ label, amount: amount / 100 })),
      items: [...byItem.values()].sort((a, b) => b.quantity - a.quantity),
    };
  }, [sales]);

  const figures = useMemo(() => reportFigures(summary.total, returns, purchases ?? []), [summary.total, returns, purchases]);

  if (!pos.user || !pos.branch) return <Redirect href="/" />;
  const currency = pos.settings.currency;
  const money = (value: number) => formatMoney(value, currency);
  const time = (date: Date) =>
    date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const line = { borderBottomWidth: hairline, borderBottomColor: c.border };

  const header = (
    <View>
      <View className="pt-stack">
        <SegmentedControl
          options={[
            { label: "Today", value: "today" },
            { label: "Yesterday", value: "yesterday" },
            { label: "Custom", value: "custom" },
          ]}
          value={period}
          onChange={setPeriod}
        />
      </View>
      {period === "custom" ? (
        <View className="mt-item gap-stack">
          <DateField label="From" value={from} onChange={setFrom} />
          <DateField label="To" value={to} onChange={setTo} />
        </View>
      ) : null}
      <Text className="mt-item text-[15px] leading-[20px] text-muted-foreground">
        {pos.branch.name}
      </Text>

      {loaded === "loading" ? <SkeletonRows count={5} /> : null}
      {loaded === "failed" ? (
        <LoadProblem message={problem || "The report could not be loaded."} onRetry={load} />
      ) : null}
      {ready ? (
        <>
          <View className="mt-group">
            <Text className="text-[15px] leading-[20px] text-muted-foreground">Sales</Text>
            <Text
              className="text-[34px] font-bold leading-[41px]"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {money(summary.total)}
            </Text>
            <View className="mt-item gap-stack">
              <ReceiptRow label="Invoices" value={String(sales.length)} />
              <ReceiptRow label="Discounts" value={money(summary.discount)} />
              <ReceiptRow label="Tax" value={money(summary.tax)} />
              <ReceiptRow label="Returns" value={`${returns.length} · - ${money(figures.returnsTotal)}`} />
              <ReceiptRow label="Net sales" value={money(figures.netSales)} strong />
            </View>
          </View>
          {summary.methods.length > 0 ? (
            <Section title="Payments">
              {summary.methods.map((method) => (
                <ReceiptRow key={method.label} label={method.label} value={money(method.amount)} />
              ))}
            </Section>
          ) : null}
          {figures.refunds.length > 0 ? (
            <Section title="Money given back">
              {figures.refunds.map((refund) => (
                <ReceiptRow key={refund.name} label={refund.name} value={money(refund.amount)} />
              ))}
            </Section>
          ) : null}
          {purchases ? (
            <Section title="Purchases">
              <ReceiptRow label="Purchases" value={`${purchases.length} · ${money(figures.purchasesTotal)}`} />
              <ReceiptRow label="Paid" value={money(figures.purchasesPaid)} />
              <ReceiptRow label="Due to supplier" value={money(figures.purchasesDue)} />
            </Section>
          ) : null}

          {/* Two rows: six choices do not fit one row of a phone. */}
          <View className="mb-stack mt-group gap-stack">
            <SegmentedControl
              options={[
                { label: "Invoices", value: "sales" },
                { label: "Items", value: "items" },
                { label: "Returns", value: "returns" },
              ]}
              value={view}
              onChange={setView}
            />
            <SegmentedControl
              options={[
                ...(purchases ? [{ label: "Purchases", value: "purchases" as const }] : []),
                { label: "Stock", value: "stock" as const },
                { label: "Shifts", value: "shifts" as const },
              ]}
              value={view}
              onChange={setView}
            />
          </View>
        </>
      ) : null}
    </View>
  );
  const empty = (text: string) =>
    ready ? (
      <Text className="pt-inset text-center text-[17px] leading-[22px] text-muted-foreground">
        {text}
      </Text>
    ) : undefined;
  const list = {
    className: "bg-background",
    contentInsetAdjustmentBehavior: "automatic" as const,
    ListHeaderComponent: header,
    contentContainerStyle: {
      ...readable,
      paddingHorizontal: space.margin,
      paddingBottom: insets.bottom + space.group,
    },
  };

  if (view === "items") {
    return (
      <FlatList
        {...list}
        data={summary.items}
        keyExtractor={(item) => item.name}
        ListEmptyComponent={empty("No items were sold in this period.")}
        renderItem={({ item, index }) => (
          <View
            className="min-h-[48px] flex-row items-center gap-item"
            style={index === summary.items.length - 1 ? undefined : line}
          >
            <Text
              className="w-[36px] text-[17px] font-semibold leading-[22px]"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {item.quantity}
            </Text>
            <Text className="flex-1 text-[17px] leading-[22px]">{item.name}</Text>
            <Text className="text-[17px] leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
              {money(item.cents / 100)}
            </Text>
          </View>
        )}
      />
    );
  }
  if (view === "shifts") {
    const difference = (value: number) => (differenceLabel(value) === "Balanced" ? "Balanced" : `${differenceLabel(value)} ${money(Math.abs(value))}`);
    return (
      <FlatList
        {...list}
        data={shiftsLoaded === "ready" ? shifts : []}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          shiftsLoaded === "failed" ? (
            <LoadProblem message="The shifts could not be loaded." onRetry={loadShifts} />
          ) : shiftsLoaded === "loading" ? (
            <SkeletonRows count={3} />
          ) : (
            empty("No shifts were opened in this period.")
          )
        }
        renderItem={({ item, index }) => (
          <View className="gap-stack py-inset" style={index === shifts.length - 1 ? undefined : line}>
            <Text className="text-[17px] font-semibold leading-[22px]">{item.cashierName || "Cashier"}</Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">
              {`${time(new Date(item.openedAt))} – ${item.closedAt ? time(new Date(item.closedAt)) : "Still open"}`}
            </Text>
            <ReceiptRow label="Sales" value={`${item.salesCount} · ${money(item.salesTotal)}`} />
            <ReceiptRow label="Opening cash" value={money(item.openingCash)} />
            <ReceiptRow label="Expected cash" value={money(item.expectedCash)} />
            {item.countedCash === null ? null : <ReceiptRow label="Cash counted" value={money(item.countedCash)} />}
            {item.difference === null ? null : <ReceiptRow label="Difference" value={difference(item.difference)} />}
            {item.openedFromName === null ? null : <ReceiptRow label="Opening cash from" value={item.openedFromName || "Cashier"} />}
            {item.handover ? <ReceiptRow label="Cash" value={handoverLine(item.handover)} /> : null}
            {item.closedByName ? <ReceiptRow label="Closed by" value={item.closedByName} /> : null}
            {item.handover && item.handover.correctedCash !== null ? (
              <>
                <ReceiptRow label="Handover corrected to" value={`${money(item.handover.correctedCash)} · ${item.handover.correctedByName || "Manager"}`} />
                <ReceiptRow label="Reason" value={item.handover.correctionReason} />
              </>
            ) : null}
            {item.handover?.kind === "transferred" && item.handover.receivedCash !== null ? (
              <ReceiptRow label="Confirmed by next cashier" value={`${money(item.handover.receivedCash)} · ${difference(item.handover.receivedDifference ?? 0)}`} />
            ) : null}
          </View>
        )}
      />
    );
  }
  if (view === "returns") {
    return (
      <FlatList
        {...list}
        data={returns}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={empty("No returns in this period.")}
        renderItem={({ item, index }) => (
          <View className="min-h-[60px] flex-row items-center gap-item py-stack" style={index === returns.length - 1 ? undefined : line}>
            <View className="flex-1">
              <Text className="text-[17px] font-semibold leading-[22px]">{item.returnNumber}</Text>
              <Text className="text-[15px] leading-[20px] text-muted-foreground">
                {[item.invoiceNumber, item.cashierName, time(item.returnedAt)].filter(Boolean).join(", ")}
              </Text>
              {item.reason ? <Text className="text-[15px] leading-[20px] text-muted-foreground">{item.reason}</Text> : null}
            </View>
            <Text className="text-[17px] font-semibold leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
              {`- ${money(item.total)}`}
            </Text>
          </View>
        )}
      />
    );
  }
  if (view === "purchases" && purchases) {
    return (
      <FlatList
        {...list}
        data={purchases}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={empty("No purchases in this period.")}
        renderItem={({ item, index }) => {
          const due = Math.max(0, Math.round((item.total - item.paid) * 100) / 100);
          return (
            <View className="min-h-[60px] flex-row items-center gap-item py-stack" style={index === purchases.length - 1 ? undefined : line}>
              <View className="flex-1">
                <Text className="text-[17px] font-semibold leading-[22px]">{item.supplierName || item.purchaseNumber}</Text>
                <Text className="text-[15px] leading-[20px] text-muted-foreground">{[item.purchaseNumber, item.purchaseDate].filter(Boolean).join(", ")}</Text>
                {due > 0 ? <Text className="text-[15px] leading-[20px] text-muted-foreground">{`Due to supplier ${money(due)}`}</Text> : null}
              </View>
              <Text className="text-[17px] font-semibold leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
                {money(item.total)}
              </Text>
            </View>
          );
        }}
      />
    );
  }
  if (view === "stock") {
    return (
      <FlatList
        {...list}
        data={moves}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={empty("No Stock In or Stock Out in this period.")}
        renderItem={({ item, index }) => (
          <View
            className="min-h-[60px] flex-row items-center gap-item py-stack"
            style={index === moves.length - 1 ? undefined : line}
          >
            <View className="flex-1">
              <Text className="text-[17px] font-semibold leading-[22px]">{item.productName}</Text>
              <Text className="text-[15px] leading-[20px] text-muted-foreground">
                {[
                  item.type === "stock_in" ? "Stock In" : "Stock Out",
                  item.reason,
                  time(item.at),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </Text>
            </View>
            <Text
              className="text-[17px] font-semibold leading-[22px]"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {item.type === "stock_in" ? "+" : "-"}
              {item.change}
            </Text>
          </View>
        )}
      />
    );
  }
  return (
    <FlatList
      {...list}
      data={sales}
      keyExtractor={(item) => item.id}
      ListEmptyComponent={empty("No sales in this period.")}
      renderItem={({ item, index }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${item.invoiceNumber}, ${money(item.total)}`}
          onPress={() => router.push({ pathname: "/sale", params: { id: item.id } })}
          className="min-h-[60px] flex-row items-center gap-item py-stack active:opacity-60"
          style={index === sales.length - 1 ? undefined : line}
        >
          <View className="flex-1">
            <Text className="text-[17px] font-semibold leading-[22px]">{item.invoiceNumber}</Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">
              {[
                customerLabel({ name: item.customerName }),
                time(item.soldAt),
              ]
                .filter(Boolean)
                .join(", ")}
            </Text>
          </View>
          <Text
            className="text-[17px] font-semibold leading-[22px]"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {money(item.total)}
          </Text>
        </Pressable>
      )}
    />
  );
}
