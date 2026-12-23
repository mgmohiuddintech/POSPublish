import { Redirect, useRouter } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ChoiceRow, Section } from "@/components/Section";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { discountText, formatMoney, offerBadge } from "@/lib/pos/money";
import { usePos } from "@/lib/pos/store";
import type { Promotion } from "@/lib/pos/types";
import { space } from "@/lib/theme";

function offerLine(promotion: Promotion, currency: string): string {
  const rule = promotion.rule;
  if (rule.kind === "amount_off_order") return `${formatMoney(rule.amount, currency)} off orders of ${formatMoney(rule.minOrder, currency)} or more`;
  return offerBadge(rule) ?? "";
}

// Discounts are ready-made buttons: nobody types a percentage or an amount here.
export default function DiscountsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pos = usePos();
  if (!pos.branch) return <Redirect href="/" />;
  const picked = pos.order.discount?.id;
  const offers = pos.promotions.filter((promotion) => promotion.active);
  return (
    <ScrollView
      className="bg-background"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingBottom: insets.bottom + space.group }}
    >
      <Section title="Order discount">
        {pos.discountOptions.map((option) => (
          <ChoiceRow
            key={option.id}
            label={option.name}
            detail={discountText(option, pos.settings.currency)}
            selected={picked === option.id}
            onPress={() => {
              pos.setDiscount(picked === option.id ? null : option);
              router.back();
            }}
          />
        ))}
      </Section>
      <Section title="Offers" hint="Offers come off by themselves when the order has their items.">
        {offers.length === 0 ? <Text className="text-[17px] leading-[22px] text-muted-foreground">No offers are running.</Text> : null}
        {offers.map((promotion) => (
          <View key={promotion.id} className="flex-row items-baseline gap-item">
            <Text className="flex-1 text-[17px] leading-[22px]">{promotion.name}</Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">{offerLine(promotion, pos.settings.currency)}</Text>
          </View>
        ))}
      </Section>
    </ScrollView>
  );
}
