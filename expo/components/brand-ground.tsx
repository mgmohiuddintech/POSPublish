import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import Svg, { ClipPath, Defs, G, Path, Polygon } from "react-native-svg";

import { Image } from "expo-image";

import { useBrand } from "@/lib/brand";
import { logoFor } from "@/lib/pos/app-theme";
import { useThemeColors } from "@/lib/theme";

/** The theme's brand ground, from its shade colour to its primary colour, with its soft circles; sits edge to edge behind a screen's content. */
export function BrandGround() {
  const colors = useThemeColors();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      <LinearGradient
        colors={[colors.brandStart, colors.brandEnd]}
        start={{ x: 0, y: 0.2 }}
        end={{ x: 1, y: 0.8 }}
        style={StyleSheet.absoluteFill}
      />
      <View className="absolute -right-[90px] -top-[70px] h-[280px] w-[280px] rounded-full bg-white/10 dark:bg-white/10" />
      <View className="absolute -bottom-[130px] -left-[150px] h-[400px] w-[400px] rounded-full bg-white/10 dark:bg-white/10" />
      <View className="absolute bottom-[90px] right-[24px] h-[120px] w-[120px] rounded-full bg-white/10 dark:bg-white/10" />
    </View>
  );
}

/** The same run of the theme's two colours without the circles, for the bar at the top of the inside screens. */
export function BrandHeaderGround() {
  const colors = useThemeColors();
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[colors.brandStart, colors.brandEnd]}
      start={{ x: 0, y: 0.5 }}
      end={{ x: 1, y: 0.5 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

/**
 * The system's logo: the picture the system admin chose, drawn as it is with no box behind it (the user asked), or else
 * the Beanz "B" with its diagonal cut, drawn in the colour that sits on the brand ground unless `color` says otherwise.
 * `on` is the background it sits on, the theme's colours when left out: a dark one shows the light colour logo, a
 * light one the dark colour logo. `logo` replaces the saved picture, for a preview.
 */
export function BrandMark({ size = 72, logo, color, on }: { size?: number; logo?: string | null; color?: string | undefined; on?: "dark" | "light" | undefined }) {
  const colors = useThemeColors();
  const brand = useBrand();
  const picture = logo === undefined ? logoFor(brand, on ?? (colors.onBrand === "#ffffff" ? "dark" : "light")) : logo;
  if (picture) {
    return (
      <View style={{ width: size + 16, height: size + 16 }}>
        <Image source={{ uri: picture }} contentFit="contain" accessibilityLabel={`${brand.name} logo`} style={{ flex: 1 }} />
      </View>
    );
  }
  return (
    <Svg width={(size * 68) / 88} height={size} viewBox="0 0 68 88">
      <Defs>
        <ClipPath id="beanz-cut">
          <Polygon points="0,0 68,0 68,34 0,60" />
          <Polygon points="0,67 68,41 68,88 0,88" />
        </ClipPath>
      </Defs>
      <G clipPath="url(#beanz-cut)">
        <Path
          d="M0 0H40C57 0 66 11 66 24C66 33 61 40 54 43C62 46 68 54 68 64C68 78 58 88 42 88H0Z"
          fill={color ?? colors.onBrand}
        />
      </G>
    </Svg>
  );
}
