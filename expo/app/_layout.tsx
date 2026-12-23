// Gesture handler must load before navigation modules (Expo Router requirement).
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "../global.css";
import Constants from "expo-constants";
import { Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { colorScheme, vars } from "nativewind";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { BottomBar } from "../components/BottomBar";
import { BrandHeaderGround } from "../components/brand-ground";
import { CustomerScreen } from "../components/CustomerScreen";
import { DirectPrint } from "../components/DirectPrint";
import { LovableApiGate } from "../components/lovable-api-gate";
import { LovablePreviewErrorReporter } from "../components/lovable-preview-error-reporter";
import { isEmbeddedWeb, LovablePreviewSafeArea } from "../components/lovable-preview-safe-area";
import { LovablePreviewTextSelection } from "../components/lovable-preview-text-selection";
import { LovableSimulatorGuard } from "../components/lovable-simulator-guard";
import { platformStackOptions } from "../components/native/stackOptions";
import { OSBridge } from "../components/os/OSBridge";
import { ExpandHost } from "../components/ui/ExpandCard";
import { ReduceMotionSync, useEntranceReady } from "../lib/motion";
import { currentAppearance } from "../lib/appearance";
import { refreshBrand } from "../lib/brand";
import { channels } from "../lib/pos/app-theme";
import { tr, useLanguage } from "../lib/i18n";
import { PosProvider } from "../lib/pos/store";
import { useAppColorScheme, useNavigationTheme, useThemeColors } from "../lib/theme";
import { ToastHost } from "../components/ui/Toast";

// Only Quick view has a document; the phone's type check has no DOM types.
declare const document: {
  documentElement: { classList: { toggle(token: string, force?: boolean): void }; style: { setProperty(name: string, value: string): void } };
};

const userInterfaceStyle = Constants.expoConfig?.userInterfaceStyle ?? "light";

// A screen opened directly by a reload gets the home screen under it, so back works.
// Resolved from existing routes: an anchor naming a missing route throws on launch.
const homeRoutes =
  __DEV__ && isEmbeddedWeb
    ? require.context("./", true, /^\.\/(?:(?:\([^/]+\)\/)?index|\([^/]+\)\/_layout)\.[jt]sx?$/)
    : null;

/** Returns the route name of the app's home screen, or undefined when there is no single one. */
function findHomeRoute(routeFiles: string[]): string | undefined {
  const groups = routeFiles
    .filter((file) => /\/index\.[jt]sx?$/.test(file))
    .map((file) => /^\.\/(\([^/]+\))\//.exec(file)?.[1]);
  if (groups.includes(undefined)) return "index";
  if (groups.length !== 1) return undefined;
  // A group without its own _layout names its home route "(group)/index".
  const group = groups[0];
  // Expo Router splits an array group such as "(home,search)" into routes named per member.
  if (group?.includes(",")) return undefined;
  return routeFiles.some((file) => file.startsWith(`./${group}/_layout.`))
    ? group
    : `${group}/index`;
}

export const unstable_settings = {
  get anchor() {
    return homeRoutes ? findHomeRoute(homeRoutes.keys()) : undefined;
  },
};

export default function RootLayout() {
  const scheme = useAppColorScheme();
  const colors = useThemeColors();
  const navigationTheme = useNavigationTheme();
  const entranceReady = useEntranceReady();
  // The system admin's colours, as the tokens the screens' classes read.
  const tokens = useMemo(
    () => ({ "--primary": channels(colors.primary), "--primary-foreground": channels(colors.primaryForeground) }),
    [colors.primary, colors.primaryForeground],
  );

  // The look every till shares is asked for once, when the app opens.
  useEffect(() => {
    void refreshBrand();
  }, []);

  useLayoutEffect(() => {
    // Menus and sheets on the web are drawn outside the app's root, so the page itself carries the colours too.
    if (Platform.OS !== "web") return;
    for (const [name, value] of Object.entries(tokens)) document.documentElement.style.setProperty(name, value);
  }, [tokens]);
  // Arabic runs right to left, and the screens' titles follow the language.
  const language = useLanguage();

  useLayoutEffect(() => {
    // Native applies app.json's userInterfaceStyle itself; on web nothing reads it, so seed NativeWind's store.
    if (Platform.OS !== "web") return;
    // A choice made in Settings on this device wins over the app's default.
    if (currentAppearance() !== "system") return;
    colorScheme.set(userInterfaceStyle === "automatic" ? "system" : userInterfaceStyle);
  }, []);

  useLayoutEffect(() => {
    // NativeWind's web store follows the OS while unpinned but only toggles <html>'s `dark` class from set().
    if (Platform.OS !== "web") return;
    document.documentElement.classList.toggle("dark", scheme === "dark");
  }, [scheme]);

  // A few milliseconds on Android and web, while storage answers which screens have had their entrance.
  if (!entranceReady) return null;

  return (
    // Native gesture components need this root, and Expo Router does not provide it.
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* On a phone only a styled View hands these colours down to the screens' classes; the gesture root does not. */}
      <View className="flex-1" style={vars(tokens)}>
      <SafeAreaProvider>
        <LovablePreviewErrorReporter>
          <LovablePreviewSafeArea>
            <LovableSimulatorGuard>
              <ThemeProvider value={navigationTheme}>
                <LovablePreviewTextSelection />
                <ReduceMotionSync />
                <OSBridge />
                <StatusBar style="light" />
                <ExpandHost>
                  <PosProvider>
                    <LovableApiGate>
                      <CustomerScreen />
                      <DirectPrint />
                      <View style={{ flex: 1, direction: language === "ar" ? "rtl" : "ltr" }}>
                      <Stack
                        screenOptions={{
                          headerShown: true,
                          headerShadowVisible: false,
                          contentStyle: { backgroundColor: colors.background },
                          // The top bar wears the brand colours; its title and buttons are white on it.
                          headerStyle: { backgroundColor: colors.brandStart },
                          headerBackground: () => <BrandHeaderGround />,
                          headerTintColor: colors.onBrand,
                          headerTitleStyle: { color: colors.onBrand },
                          ...platformStackOptions,
                        }}
                      >
                        <Stack.Screen name="index" options={{ title: tr("Menu") }} />
                        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
                        <Stack.Screen
                          name="company"
                          options={{ title: tr("Choose company"), headerBackVisible: false }}
                        />
                        <Stack.Screen
                          name="branch"
                          options={{ title: tr("Choose branch"), headerBackVisible: false }}
                        />
                        <Stack.Screen name="order" options={{ title: tr("Order") }} />
                        <Stack.Screen name="customer" options={{ title: tr("Customer Details") }} />
                        <Stack.Screen name="discounts" options={{ title: tr("Discounts") }} />
                        <Stack.Screen name="held" options={{ title: tr("Held orders") }} />
                        <Stack.Screen name="item" options={{ title: tr("Item") }} />
                        <Stack.Screen name="reports" options={{ title: tr("Reports") }} />
                        <Stack.Screen name="settings" options={{ title: tr("Settings") }} />
                        <Stack.Screen name="stock" options={{ title: tr("Stock") }} />
                        <Stack.Screen name="device" options={{ title: tr("Verify this device") }} />
                        <Stack.Screen name="shift" options={{ title: tr("Shift") }} />
                        <Stack.Screen name="my-shift" options={{ title: tr("My shift") }} />
                        <Stack.Screen name="account" options={{ title: tr("My account") }} />
                        <Stack.Screen name="theme" options={{ title: tr("Theme") }} />
                        <Stack.Screen name="login-template" options={{ title: tr("Sign-in screen") }} />
                        <Stack.Screen name="return" options={{ title: tr("Sales Return") }} />
                        <Stack.Screen name="purchases" options={{ title: tr("Purchase") }} />
                        <Stack.Screen name="purchase" options={{ title: tr("New purchase") }} />
                        <Stack.Screen name="handovers" options={{ title: tr("Cash handovers") }} />
                        <Stack.Screen name="open-shifts" options={{ title: tr("Open shifts") }} />
                        <Stack.Screen name="stock-item" options={{ title: tr("Change stock") }} />
                        <Stack.Screen
                          name="sale"
                          options={{
                            title: tr("Sale complete"),
                            headerBackVisible: false,
                            gestureEnabled: false,
                          }}
                        />
                      </Stack>
                      <BottomBar />
                      </View>
                    </LovableApiGate>
                  </PosProvider>
                </ExpandHost>
                <ToastHost />
              </ThemeProvider>
            </LovableSimulatorGuard>
          </LovablePreviewSafeArea>
        </LovablePreviewErrorReporter>
      </SafeAreaProvider>
      </View>
    </GestureHandlerRootView>
  );
}
