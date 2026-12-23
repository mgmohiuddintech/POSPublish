import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ReceiptRow } from "@/components/ReceiptRow";
import { Chip, Section } from "@/components/Section";
import { SegmentedControl } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import { parseAmount } from "@/lib/pos/money";
import { STOCK_OUT_REASONS } from "@/lib/pos/till";
import { usePos } from "@/lib/pos/store";
import { space } from "@/lib/theme";

export default function StockItemScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pos = usePos();
  const [type, setType] = useState<"stock_in" | "stock_out">("stock_in");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const product = pos.products.find((item) => item.id === id);
  if (!product || product.stock === null || !pos.isAdmin) return <Redirect href="/" />;

  const unit = product.stockIn.unit;
  const perUnit = product.stockIn.stockPerUnit;
  const amount = parseAmount(quantity);
  const adds = amount ? Math.floor(amount * perUnit + 1e-9) : 0;

  const save = async () => {
    if (busy) return;
    setBusy(true);
    const result = await pos.changeStock({ productId: product.id, type, quantity: amount, reason, note });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    toast.show({ message: type === "stock_in" ? `${adds} added to ${product.name}` : `${amount} removed from ${product.name}` });
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <Stack.Screen options={{ title: product.name }} />
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.stack, paddingBottom: insets.bottom + space.group }}
      >
        <ReceiptRow label="In stock now" value={String(product.stock)} strong />
        <View className="mt-inset">
          <SegmentedControl
            options={[
              { label: "Stock In", value: "stock_in" },
              { label: "Stock Out", value: "stock_out" },
            ]}
            value={type}
            onChange={(next) => {
              setType(next);
              setProblem("");
            }}
          />
        </View>
        <Section title={type === "stock_in" ? `Amount made (${unit})` : "Quantity to remove"} hint={type === "stock_in" && perUnit !== 1 ? `1 ${unit} adds ${perUnit} to stock.` : undefined}>
          <Input
            accessibilityLabel="Quantity"
            placeholder="0"
            value={quantity}
            onChangeText={(text) => {
              setQuantity(text);
              setProblem("");
            }}
            keyboardType="decimal-pad"
            className="min-h-[52px] text-[17px]"
          />
          {type === "stock_in" && adds > 0 ? <ReceiptRow label="Adds to stock" value={`+ ${adds}`} /> : null}
        </Section>
        {type === "stock_out" ? (
          <Section title="Reason">
            <View className="flex-row flex-wrap gap-stack">
              {STOCK_OUT_REASONS.map((item) => (
                <Chip
                  key={item}
                  label={item}
                  selected={reason === item}
                  onPress={() => {
                    setReason(item);
                    setProblem("");
                  }}
                />
              ))}
            </View>
            <Input accessibilityLabel="Note" placeholder={reason === "Other" ? "What happened" : "Note (optional)"} value={note} onChangeText={setNote} className="min-h-[52px] text-[17px]" />
          </Section>
        ) : null}
        {problem ? (
          <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
            {problem}
          </Text>
        ) : null}
        <Button onPress={save} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
          {busy ? "Saving…" : type === "stock_in" ? "Add stock" : "Remove stock"}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
