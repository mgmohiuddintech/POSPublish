import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { ReceiptRow } from "@/components/ReceiptRow";
import { ChoiceRow, Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import { formatMoney } from "@/lib/pos/money";
import { cashAmountProblem, cashDifference, differenceLabel, handoverFixProblem, mayCollect, SHIFT_NOTE_MAX, type WaitingHandover } from "@/lib/pos/shift";
import { usePos } from "@/lib/pos/store";
import { space } from "@/lib/theme";

// Cash a cashier handed to the next cashier, still waiting for them. The next cashier opens with exactly that
// amount and cannot change it, so when the cash box holds something else an admin or manager enters the cash
// found here, with the reason.
export default function HandoversScreen() {
  const insets = useSafeAreaInsets();
  const pos = usePos();
  const toast = useToast();
  const [items, setItems] = useState<WaitingHandover[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pickedId, setPickedId] = useState("");
  const [cash, setCash] = useState("");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const { waitingHandovers } = pos;
  const load = async () => {
    setFailed(false);
    const result = await waitingHandovers();
    if (result.ok) setItems(result.handovers);
    else setFailed(true);
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!pos.user || !pos.branch || !mayCollect(pos.company?.role ?? "")) return <Redirect href="/" />;

  const money = (value: number) => formatMoney(value, pos.settings.currency);
  const time = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const picked = items?.find((item) => item.shiftId === pickedId);
  const typed = cashAmountProblem(cash) === null ? Number(cash) : null;
  const gap = (value: number) => (differenceLabel(value) === "Balanced" ? "Balanced" : `${differenceLabel(value)} ${money(Math.abs(value))}`);

  const save = async () => {
    if (busy || !picked) return;
    const bad = handoverFixProblem(cash, reason);
    if (bad) return setProblem(bad);
    setBusy(true);
    setProblem("");
    const result = await pos.correctHandover(picked.shiftId, Number(cash), reason);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      // The next cashier may have confirmed it meanwhile.
      void load();
      return;
    }
    setItems((now) => now?.map((item) => (item.shiftId === result.handover.shiftId ? result.handover : item)) ?? null);
    setPickedId("");
    setCash("");
    setReason("");
    toast.show({ message: "Amount corrected." });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <FlatList
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.group, paddingBottom: insets.bottom + space.group, gap: space.item }}
        data={items ?? []}
        keyExtractor={(item) => item.shiftId}
        ListHeaderComponent={
          <View className="gap-stack">
            <Text accessibilityRole="header" className="text-[22px] font-bold leading-[28px]">
              Cash waiting for the next cashier
            </Text>
            <Text className="text-[16px] leading-[22px] text-muted-foreground">
              When the cash box does not hold the amount handed over, enter the cash found and the reason. The next cashier opens with that amount.
            </Text>
          </View>
        }
        ListEmptyComponent={
          failed ? (
            <LoadProblem message="The cash handovers could not be loaded." onRetry={() => void load()} />
          ) : items === null ? (
            <SkeletonRows count={3} />
          ) : (
            <Text className="mt-group text-[17px] leading-[24px] text-muted-foreground">No cash is waiting for a next cashier.</Text>
          )
        }
        renderItem={({ item }) => (
          <ChoiceRow
            label={`${item.fromName || "Cashier"} → ${item.toName || "Cashier"} · ${money(item.amount)}`}
            detail={item.correctedByName === null ? time(item.closedAt) : `${item.correctedByName || "Manager"}: ${item.reason}`}
            selected={item.shiftId === pickedId}
            onPress={() => {
              setPickedId(item.shiftId === pickedId ? "" : item.shiftId);
              setCash("");
              setReason("");
              setProblem("");
            }}
          />
        )}
        ListFooterComponent={
          picked ? (
            <View>
              <Section title="Correct the amount">
                <ReceiptRow label="Counted at closing" value={money(picked.countedCash)} />
                <ReceiptRow label="Amount to hand over" value={money(picked.amount)} strong />
              </Section>
              <Section title="Cash found in the cash box">
                <Input
                  accessibilityLabel="Cash found in the cash box"
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  value={cash}
                  onChangeText={(text) => {
                    setCash(text);
                    setProblem("");
                  }}
                  className="min-h-[52px] text-[17px]"
                />
                <ReceiptRow label="Difference" value={typed === null ? "—" : gap(cashDifference(typed, picked.countedCash))} strong />
              </Section>
              <Section title="Reason for the difference">
                <Input
                  accessibilityLabel="Reason for the difference"
                  value={reason}
                  onChangeText={(text) => {
                    setReason(text);
                    setProblem("");
                  }}
                  maxLength={SHIFT_NOTE_MAX}
                  className="min-h-[52px] text-[17px]"
                />
              </Section>
              {problem ? (
                <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
                  {problem}
                </Text>
              ) : null}
              <Button onPress={save} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
                {busy ? "Saving…" : "Save correction"}
              </Button>
            </View>
          ) : undefined
        }
      />
    </KeyboardAvoidingView>
  );
}
