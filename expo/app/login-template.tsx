import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Redirect } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandMark } from "@/components/brand-ground";
import { SegmentedControl, Toggle } from "@/components/native";
import { Section } from "@/components/Section";
import { SignInFooter } from "@/components/SignInFooter";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { saveLogin, useBrand } from "@/lib/brand";
import { useLanguage } from "@/lib/i18n";
import { readable } from "@/lib/layout";
import { canPickLogo, pickLoginImage } from "@/lib/pos/logo-pick";
import {
  linksProblem,
  LOGIN_LINK_LABEL_MAX,
  LOGIN_LINK_URL_MAX,
  LOGIN_LINKS_MAX,
  LOGIN_SLOGAN_MAX,
  LOGIN_TEXT_MAX,
  savedLinks,
  type LoginLayout,
  type LoginSide,
  type LoginTemplate,
} from "@/lib/pos/login-template";
import { usePos } from "@/lib/pos/store";
import { space, useThemeColors } from "@/lib/theme";

const LAYOUTS: { label: string; value: LoginLayout }[] = [
  { label: "Half screen", value: "half" },
  { label: "Full screen", value: "full" },
];
const SIDES: { label: string; value: LoginSide }[] = [
  { label: "Left", value: "left" },
  { label: "Right", value: "right" },
];

/** A small drawing of the sign-in screen as it will open on a sideways tablet: the picture, the login box and the footer. */
function Preview({ login, image }: { login: LoginTemplate; image: string | null }) {
  const c = useThemeColors();
  const rtl = useLanguage() === "ar";
  const half = login.layout === "half";
  const ground = (
    <LinearGradient pointerEvents="none" colors={[c.brandStart, c.brandEnd]} start={{ x: 0, y: 0.2 }} end={{ x: 1, y: 0.8 }} style={StyleSheet.absoluteFill} />
  );
  const picture = (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      {image ? <Image source={{ uri: image }} contentFit="cover" accessible={false} style={StyleSheet.absoluteFill} /> : ground}
      {image ? null : <BrandMark size={44} />}
    </View>
  );
  const box = (
    <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: space.inset, gap: space.stack, ...(half ? { backgroundColor: c.paper } : {}) }}>
      {half ? null : ground}
      <View style={half ? { backgroundColor: c.paper, borderWidth: 1, borderColor: c.paperLine } : { backgroundColor: c.onBrand, opacity: 0.9 }} className="h-[18px] rounded-full" />
      <View style={half ? { backgroundColor: c.paper, borderWidth: 1, borderColor: c.paperLine } : { backgroundColor: c.onBrand, opacity: 0.9 }} className="h-[18px] rounded-full" />
      <View style={{ backgroundColor: half ? c.paperButton : c.brandInk }} className="h-[18px] rounded-full" />
    </View>
  );
  const boxFirst = (login.side === "left") !== rtl;
  return (
    <View
      accessible
      accessibilityLabel={half ? `Preview: half screen picture, login box on the ${login.side}` : "Preview: full screen"}
      style={{ borderColor: c.border }}
      className="overflow-hidden rounded-card border-hairline bg-background"
    >
      <View style={{ height: 168, flexDirection: "row" }}>
        {half ? (boxFirst ? box : picture) : box}
        {half ? (boxFirst ? picture : box) : null}
      </View>
      {login.footer ? <SignInFooter login={login} tone={half ? "paper" : "brand"} /> : null}
    </View>
  );
}

const emptyRows = (links: LoginTemplate["links"]) =>
  Array.from({ length: LOGIN_LINKS_MAX }, (_, index) => ({ label: links[index]?.label ?? "", url: links[index]?.url ?? "" }));

// The sign-in screen of every till: its layout, picture and footer. Only the system admin opens this screen, and
// the server refuses a save from anyone else.
export default function LoginTemplateScreen() {
  const insets = useSafeAreaInsets();
  const pos = usePos();
  const toast = useToast();
  const brand = useBrand();
  const [layout, setLayout] = useState<LoginLayout>(brand.login.layout);
  const [side, setSide] = useState<LoginSide>(brand.login.side);
  const [footer, setFooter] = useState(brand.login.footer);
  const [slogan, setSlogan] = useState(brand.login.slogan);
  const [text, setText] = useState(brand.login.text);
  const [rows, setRows] = useState(() => emptyRows(brand.login.links));
  // Undefined until the picture is changed here: the saved picture then stays as it is.
  const [image, setImage] = useState<string | null | undefined>(undefined);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  if (!pos.user?.systemAdmin) return <Redirect href="/" />;

  const picture = image === undefined ? brand.loginImage : image;
  const picking = canPickLogo();
  const draft: LoginTemplate = { layout, side, footer, slogan: slogan.trim(), text: text.trim(), links: savedLinks(rows) };

  const choosePicture = async () => {
    const picked = await pickLoginImage();
    if (picked.ok) {
      setImage(picked.logo);
      setProblem("");
    } else if (picked.problem) setProblem(picked.problem);
  };
  const setRow = (index: number, change: { label?: string; url?: string }) => {
    setRows((current) => current.map((row, at) => (at === index ? { ...row, ...change } : row)));
    setProblem("");
  };
  const save = async () => {
    if (busy) return;
    const bad = linksProblem(rows);
    if (bad) return setProblem(bad);
    setBusy(true);
    setProblem("");
    const result = await saveLogin({ ...draft, ...(image === undefined ? {} : { image }) });
    setBusy(false);
    if (!result.ok) return setProblem(result.problem);
    setImage(undefined);
    toast.show({ message: "Sign-in screen saved for every till." });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.inset, paddingBottom: insets.bottom + space.group }}
      >
        <Preview login={draft} image={picture} />

        <Section title="Layout" hint="Half screen shows a picture on one half and the login box on the other. Full screen fills the screen with the theme's colours.">
          <SegmentedControl options={LAYOUTS} value={layout} onChange={setLayout} />
        </Section>

        {layout === "half" ? (
          <>
            <Section title="Login box" hint="The side the login box sits on when the screen is sideways. Upright, the theme's colours fill the screen with the picture on top.">
              <SegmentedControl options={SIDES} value={side} onChange={setSide} />
            </Section>

            <Section
              title="Picture"
              hint={picking ? "Fills the other half of the screen. Without a picture, that half shows the theme's colours and the logo." : "Install the newest version of the app to choose a picture."}
            >
              <Button variant="tinted" onPress={choosePicture} disabled={!picking} className={`min-h-[52px] ${picking ? "" : "opacity-50"}`}>
                {picture ? "Change picture" : "Choose picture"}
              </Button>
              {picture ? (
                <Button variant="ghost" onPress={() => setImage(null)} className="min-h-[52px]">
                  Remove picture
                </Button>
              ) : null}
            </Section>
          </>
        ) : null}

        <Section title="Footer">
          <Toggle label="Show footer" detail="The system logo, a slogan, a text and links at the bottom of the sign-in screen." value={footer} onChange={setFooter} />
          {footer ? (
            <>
              <Input accessibilityLabel="Slogan" placeholder="Slogan" value={slogan} onChangeText={setSlogan} maxLength={LOGIN_SLOGAN_MAX} className="min-h-[52px] text-[17px]" />
              <Input
                accessibilityLabel="Footer text"
                placeholder="Text, such as an address or a phone number"
                value={text}
                onChangeText={setText}
                maxLength={LOGIN_TEXT_MAX}
                multiline
                className="min-h-[52px] text-[17px]"
              />
            </>
          ) : null}
        </Section>

        {footer ? (
          <Section title="Links" hint="Up to three. Each opens its web address from the sign-in screen.">
            {rows.map((row, index) => (
              <View key={index} className="flex-row flex-wrap gap-stack">
                <Input
                  accessibilityLabel={`Link ${index + 1} name`}
                  placeholder="Name"
                  value={row.label}
                  onChangeText={(label) => setRow(index, { label })}
                  maxLength={LOGIN_LINK_LABEL_MAX}
                  className="min-h-[52px] min-w-[120px] flex-1 text-[17px]"
                />
                <Input
                  accessibilityLabel={`Link ${index + 1} web address`}
                  placeholder="Web address"
                  value={row.url}
                  onChangeText={(url) => setRow(index, { url })}
                  maxLength={LOGIN_LINK_URL_MAX}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  className="min-h-[52px] min-w-[180px] flex-[2] text-[17px]"
                />
              </View>
            ))}
          </Section>
        ) : null}

        {problem ? (
          <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
            {problem}
          </Text>
        ) : null}
        <Button onPress={save} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
          {busy ? "Saving…" : "Save sign-in screen"}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
