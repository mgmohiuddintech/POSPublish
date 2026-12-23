import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { ReceiptRow } from "@/components/ReceiptRow";
import { Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { formatMoney } from "@/lib/pos/money";
import { differenceLabel, handoverLine, type Shift, shiftLength, shiftPaymentLabel } from "@/lib/pos/shift";
import { usePos } from "@/lib/pos/store";
import { space } from "@/lib/theme";

const DAYS = 30;

// The cashier's own shift at a glance: the cash that should be in the cash box now, what was taken by each payment
// method, when the shift started, and their earlier shifts. Nothing is changed here; closing is its own screen.
export default function MyShiftScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pos = usePos();
  const [earlier, setEarlier] = useState<Shift[] | null>(null);
  const [failed, setFailed] = useState(false);

  const { checkShift, listShifts } = pos;
  const load = async () => {
    setFailed(false);
    void checkShift();
    const to = new Date();
    const result = await listShifts({ from: new Date(to.getTime() - DAYS * 86_400_000), to: new Date(to.getTime() + 60_000) }, true);
    if (result.ok) setEarlier(result.shifts.filter((item) => item.status === "closed"));
    else setFailed(true);
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!pos.user || !pos.branch) return <Redirect href="/" />;

  const money = (value: number) => formatMoney(value, pos.settings.currency);
  const time = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const gap = (value: number) => (differenceLabel(value) === "Balanced" ? "Balanced" : `${differenceLabel(value)} ${money(Math.abs(value))}`);
  const shift = pos.shift;

  return (
    <FlatList
      className="bg-background"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.group, paddingBottom: insets.bottom + space.group }}
      data={earlier ?? []}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={
        <View>
          {pos.shiftLoaded === "loading" ? (
            <SkeletonRows count={4} />
          ) : pos.shiftLoaded === "failed" ? (
            <LoadProblem message="Your shift could not be checked." onRetry={() => void load()} />
          ) : shift ? (
            <>
              <Section title="Cash in the cash box now" hint="Opening cash plus cash sales. Card and other payments are not in the cash box.">
                <ReceiptRow label="Opening cash" value={money(shift.openingCash)} />
                <ReceiptRow label="Cash sales" value={money(shift.cashSales)} />
                {(shift.cashPurchases ?? 0) > 0 ? <ReceiptRow label="Cash paid for purchases" value={`- ${money(shift.cashPurchases ?? 0)}`} /> : null}
                <ReceiptRow label="Cash in the cash box now" value={money(shift.expectedCash)} strong />
              </Section>
              <Section title="Payments in this shift">
                {shift.payments.length === 0 ? (
                  <Text className="text-[15px] leading-[20px] text-muted-foreground">No payments yet in this shift.</Text>
                ) : (
                  shift.payments.map((payment) => <ReceiptRow key={payment.name} label={shiftPaymentLabel(payment.name)} value={money(payment.amount)} />)
                )}
                <ReceiptRow label="Total sales" value={money(shift.salesTotal)} strong />
              </Section>
              <Section title="Shift information">
                <ReceiptRow label="Cashier" value={shift.cashierName || "Cashier"} />
                <ReceiptRow label="Started" value={time(shift.openedAt)} />
                <ReceiptRow label="Open for" value={shiftLength(shift.openedAt, new Date())} />
                <ReceiptRow label="Number of sales" value={String(shift.salesCount)} />
                {shift.openedFromName === null ? null : <ReceiptRow label="Opening cash from" value={shift.openedFromName || "Cashier"} />}
              </Section>
              <View className="mt-group flex-row gap-item">
                <Button variant="tinted" onPress={() => void load()} className="min-h-[52px] flex-1">
                  Refresh
                </Button>
                <Button onPress={() => router.push("/shift")} className="min-h-[52px] flex-1">
                  Close shift
                </Button>
              </View>
            </>
          ) : (
            <Section title="My shift">
              <Text className="text-[17px] leading-[24px] text-foreground">You have no shift open now.</Text>
            </Section>
          )}
          <Text accessibilityRole="header" className="mt-group text-[20px] font-bold leading-[26px]">
            My earlier shifts
          </Text>
          <Text className="text-[15px] leading-[20px] text-muted-foreground">Last 30 days</Text>
        </View>
      }
      ListEmptyComponent={
        failed ? (
          <LoadProblem message="Your shifts could not be loaded." onRetry={() => void load()} />
        ) : earlier === null ? (
          <SkeletonRows count={3} />
        ) : (
          <Text className="mt-item text-[17px] leading-[24px] text-muted-foreground">You have no earlier shifts in the last 30 days.</Text>
        )
      }
      renderItem={({ item }) => (
        <Section title={time(item.openedAt)}>
          <ReceiptRow label="Started" value={time(item.openedAt)} />
          {item.closedAt ? <ReceiptRow label="Ended" value={`${time(item.closedAt)} · ${shiftLength(item.openedAt, item.closedAt)}`} /> : null}
          <ReceiptRow label="Sales" value={`${item.salesCount} · ${money(item.salesTotal)}`} />
          {item.payments.map((payment) => (
            <ReceiptRow key={payment.name} label={shiftPaymentLabel(payment.name)} value={money(payment.amount)} />
          ))}
          <ReceiptRow label="Opening cash" value={money(item.openingCash)} />
          <ReceiptRow label="Expected cash" value={money(item.expectedCash)} />
          {item.countedCash === null ? null : <ReceiptRow label="Cash counted" value={money(item.countedCash)} />}
          {item.difference === null ? null : <ReceiptRow label="Difference" value={gap(item.difference)} strong />}
          {item.handover ? <ReceiptRow label="Cash" value={handoverLine(item.handover)} /> : null}
          {item.closedByName ? <ReceiptRow label="Closed by" value={item.closedByName} /> : null}
        </Section>
      )}
    />
  );
}
