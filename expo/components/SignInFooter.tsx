import { Linking, Pressable, StyleSheet, View } from "react-native";

import { BrandMark } from "@/components/brand-ground";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useBrand } from "@/lib/brand";
import type { LoginTemplate } from "@/lib/pos/login-template";
import { space, useAppColorScheme, useThemeColors } from "@/lib/theme";

/**
 * The sign-in screen's footer: the system logo, then the slogan and text, then the links. `tone` says what it sits
 * on: the screen's own ground, the theme's two colours run together, or the sign-in screen's plain white. `logo` is given only by the template's preview.
 */
export function SignInFooter({ login, tone, bottom = 0, logo }: { login: LoginTemplate; tone: "ground" | "brand" | "paper"; bottom?: number; logo?: string | null }) {
  const c = useThemeColors();
  const brand = useBrand();
  const scheme = useAppColorScheme();
  const toast = useToast();
  const ink = tone === "brand" ? c.onBrand : tone === "paper" ? c.onPaper : c.foreground;
  const quiet = tone === "ground" ? c.mutedForeground : ink;
  const linkInk = tone === "ground" ? c.primary : tone === "paper" ? c.paperButton : ink;
  const open = (url: string) => {
    void Linking.openURL(url).catch(() => toast.show({ message: "That link couldn't be opened." }));
  };
  return (
    <View
      className={tone === "ground" ? "bg-secondary" : ""}
      style={{ ...(tone === "paper" ? { backgroundColor: c.paper, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.paperLine } : {}), paddingHorizontal: space.margin, paddingTop: space.item, paddingBottom: bottom + space.item }}
    >
      <View className="flex-row flex-wrap items-center gap-item">
        <BrandMark size={28} color={tone === "ground" ? c.primary : tone === "paper" ? c.paperButton : ink} on={tone === "paper" ? "light" : tone === "ground" ? scheme : undefined} {...(logo === undefined ? {} : { logo })} />
        <View className="min-w-[160px] flex-1">
          <Text style={{ color: ink }} className="text-[15px] font-semibold leading-[20px]">
            {login.slogan || brand.name}
          </Text>
          {login.text ? (
            <Text style={{ color: quiet }} className="text-[13px] leading-[18px]">
              {login.text}
            </Text>
          ) : null}
        </View>
        {login.links.length > 0 ? (
          <View className="flex-row flex-wrap gap-stack">
            {login.links.map((link) => (
              <Pressable
                key={`${link.label} ${link.url}`}
                accessibilityRole="link"
                accessibilityLabel={link.label}
                onPress={() => open(link.url)}
                className="min-h-[44px] min-w-[44px] items-center justify-center px-2 active:opacity-70"
              >
                <Text style={{ color: linkInk }} className="text-[15px] font-semibold leading-[20px] underline">
                  {link.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}
