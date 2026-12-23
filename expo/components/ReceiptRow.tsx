import { View } from "react-native";

import { Text } from "@/components/ui/Text";

/** One line of the receipt: a label on the left, its amount on the right, on one baseline. */
export function ReceiptRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const size = strong ? "text-[22px] leading-[28px] font-bold" : "text-[17px] leading-[22px]";
  return (
    <View className="flex-row items-baseline justify-between gap-item">
      <Text className={`flex-1 ${size} ${strong ? "" : "text-muted-foreground"}`}>{label}</Text>
      <Text className={size} style={{ fontVariant: ["tabular-nums"] }}>
        {value}
      </Text>
    </View>
  );
}

/** Total, each discount, Tax, then Net Total: the order of the website's order panel and receipt. */
export function TotalsBlock(props: { subtotal: number; discounts: { name: string; amount: number }[]; tax: number; taxPercent: number; total: number; currency: string }) {
  const money = (value: number) => `${props.currency} ${value.toFixed(2)}`;
  return (
    <View className="gap-stack">
      <ReceiptRow label="Total" value={money(props.subtotal)} />
      {props.discounts.map((discount) => (
        <ReceiptRow key={discount.name} label={discount.name} value={`- ${money(discount.amount)}`} />
      ))}
      {props.taxPercent > 0 ? <ReceiptRow label={`Tax ${props.taxPercent}%`} value={money(props.tax)} /> : null}
      <ReceiptRow label="Net Total" value={money(props.total)} strong />
    </View>
  );
}
