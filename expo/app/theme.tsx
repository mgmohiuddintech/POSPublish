import { LinearGradient } from "expo-linear-gradient";
import { Redirect } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandMark } from "@/components/brand-ground";
import { Dropdown } from "@/components/Dropdown";
import { Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { saveBrand, useBrand } from "@/lib/brand";
import { readable } from "@/lib/layout";
import { brandColors, groundOf, logoFor, DEFAULT_PRIMARY, DEFAULT_SHADE, hexColor, nameProblem, primaryOf, savedColor, shadeOf, SWATCHES, SYSTEM_NAME_MAX, themeName, THEMES } from "@/lib/pos/app-theme";
import { canPickLogo, pickLogo } from "@/lib/pos/logo-pick";
import { usePos } from "@/lib/pos/store";
import { space, useAppColorScheme, useThemeColors } from "@/lib/theme";

/** One colour: the swatches most people pick from, and a box for the code of any other colour. */
function ColourPicker({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  const c = useThemeColors();
  const [typed, setTyped] = useState(value);
  // A swatch or a ready-made theme changes the colour from outside; the box then shows that colour.
  const shown = hexColor(typed) === value ? typed : value;
  return (
    <View className="gap-item">
      <View className="flex-row flex-wrap gap-stack">
        {SWATCHES.map((color) => (
          <Pressable
            key={color}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${color}`}
            accessibilityState={{ selected: color === value }}
            onPress={() => {
              setTyped(color);
              onChange(color);
            }}
            style={{ borderColor: color === value ? c.foreground : "transparent" }}
            className="h-[48px] w-[48px] items-center justify-center rounded-full border-2 active:opacity-70"
          >
            <View style={{ backgroundColor: color, borderColor: c.border }} className="h-[36px] w-[36px] rounded-full border-hairline" />
          </Pressable>
        ))}
      </View>
      <View className="flex-row items-center gap-item">
        <View style={{ backgroundColor: value, borderColor: c.border }} className="h-[52px] w-[52px] rounded-control border-hairline" />
        <Input
          accessibilityLabel={`${label} code`}
          placeholder="Colour code, such as #e8590c"
          value={shown}
          onChangeText={(text) => {
            setTyped(text);
            const color = hexColor(text);
            if (color) onChange(color);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={9}
          className="min-h-[52px] flex-1 text-[17px]"
        />
      </View>
    </View>
  );
}

/** A logo on the kind of background it is meant for, or a note that none is chosen. */
function LogoTile({ picture, ground, label }: { picture: string | null; ground: string; label: string }) {
  const c = useThemeColors();
  const ink = groundOf(ground) === "dark" ? "#ffffff" : "#0f1b33";
  return (
    <View accessible accessibilityLabel={picture ? label : `${label}: none chosen`} style={{ backgroundColor: ground, borderColor: c.border }} className="min-h-[96px] items-center justify-center rounded-card border-hairline p-item">
      {picture ? (
        <BrandMark size={56} logo={picture} />
      ) : (
        <Text style={{ color: ink }} className="text-center text-[15px] leading-[20px]">
          None chosen
        </Text>
      )}
    </View>
  );
}

// The look of every till: its colours, logo and name. Only the system admin opens this screen, and the server
// refuses a save from anyone else.
export default function ThemeScreen() {
  const insets = useSafeAreaInsets();
  const pos = usePos();
  const toast = useToast();
  const brand = useBrand();
  const scheme = useAppColorScheme();
  const [primary, setPrimary] = useState(() => primaryOf(brand));
  const [shade, setShade] = useState(() => shadeOf(brand));
  const [name, setName] = useState(brand.name);
  // Undefined until the logo is changed here: the saved picture then stays as it is.
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [logoLight, setLogoLight] = useState<string | null | undefined>(undefined);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  if (!pos.user?.systemAdmin) return <Redirect href="/" />;

  // The dark colour logo sits on light backgrounds, the light colour logo on dark ones.
  const darkLogo = logo === undefined ? brand.logo : logo;
  const lightLogo = logoLight === undefined ? brand.logoLight : logoLight;
  const draft = brandColors({ primaryColor: primary, shadeColor: shade }, scheme);
  const picking = canPickLogo();

  const choosePicture = async (set: (picture: string) => void) => {
    const picked = await pickLogo();
    if (picked.ok) {
      set(picked.logo);
      setProblem("");
    } else if (picked.problem) setProblem(picked.problem);
  };
  const save = async () => {
    if (busy) return;
    const bad = nameProblem(name);
    if (bad) return setProblem(bad);
    setBusy(true);
    setProblem("");
    const result = await saveBrand({
      name: name.trim(),
      primaryColor: savedColor(primary, DEFAULT_PRIMARY),
      shadeColor: savedColor(shade, DEFAULT_SHADE),
      ...(logo === undefined ? {} : { logo }),
      ...(logoLight === undefined ? {} : { logoLight }),
    });
    setBusy(false);
    if (!result.ok) return setProblem(result.problem);
    setLogo(undefined);
    setLogoLight(undefined);
    toast.show({ message: "Theme saved for every till." });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.inset, paddingBottom: insets.bottom + space.group }}
      >
        {/* How the sign-in screen and the top bar will look with what is chosen below. */}
        <View accessible accessibilityLabel={`Preview: ${name.trim() || brand.name}`} className="items-center overflow-hidden rounded-card px-inset py-group">
          <LinearGradient
            pointerEvents="none"
            colors={[draft.brandStart, draft.brandEnd]}
            start={{ x: 0, y: 0.2 }}
            end={{ x: 1, y: 0.8 }}
            style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          />
          <BrandMark size={56} logo={logoFor({ logo: darkLogo, logoLight: lightLogo }, draft.onBrand === "#ffffff" ? "dark" : "light")} />
          <Text style={{ color: draft.onBrand }} className="mt-item text-center text-[28px] font-extrabold leading-[34px] tracking-tight">
            {name.trim() || " "}
          </Text>
          <View style={{ backgroundColor: draft.primary, borderColor: draft.onBrand }} className="mt-inset min-h-[44px] items-center justify-center rounded-control border-hairline px-group">
            <Text style={{ color: draft.primaryForeground }} className="text-[15px] font-semibold leading-[20px]">
              Button
            </Text>
          </View>
        </View>

        <Section title="Theme" hint="A ready-made pair of colours. Change either colour below to make your own.">
          <Dropdown
            label="Theme"
            value={themeName(primary, shade)}
            options={THEMES.map((theme) => ({
              label: theme.name,
              onPress: () => {
                setPrimary(theme.primary);
                setShade(theme.shade);
              },
            }))}
          />
        </Section>

        <Section title="Primary colour" hint="Buttons and whatever is selected.">
          <ColourPicker label="Primary colour" value={primary} onChange={setPrimary} />
        </Section>

        <Section title="Shade colour" hint="The top bar and the sign-in screen run from this colour into the primary colour.">
          <ColourPicker label="Shade colour" value={shade} onChange={setShade} />
        </Section>

        <Section title="Dark colour logo" hint={picking ? "Shown on light backgrounds, such as the white login box, and on the website. A square picture works best." : "Install the newest version of the app to choose a picture."}>
          <LogoTile picture={darkLogo} ground="#ffffff" label="Dark colour logo on a light background" />
          <Button variant="tinted" onPress={() => choosePicture(setLogo)} disabled={!picking} className={`min-h-[52px] ${picking ? "" : "opacity-50"}`}>
            Choose dark colour logo
          </Button>
          {darkLogo ? (
            <Button variant="ghost" onPress={() => setLogo(null)} className="min-h-[52px]">
              Remove dark colour logo
            </Button>
          ) : null}
        </Section>

        <Section title="Light colour logo" hint={picking ? "Shown on dark backgrounds, such as the theme's colours on the sign-in screen. With only one logo chosen, it is used everywhere." : "Install the newest version of the app to choose a picture."}>
          <LogoTile picture={lightLogo} ground={groundOf(shade) === "dark" ? shade : "#111111"} label="Light colour logo on a dark background" />
          <Button variant="tinted" onPress={() => choosePicture(setLogoLight)} disabled={!picking} className={`min-h-[52px] ${picking ? "" : "opacity-50"}`}>
            Choose light colour logo
          </Button>
          {lightLogo ? (
            <Button variant="ghost" onPress={() => setLogoLight(null)} className="min-h-[52px]">
              Remove light colour logo
            </Button>
          ) : null}
        </Section>

        <Section title="System text" hint="The name on the sign-in screen and wherever the app names itself.">
          <Input
            accessibilityLabel="System text"
            placeholder="System text"
            value={name}
            onChangeText={(text) => {
              setName(text);
              setProblem("");
            }}
            maxLength={SYSTEM_NAME_MAX}
            autoCorrect={false}
            className="min-h-[52px] text-[17px]"
          />
        </Section>

        {problem ? (
          <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
            {problem}
          </Text>
        ) : null}
        <Button onPress={save} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
          {busy ? "Saving…" : "Save theme"}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
