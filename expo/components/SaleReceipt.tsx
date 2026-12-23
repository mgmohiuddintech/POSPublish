import { View } from "react-native";

import { ReceiptRow, TotalsBlock } from "@/components/ReceiptRow";
import { Text } from "@/components/ui/Text";
import { formatMoney } from "@/lib/pos/money";
import { customerLabel } from "@/lib/pos/store";
import { paymentLabel } from "@/lib/pos/till";
import type { Sale } from "@/lib/pos/types";
import { hairline, useThemeColors } from "@/lib/theme";

/** A saved sale set out as its receipt: items, totals, then how it was paid. */
export function SaleReceipt({ sale }: { sale: Sale }) {
  const c = useThemeColors();
  const money = (value: number) => formatMoney(value, sale.currency);
  return (
    <View>
      <Text className="text-center text-[15px] leading-[20px] text-muted-foreground">
        {[customerLabel({ name: sale.customerName }), sale.customerMobile, sale.service].filter(Boolean).join(", ")}
      </Text>
      <View className="mt-inset gap-stack py-inset" style={{ borderTopWidth: hairline, borderBottomWidth: hairline, borderColor: c.border }}>
        {sale.lines.map((line) => (
          <View key={line.id} className="flex-row items-baseline gap-item">
            <Text className="w-[28px] text-[17px] leading-[22px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {line.quantity}
            </Text>
            <Text className="flex-1 text-[17px] leading-[22px]">{line.name}</Text>
            <Text className="text-[17px] leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
              {money(line.unitPrice * line.quantity)}
            </Text>
          </View>
        ))}
      </View>
      <View className="mt-inset gap-stack">
        <TotalsBlock subtotal={sale.subtotal} discounts={sale.discounts} tax={sale.tax} taxPercent={sale.taxPercent} total={sale.total} currency={sale.currency} />
        {sale.payments.map((payment, index) => (
          <View key={index} className="gap-stack">
            <ReceiptRow label={paymentLabel(payment)} value={money(payment.tendered)} />
            {payment.method === "cash" ? <ReceiptRow label="Change" value={money(payment.change)} /> : null}
            {payment.reference ? <ReceiptRow label="Reference" value={payment.reference} /> : null}
          </View>
        ))}
      </View>
    </View>
  );
}
