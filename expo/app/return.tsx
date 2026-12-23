import * as Crypto from "expo-crypto";
import { Redirect, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ReceiptRow } from "@/components/ReceiptRow";
import { ChoiceRow, Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import { formatMoney } from "@/lib/pos/money";
import { RETURN_NOTE_MAX, RETURN_REASONS, returnAmounts, returnProblem, returnable, type ReturnableLine, type ReturnableSale, type SaleReturn } from "@/lib/pos/returns";
import { maySell } from "@/lib/pos/shift";
import { usePos } from "@/lib/pos/store";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

// Sales Return: the cashier finds an invoice of this branch, picks the items and quantities coming back, and the
// app shows the money to give back, the same way it was paid. The server works the refund out again and saves it
// in the cashier's open shift, so cash given back comes off that shift's cash.
export default function ReturnScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pos = usePos();
  const toast = useToast();
  const c = useThemeColors();
  const [typed, setTyped] = useState("");
  const [finding, setFinding] = useState(false);
  const [sale, setSale] = useState<ReturnableSale | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<SaleReturn | null>(null);
  // One request id per attempt at the same return, so a retry after a lost reply saves it once.
  const attempt = useRef<{ key: string; id: string } | null>(null);

  if (!pos.user || !pos.branch || !maySell(pos.company?.role ?? "")) return <Redirect href="/" />;

  const currency = sale?.currency ?? done?.currency ?? pos.settings.currency;
  const money = (value: number) => formatMoney(value, currency);
  const time = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const lines = sale ? sale.lines.flatMap((line) => ((quantities[line.id] ?? 0) > 0 ? [{ lineId: line.id, quantity: quantities[line.id] ?? 0 }] : [])) : [];
  const amounts = sale ? returnAmounts(sale, lines) : null;
  const bad = sale ? returnProblem(sale, lines, reason, note) : null;
  const noShift = !pos.shift;

  const find = async () => {
    if (finding || !typed.trim()) return;
    setFinding(true);
    setProblem("");
    setDone(null);
    const result = await pos.findReturnSale(typed);
    setFinding(false);
    setQuantities({});
    setReason("");
    setNote("");
    if (!result.ok) {
      setSale(null);
      return setProblem(result.problem);
    }
    setSale(result.sale);
    if (!result.sale) setProblem("That invoice was not found in this branch.");
  };

  const setQuantity = (line: ReturnableLine, quantity: number) => {
    setProblem("");
    setQuantities((now) => ({ ...now, [line.id]: Math.min(returnable(line), Math.max(0, quantity)) }));
  };

  const save = async () => {
    if (saving || !sale || !amounts) return;
    if (bad) return setProblem(bad);
    const key = JSON.stringify([sale.id, lines, reason, note]);
    if (attempt.current?.key !== key) attempt.current = { key, id: Crypto.randomUUID() };
    setSaving(true);
    setProblem("");
    const result = await pos.returnSale({ saleId: sale.id, lines, reason, note, expectedTotal: amounts.total, requestId: attempt.current.id });
    setSaving(false);
    if (!result.ok) return setProblem(result.problem);
    attempt.current = null;
    setDone(result.saved);
    setSale(null);
    setTyped("");
    toast.show({ message: "Return saved." });
  };

  const alert = problem ? (
    <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
      {problem}
    </Text>
  ) : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <FlatList
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.group, paddingBottom: insets.bottom + space.group, gap: space.item }}
        data={sale?.lines ?? []}
        keyExtractor={(line) => line.id}
        ListHeaderComponent={
          <View>
            {noShift ? (
              <View className="mb-group gap-item">
                <Text accessibilityRole="alert" className="text-[17px] leading-[24px]">
                  Open your shift first. The cash you give back comes off your shift's cash.
                </Text>
                <Button variant="tinted" onPress={() => router.push("/shift")} className="min-h-[52px]">
                  Open shift
                </Button>
              </View>
            ) : null}
            <Text className="mb-item text-[15px] font-semibold leading-[20px] text-muted-foreground">Invoice number</Text>
            <View className="gap-item">
              <Input
                accessibilityLabel="Invoice number"
                placeholder="INV-000012 or just 12"
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="search"
                value={typed}
                onChangeText={(text) => {
                  setTyped(text);
                  setProblem("");
                }}
                onSubmitEditing={() => void find()}
                className="min-h-[52px] text-[17px]"
              />
              <Button onPress={() => void find()} disabled={finding || !typed.trim()} className={`min-h-[52px] ${finding || !typed.trim() ? "opacity-60" : ""}`}>
                {finding ? "Finding…" : "Find invoice"}
              </Button>
            </View>
            {sale ? undefined : alert}

            {done ? (
              <Section title={`Return ${done.returnNumber} saved`}>
                <ReceiptRow label="Invoice" value={done.invoiceNumber} />
                {done.lines.map((line, index) => (
                  <ReceiptRow key={`${line.name}-${index}`} label={`${line.quantity} × ${line.name}`} value={money(line.total)} />
                ))}
                {done.refunds.length === 0 ? (
                  <Text className="text-[17px] leading-[22px] text-muted-foreground">Nothing to give back.</Text>
                ) : (
                  done.refunds.map((refund) => <ReceiptRow key={refund.name} label={`Give back by ${refund.name}`} value={money(refund.amount)} strong />)
                )}
              </Section>
            ) : null}

            {sale ? (
              <Section title={`Invoice ${sale.invoiceNumber}`}>
                <ReceiptRow label="Sold" value={time(sale.soldAt)} />
                <ReceiptRow label="Cashier" value={sale.cashierName || "—"} />
                {sale.customerName ? <ReceiptRow label="Customer" value={sale.customerName} /> : null}
                <ReceiptRow label="Net Total paid" value={money(sale.total)} />
                {sale.returnedTotal > 0 ? <ReceiptRow label="Already returned" value={money(sale.returnedTotal)} /> : null}
                <Text className="mt-stack text-[15px] font-semibold leading-[20px] text-muted-foreground">Items to return</Text>
              </Section>
            ) : null}
          </View>
        }
        renderItem={({ item: line }) => {
          const left = returnable(line);
          const quantity = quantities[line.id] ?? 0;
          const refund = amounts?.lines.find((row) => row.lineId === line.id)?.total ?? 0;
          return (
            <View className="gap-stack rounded-control bg-secondary px-inset py-item">
              <View className="flex-row items-baseline gap-item">
                <Text className="flex-1 text-[17px] font-semibold leading-[22px]">{line.name}</Text>
                <Text className="text-[17px] leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
                  {quantity > 0 ? money(refund) : ""}
                </Text>
              </View>
              <Text className="text-[15px] leading-[20px] text-muted-foreground">
                {line.returnedQuantity > 0 ? `Sold ${line.quantity}, ${line.returnedQuantity} returned before` : `Sold ${line.quantity}`}
              </Text>
              {left <= 0 ? (
                <Text className="text-[15px] leading-[20px] text-muted-foreground">All returned</Text>
              ) : (
                <View className="flex-row items-center gap-stack">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Return one less ${line.name}`}
                    disabled={quantity <= 0}
                    onPress={() => setQuantity(line, quantity - 1)}
                    className={`min-h-[48px] min-w-[48px] items-center justify-center rounded-control bg-background active:opacity-70 ${quantity <= 0 ? "opacity-40" : ""}`}
                  >
                    <SymbolView {...symbolProps("minus")} size={22} tintColor={c.foreground} />
                  </Pressable>
                  <Text accessibilityLabel={`${line.name} to return`} className="min-w-[44px] text-center text-[22px] font-bold leading-[28px]" style={{ fontVariant: ["tabular-nums"] }}>
                    {String(quantity)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Return one more ${line.name}`}
                    disabled={quantity >= left}
                    onPress={() => setQuantity(line, quantity + 1)}
                    className={`min-h-[48px] min-w-[48px] items-center justify-center rounded-control bg-background active:opacity-70 ${quantity >= left ? "opacity-40" : ""}`}
                  >
                    <SymbolView {...symbolProps("plus")} size={22} tintColor={c.foreground} />
                  </Pressable>
                  <View className="flex-1" />
                  <Button variant="tinted" disabled={quantity >= left} onPress={() => setQuantity(line, left)} className={`min-h-[48px] ${quantity >= left ? "opacity-40" : ""}`}>
                    {`All ${left}`}
                  </Button>
                </View>
              )}
            </View>
          );
        }}
        ListFooterComponent={
          sale && amounts ? (
            <View>
              <Section title="Reason">
                {RETURN_REASONS.map((item) => (
                  <ChoiceRow
                    key={item}
                    label={item}
                    selected={reason === item}
                    onPress={() => {
                      setReason(item);
                      setProblem("");
                    }}
                  />
                ))}
              </Section>
              <Section title={reason === "Other" ? "Note" : "Note (optional)"}>
                <Input
                  accessibilityLabel="Note"
                  value={note}
                  onChangeText={(text) => {
                    setNote(text);
                    setProblem("");
                  }}
                  maxLength={RETURN_NOTE_MAX}
                  className="min-h-[52px] text-[17px]"
                />
              </Section>
              <Section title="Money to give back" hint="Returned items go back into stock. Order discounts and tax are given back in proportion.">
                {amounts.refunds.map((refund) => (
                  <ReceiptRow key={refund.paymentId} label={`By ${refund.name}`} value={money(refund.amount)} />
                ))}
                <ReceiptRow label="Total to give back" value={money(amounts.total)} strong />
              </Section>
              {alert}
              <Button onPress={() => void save()} disabled={saving || noShift} className={`mt-group min-h-[52px] ${saving || noShift ? "opacity-60" : ""}`}>
                {saving ? "Saving…" : "Complete return"}
              </Button>
            </View>
          ) : undefined
        }
      />
    </KeyboardAvoidingView>
  );
}
