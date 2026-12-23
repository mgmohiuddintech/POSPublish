import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { useMemo } from "react";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

import { useBrand } from "./brand";
import { brandColors } from "./pos/app-theme";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// Hex mirror of the RGB channels in global.css — change a token in both places. The primary and brand colours
// here are the built-in Black and Orange; the system admin's theme replaces them (`brandColors`).
export const palette = {
  light: {
    background: "#ffffff",
    foreground: "#0f1b33",
    card: "#f4f5f8",
    cardForeground: "#0f1b33",
    primary: "#e8590c",
    primaryForeground: "#ffffff",
    secondary: "#eceef2",
    secondaryForeground: "#0f1b33",
    muted: "#eceef2",
    mutedForeground: "#56607a",
    destructive: "#b3261e",
    destructiveForeground: "#ffffff",
    border: "#e3e6ec",
    input: "#eceef2",
    brandStart: "#111111",
    brandEnd: "#e8590c",
    onBrand: "#ffffff",
    brandInk: "#111111",
    paper: "#ffffff",
    onPaper: "#0f1b33",
    paperLine: "#8a93a6",
    paperButton: "#e8590c",
    paperButtonInk: "#ffffff",
  },
  dark: {
    background: "#0b1220",
    foreground: "#f3f5fa",
    card: "#151d2e",
    cardForeground: "#f3f5fa",
    primary: "#e8590c",
    primaryForeground: "#ffffff",
    secondary: "#1f2a40",
    secondaryForeground: "#f3f5fa",
    muted: "#1f2a40",
    mutedForeground: "#a3acc2",
    destructive: "#ff6b61",
    destructiveForeground: "#1a0506",
    border: "#2a3550",
    input: "#1f2a40",
    brandStart: "#111111",
    brandEnd: "#e8590c",
    onBrand: "#ffffff",
    brandInk: "#111111",
    paper: "#ffffff",
    onPaper: "#0f1b33",
    paperLine: "#8a93a6",
    paperButton: "#e8590c",
    paperButtonInk: "#ffffff",
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = { [K in keyof (typeof palette)["light"]]: string };

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  const scheme = useAppColorScheme();
  const brand = useBrand();
  return useMemo(() => ({ ...palette[scheme], ...brandColors(brand, scheme) }), [scheme, brand]);
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(colors: ThemeColors, base: Theme): Theme {
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export function useNavigationTheme(): Theme {
  const scheme = useAppColorScheme();
  const colors = useThemeColors();
  return useMemo(() => navigationTheme(colors, scheme === "dark" ? DarkTheme : DefaultTheme), [colors, scheme]);
}
