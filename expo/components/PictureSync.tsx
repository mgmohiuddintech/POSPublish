import { useState } from "react";
import { View } from "react-native";

import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/native";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { pictures, usePictures } from "@/lib/pos/picture-store";
import { everyText, parseAmount, type SyncUnit } from "@/lib/pos/pictures";

const UNITS: { label: string; value: SyncUnit }[] = [
  { label: "Hours", value: "hours" },
  { label: "Minutes", value: "minutes" },
];

/** How often this device syncs the menu pictures by itself. Kept on the device, like its printers. */
export function PictureSync() {
  const { every, lastSync, running, done, total } = usePictures();
  const [amount, setAmount] = useState(String(every.amount));
  const value = parseAmount(amount);
  const last = lastSync === null ? "Not synced on this device yet." : `Last synced ${new Date(lastSync).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}.`;
  return (
    <Section title="Picture sync" hint="Menu pictures are saved on this device. To sync by hand, use the Sync button at the top of the till.">
      <View className="flex-row items-center gap-item">
        <Text className="flex-1 text-[17px] leading-[22px]">Sync every</Text>
        <Input
          accessibilityLabel="Sync every"
          value={amount}
          onChangeText={(text) => {
            setAmount(text);
            const next = parseAmount(text);
            if (next !== null) void pictures.setEvery({ amount: next, unit: every.unit });
          }}
          keyboardType="number-pad"
          className="min-w-[96px] text-right text-[17px]"
        />
      </View>
      <SegmentedControl options={UNITS} value={every.unit} onChange={(unit) => void pictures.setEvery({ amount: value ?? every.amount, unit })} />
      {value === null ? (
        <Text accessibilityRole="alert" className="text-[15px] leading-[20px] text-destructive">
          Enter a whole number from 1 to 999.
        </Text>
      ) : (
        <Text className="text-[15px] leading-[20px] text-muted-foreground">
          {running ? `Syncing pictures: ${done} of ${total}.` : `Pictures sync every ${everyText(every)} while the till is open. ${last}`}
        </Text>
      )}
    </Section>
  );
}
