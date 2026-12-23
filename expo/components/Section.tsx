import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** A titled group of rows on the screen's ground. */
export function Section({ title, hint, children }: { title: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <View className="mt-group">
      <Text className="mb-item text-[15px] font-semibold leading-[20px] text-muted-foreground">{title}</Text>
      <View className="gap-item">{children}</View>
      {hint ? <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">{hint}</Text> : null}
    </View>
  );
}

/** A choice among a few: the whole row is the button and the picked one carries the tick. */
export function ChoiceRow({ label, detail, selected, onPress }: { label: string; detail?: string | undefined; selected: boolean; onPress: () => void }) {
  const c = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      onPress={onPress}
      className={`min-h-[52px] flex-row items-center gap-item rounded-control px-inset py-stack active:opacity-80 ${selected ? "bg-primary/15" : "bg-secondary"}`}
    >
      <View className="flex-1">
        <Text className="text-[17px] font-semibold leading-[22px]">{label}</Text>
        {detail ? <Text className="text-[15px] leading-[20px] text-muted-foreground">{detail}</Text> : null}
      </View>
      {selected ? <SymbolView {...symbolProps("checkmark")} size={20} tintColor={c.primary} /> : null}
    </Pressable>
  );
}

/** A small pill button for filters and quick values. */
export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      className={`min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-4 active:opacity-80 ${selected ? "bg-primary" : "bg-secondary"}`}
    >
      <Text className={`text-[15px] font-semibold ${selected ? "text-primary-foreground" : "text-foreground"}`}>{label}</Text>
    </Pressable>
  );
}
