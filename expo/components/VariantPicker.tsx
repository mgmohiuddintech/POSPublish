import { Image } from "expo-image";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { formatMoney } from "@/lib/pos/money";
import type { Product } from "@/lib/pos/types";
import { choiceLabel, type MenuTile } from "@/lib/pos/variants";
import { space } from "@/lib/theme";

type Props = {
  /** The tapped item with its choices; null keeps the list closed. */
  tile: MenuTile<Product> | null;
  currency: string;
  sellNegativeStock: boolean;
  stockLeft: (product: Product) => number | null;
  canAdd: (product: Product) => boolean;
  inOrder: (product: Product) => number;
  /** The choice's own photo, when it has one. */
  picture: (product: Product) => string | undefined;
  onPick: (product: Product) => void;
  onClose: () => void;
};

/** The choices of one item, such as M and L: a tap on one adds it to the order. */
export function VariantPicker({ tile, currency, sellNegativeStock, stockLeft, canAdd, inOrder, picture, onPick, onClose }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={tile !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-foreground/40" style={{ paddingTop: insets.top + space.margin, paddingBottom: insets.bottom + space.margin, paddingHorizontal: space.margin }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }} />
        {tile ? (
          <View className="w-full rounded-card bg-background p-margin" style={{ maxWidth: 440, maxHeight: "100%" }}>
            <Text accessibilityRole="header" className="text-[22px] font-bold leading-[28px]">
              {tile.name}
            </Text>
            <Text className="mb-item text-[15px] leading-[20px] text-muted-foreground">Choose one</Text>
            <ScrollView contentContainerStyle={{ gap: space.item }}>
              {tile.choices.map((choice) => {
                const blocked = !canAdd(choice);
                const left = stockLeft(choice);
                const count = inOrder(choice);
                const price = formatMoney(choice.price, currency);
                const label = choiceLabel(choice);
                const uri = picture(choice);
                return (
                  <Pressable
                    key={choice.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${label}, ${price}${blocked ? ", no stock left" : ""}`}
                    accessibilityState={{ disabled: blocked }}
                    disabled={blocked}
                    onPress={() => onPick(choice)}
                    className="min-h-[60px] flex-row items-center gap-item rounded-control bg-secondary px-inset py-stack active:opacity-80"
                    style={{ opacity: blocked ? 0.45 : 1 }}
                  >
                    {uri ? <Image source={{ uri }} contentFit="cover" transition={200} style={{ width: 56, height: 56, borderRadius: 10 }} /> : null}
                    <View className="flex-1">
                      <Text className="text-[18px] font-semibold leading-[24px]">{label}</Text>
                      {left === null ? null : (
                        <Text className="text-[13px] leading-[18px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {left <= 0 && !sellNegativeStock ? "No stock" : `${left} left`}
                        </Text>
                      )}
                    </View>
                    {count > 0 ? (
                      <View className="min-w-[28px] items-center justify-center rounded-full bg-primary px-2" style={{ height: 28 }}>
                        <Text className="text-[15px] font-bold text-primary-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {count}
                        </Text>
                      </View>
                    ) : null}
                    <Text className="text-[18px] font-bold leading-[24px]" style={{ fontVariant: ["tabular-nums"] }}>
                      {price}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Button variant="tinted" className="mt-group min-h-[52px]" onPress={onClose}>
              Cancel
            </Button>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
