import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { readable, useOrderBeside } from "@/lib/layout";
import { formatMoney } from "@/lib/pos/money";
import { customerLabel, usePos } from "@/lib/pos/store";
import { hairline, space, useThemeColors } from "@/lib/theme";

const digits = (value: string) => value.replace(/\D/g, "");

export default function HeldScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const toast = useToast();
  const pos = usePos();
  const [search, setSearch] = useState("");
  const [resuming, setResuming] = useState<string | null>(null);
  const orderBeside = useOrderBeside() > 0;
  if (!pos.branch) return <Redirect href="/" />;

  const q = search.trim().toLowerCase();
  const shown = pos.heldOrders.filter(
    (order) =>
      !q ||
      order.reference.toLowerCase().includes(q) ||
      customerLabel(order.customer).toLowerCase().includes(q) ||
      (digits(q).length > 0 && digits(order.customer.mobile).includes(digits(q))),
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <FlatList
        className="bg-background"
        data={shown}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingBottom: insets.bottom + space.group }}
        ListHeaderComponent={
          pos.heldOrders.length > 0 ? (
            <View className="px-margin pb-stack pt-stack">
              <Input accessibilityLabel="Search held orders" placeholder="Search by name, mobile or number" value={search} onChangeText={setSearch} autoCorrect={false} className="text-[17px]" />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <Text className="px-margin pt-group text-center text-[17px] leading-[22px] text-muted-foreground">
            {pos.heldOrders.length === 0 ? "Orders you hold at this branch wait here until you resume them." : "No held order matches."}
          </Text>
        }
        renderItem={({ item, index }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Resume ${item.reference}, ${customerLabel(item.customer)}`}
            disabled={resuming !== null}
            onPress={async () => {
              setResuming(item.id);
              const result = await pos.resume(item.id);
              setResuming(null);
              if (!result.ok) {
                toast.show({ message: result.problem });
                return;
              }
              // On a wide screen the resumed order is already open beside the menu.
              if (orderBeside) router.back();
              else router.replace("/order");
            }}
            className="px-margin active:bg-secondary"
            style={{ opacity: resuming === item.id ? 0.5 : 1 }}
          >
            <View className="min-h-[64px] flex-row items-center gap-item py-stack" style={index === shown.length - 1 ? undefined : { borderBottomWidth: hairline, borderBottomColor: c.border }}>
              <View className="flex-1">
                <Text className="text-[17px] font-semibold leading-[22px]">{customerLabel(item.customer)}</Text>
                <Text className="text-[15px] leading-[20px] text-muted-foreground">
                  {item.reference}, {item.customer.takeaway ? "Takeaway" : (item.customer.table ?? `${item.lines.length} items`)}
                </Text>
              </View>
              <Text className="text-[17px] font-semibold leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
                {formatMoney(item.total, pos.settings.currency)}
              </Text>
            </View>
          </Pressable>
        )}
      />
    </KeyboardAvoidingView>
  );
}
