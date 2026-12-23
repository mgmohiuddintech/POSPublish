import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { usePos } from "@/lib/pos/store";
import { hairline, space, useThemeColors } from "@/lib/theme";

// Stock is the company admin's: pick an item to add what was made or remove what was lost.
export default function StockScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const pos = usePos();
  const [search, setSearch] = useState("");
  if (!pos.user || !pos.branch || !pos.isAdmin) return <Redirect href="/" />;
  const words = search.trim().toLowerCase();
  // Only items whose stock is counted can be added to or removed from.
  const counted = pos.products.filter((product) => product.stock !== null);
  const shown = counted.filter((product) => !words || product.name.toLowerCase().includes(words) || product.nameAr.includes(words));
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
          <View className="gap-stack px-margin pb-stack pt-stack">
            <Text className="text-[15px] leading-[20px] text-muted-foreground">{pos.branch.name}</Text>
            <Input accessibilityLabel="Search items" placeholder="Search items" value={search} onChangeText={setSearch} autoCorrect={false} className="text-[17px]" />
          </View>
        }
        ListEmptyComponent={
          <Text className="px-margin pt-group text-center text-[17px] leading-[22px] text-muted-foreground">
            {counted.length === 0 ? "No item at this company has its stock counted. Switch it on for an item in Menu on the BeanzPOS website." : "No items match."}
          </Text>
        }
        renderItem={({ item, index }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${item.stock} in stock`}
            onPress={() => router.push({ pathname: "/stock-item", params: { id: item.id } })}
            className="px-margin active:bg-secondary"
          >
            <View className="min-h-[56px] flex-row items-center gap-item py-stack" style={index === shown.length - 1 ? undefined : { borderBottomWidth: hairline, borderBottomColor: c.border }}>
              <View className="flex-1">
                <Text className="text-[17px] font-semibold leading-[22px]">{item.name}</Text>
                <Text className="text-[15px] leading-[20px] text-muted-foreground">{item.category}</Text>
              </View>
              <Text className={`text-[17px] font-semibold leading-[22px] ${(item.stock ?? 0) <= 0 ? "text-destructive" : ""}`} style={{ fontVariant: ["tabular-nums"] }}>
                {item.stock}
              </Text>
            </View>
          </Pressable>
        )}
      />
    </KeyboardAvoidingView>
  );
}
