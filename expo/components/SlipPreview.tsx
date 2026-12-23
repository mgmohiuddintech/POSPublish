import { Image, Platform, Text, View } from "react-native";

import { blockLines, paperColumns, pictureLine, type Paper } from "@/lib/pos/escpos";
import type { PrintBlock } from "@/lib/pos/receipt";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

/**
 * The printout drawn as it will print: the same lines the printer gets, on a strip of white paper. It is always
 * laid out left to right and in the printout's own words, whatever language the app is in.
 */
export function SlipPreview({ blocks, paper }: { blocks: PrintBlock[]; paper: Paper }) {
  const columns = paperColumns(paper);
  // Small enough that a full line of the paper fits a phone's width.
  const size = paper === 58 ? 13 : 10;
  return (
    <View accessibilityLabel="Print preview" className="items-center" style={{ direction: "ltr" }}>
      <View className="rounded-control border border-border bg-white px-3 py-4 dark:bg-white">
        {blocks.map((block, index) => {
          if (block.kind === "feed") return null;
          if (block.kind === "logo") {
            return (
              <View key={index} className="mb-1 items-center">
                <Image source={{ uri: block.uri }} accessibilityLabel="Logo" resizeMode="contain" style={{ width: 96, height: 56 }} />
              </View>
            );
          }
          if (block.kind === "qr") {
            return (
              <View key={index} className="my-2 items-center">
                <View className="h-[88px] w-[88px] items-center justify-center border-2 border-black dark:border-black">
                  <Text className="text-[13px] font-semibold leading-[18px] text-black dark:text-black">QR code</Text>
                </View>
              </View>
            );
          }
          const centered = block.kind === "text" && block.align === "center";
          const bold = (block.kind === "text" || block.kind === "row") && Boolean(block.bold);
          const large = block.kind === "text" && Boolean(block.large);
          const type = { fontFamily: MONO, fontSize: large ? size + 4 : size, lineHeight: (large ? size + 4 : size) * 1.35, fontWeight: bold ? ("700" as const) : ("400" as const) };
          // A line with Arabic prints as a picture the width of the paper: its label at the left, its value at the right.
          const drawn = pictureLine(block);
          if (drawn) {
            return (
              <View key={index} className="flex-row gap-2" style={{ width: columns * size * 0.6 }}>
                <Text className="flex-1 text-black dark:text-black" style={{ ...type, textAlign: drawn.center ? "center" : "left", writingDirection: "ltr" }}>
                  {drawn.left}
                </Text>
                {drawn.right ? (
                  <Text className="text-black dark:text-black" style={type}>
                    {drawn.right}
                  </Text>
                ) : null}
              </View>
            );
          }
          return blockLines(block, columns).map((line, row) => (
            <Text key={`${index}-${row}`} className="text-black dark:text-black" style={{ ...type, textAlign: centered ? "center" : "left" }}>
              {/* A line of only spaces still takes its height, and spaces are kept so amounts stay at the right. */}
              {line.replace(/ /g, "\u00a0") || "\u00a0"}
            </Text>
          ));
        })}
      </View>
    </View>
  );
}
