import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable } from "react-native";

import { AnchoredMenu } from "@/components/native/AnchoredMenu";
import { Text } from "@/components/ui/Text";
import { arabic, useLanguage } from "@/lib/i18n";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** A field that shows the picked choice and opens the list of choices when tapped. */
export function Dropdown({ label, value, options }: { label: string; value: string; options: { label: string; onPress: () => void }[] }) {
  const c = useThemeColors();
  const [open, setOpen] = useState(false);
  // The list draws its own labels, so it is given them in the app's language.
  const said = useLanguage() === "ar";
  const shown = said ? options.map((option) => ({ ...option, label: arabic(option.label) })) : options;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      onPress={() => setOpen(true)}
      className="min-h-[48px] flex-row items-center gap-item rounded-control border border-border bg-background px-inset active:opacity-80"
    >
      <Text numberOfLines={1} className="flex-1 text-[17px] leading-[22px]">
        {value}
      </Text>
      <SymbolView {...symbolProps("chevron.down")} size={18} tintColor={c.mutedForeground} />
      <AnchoredMenu open={open} onClose={() => setOpen(false)} items={shown} />
    </Pressable>
  );
}
