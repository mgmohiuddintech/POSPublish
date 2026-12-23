import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { hairline, useThemeColors } from "@/lib/theme";

/** One choice in a list (a company, a branch): the whole row is the button. */
export function PickRow({ title, picture, last, onPress }: { title: string; picture?: string | undefined; last: boolean; onPress: () => void }) {
  const c = useThemeColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} className="min-h-[72px] flex-row items-center gap-item px-margin active:bg-secondary">
      {picture ? (
        <Image
          source={{ uri: picture }}
          contentFit="contain"
          transition={200}
          style={{ width: 48, height: 48, borderRadius: 12, borderWidth: hairline, borderColor: c.border, backgroundColor: "#ffffff" }}
        />
      ) : null}
      <View
        className="min-h-[72px] flex-1 flex-row items-center gap-item"
        style={last ? undefined : { borderBottomWidth: hairline, borderBottomColor: c.border }}
      >
        <Text className="flex-1 text-[17px] font-semibold leading-[22px]">{title}</Text>
        <SymbolView {...symbolProps("chevron.right")} size={18} tintColor={c.mutedForeground} />
      </View>
    </Pressable>
  );
}
