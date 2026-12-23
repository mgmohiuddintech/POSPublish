import { Image } from "expo-image";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { formatMoney, offerBadgeFor } from "@/lib/pos/money";
import { usePictures } from "@/lib/pos/picture-store";
import { shownPicture } from "@/lib/pos/pictures";
import { pictureUri } from "@/lib/pos/till";
import { usePos } from "@/lib/pos/store";
import { space } from "@/lib/theme";

export default function ItemScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pos = usePos();
  const { saved } = usePictures();
  const product = pos.products.find((item) => item.id === id);
  if (!product) return <Redirect href="/" />;
  const uri = shownPicture(saved, pictureUri(product.photo));
  const badge = offerBadgeFor(product, pos.promotions);
  return (
    <ScrollView className="bg-background" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: insets.bottom + space.group }}>
      <Stack.Screen options={{ title: product.category }} />
      {uri ? <Image source={{ uri }} contentFit="cover" transition={200} style={{ width: "100%", aspectRatio: 4 / 3 }} accessibilityLabel={product.name} /> : null}
      <View style={[readable, { paddingHorizontal: space.margin, paddingTop: space.inset }]}>
        <Text className="text-[28px] font-bold leading-[34px]">{product.name}</Text>
        <Text className="mt-inline text-[17px] font-semibold leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>
          {formatMoney(product.price, pos.settings.currency)}
          {badge ? `  ·  ${badge}` : ""}
        </Text>
        {product.description ? <Text className="mt-inset text-[17px] leading-[24px]">{product.description}</Text> : null}
        {product.ingredients.length ? (
          <View className="mt-group">
            <Text className="mb-stack text-[15px] font-semibold leading-[20px] text-muted-foreground">Made with</Text>
            {product.ingredients.map((ingredient) => (
              <Text key={ingredient} className="text-[17px] leading-[26px]">
                {ingredient}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}
