import { usePathname, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { useToast, useToastClearance } from "@/components/ui/Toast";
import { tick } from "@/lib/haptics";
import { useOrderBeside } from "@/lib/layout";
import { keptOut } from "@/lib/pos/shift";
import { usePos } from "@/lib/pos/store";
import { symbolProps } from "@/lib/symbols";
import { hairline, useThemeColors } from "@/lib/theme";

/** The main screens the bar shows on; on any other screen (order, payment, a detail) it stays out of the way. */
const MAIN = ["/", "/held", "/reports", "/stock"] as const;
type Main = (typeof MAIN)[number];
const BAR_HEIGHT = 60;

/**
 * The till's main buttons along the bottom: Home, Held Order, New Order, Report and, for the company's admin, Stock.
 * It owns the bottom safe area on the screens it shows on. Where the current order sits beside the menu, the till
 * screen draws the bar under the menu only (`inMenu`), so the order keeps the full height of the screen.
 */
export function BottomBar({ inMenu = false }: { inMenu?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const toast = useToast();
  const pos = usePos();
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  const beside = useOrderBeside() > 0 && pathname === "/";
  // Nothing of the till is reachable while the previous cashier's shift is still open on this device.
  const out = keptOut(pos.company?.role ?? "", pos.shift !== null, pos.deviceShift);
  const shown = useBottomBarShown() && !typing && beside === inMenu && !out;
  // Messages such as Undo sit above the bar, not over it.
  useToastClearance(shown ? BAR_HEIGHT : 0);
  if (!shown) return null;

  // Home is always the bottom of the stack, with at most one other main screen on top of it.
  const go = (path: Main) => {
    tick();
    if (pathname === path) return;
    if (path === "/") router.dismissTo("/");
    else if (pathname === "/") router.push(path);
    else router.replace(path);
  };

  const newOrder = () => {
    tick();
    const hadItems = pos.order.lines.length > 0;
    const undo = pos.newOrder();
    if (pathname !== "/") router.dismissTo("/");
    toast.show(hadItems ? { message: "New order started", action: { label: "Undo", onPress: undo } } : { message: "New order started" });
  };

  const held = pos.heldOrders.length;
  return (
    <View
      accessibilityRole="tablist"
      className="flex-row bg-card"
      style={{ borderTopWidth: hairline, borderTopColor: c.border, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: inMenu ? 0 : insets.right }}
    >
      <BarButton label="Home" icon="house" selected={pathname === "/"} onPress={() => go("/")} />
      <BarButton label="Held Order" icon="clock" selected={pathname === "/held"} badge={held} onPress={() => go("/held")} />
      <BarButton label="New Order" icon="plus.circle" strong onPress={newOrder} />
      <BarButton label="Report" icon="chart.bar" selected={pathname === "/reports"} onPress={() => go("/reports")} />
      {pos.isAdmin ? <BarButton label="Stock" icon="shippingbox" selected={pathname === "/stock"} onPress={() => go("/stock")} /> : null}
    </View>
  );
}

/** True on the screens that carry the bottom bar, once a branch is open. */
export function useBottomBarShown() {
  const pathname = usePathname();
  const pos = usePos();
  return Boolean(pos.user && pos.branch) && (MAIN as readonly string[]).includes(pathname);
}

function BarButton(props: { label: string; icon: "house" | "clock" | "plus.circle" | "chart.bar" | "shippingbox"; selected?: boolean; strong?: boolean; badge?: number; onPress: () => void }) {
  const c = useThemeColors();
  const color = props.selected || props.strong ? c.primary : c.mutedForeground;
  return (
    <Pressable
      accessibilityRole={props.strong ? "button" : "tab"}
      accessibilityLabel={props.badge ? `${props.label}, ${props.badge}` : props.label}
      accessibilityState={props.strong ? undefined : { selected: Boolean(props.selected) }}
      onPress={props.onPress}
      className="min-h-[60px] flex-1 items-center justify-center gap-[2px] py-[6px] active:opacity-60"
    >
      <View>
        <SymbolView {...symbolProps(props.strong ? "plus.circle.fill" : props.selected ? (`${props.icon}.fill` as "house.fill") : props.icon)} size={props.strong ? 30 : 24} tintColor={color} />
        {props.badge ? (
          <View className="absolute -right-3 -top-1 min-w-[18px] items-center justify-center rounded-full bg-primary px-1" style={{ height: 18 }}>
            <Text className="text-[11px] font-bold leading-[14px] text-primary-foreground">{props.badge > 99 ? "99+" : String(props.badge)}</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} className={`text-[12px] leading-[16px] ${props.selected || props.strong ? "font-semibold" : "font-medium"}`} style={{ color }}>
        {props.label}
      </Text>
    </Pressable>
  );
}
