import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { space } from "@/lib/theme";

/** Rows in the shape of a list, shown while it is on its way. */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <View accessibilityLabel="Loading" className="gap-inset px-margin pt-inset">
      {Array.from({ length: count }, (_, index) => (
        <View key={index} className="gap-stack">
          <View className="h-[18px] w-3/5 rounded-control bg-muted" />
          <View className="h-[14px] w-2/5 rounded-control bg-muted" />
        </View>
      ))}
    </View>
  );
}

/** Tiles in the shape of the menu, shown while it is on its way. */
export function SkeletonTiles({ width, columns }: { width: number; columns: number }) {
  return (
    <View accessibilityLabel="Loading" className="flex-row flex-wrap px-inset pt-inset" style={{ gap: space.item }}>
      {Array.from({ length: columns * 3 }, (_, index) => (
        <View key={index} style={{ width }} className="gap-stack">
          <View className="rounded-control bg-muted" style={{ width, height: width * 0.78 }} />
          <View className="h-[16px] w-4/5 rounded-control bg-muted" />
        </View>
      ))}
    </View>
  );
}

/** What could not be loaded, in plain words, with a way to try again. */
export function LoadProblem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View className="items-center gap-inset px-margin pt-group">
      <Text accessibilityRole="alert" className="text-center text-[17px] leading-[22px] text-muted-foreground">
        {message}
      </Text>
      <Button variant="tinted" onPress={onRetry} className="min-h-[48px]">
        Try again
      </Button>
    </View>
  );
}
