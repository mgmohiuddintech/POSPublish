import { Image } from "expo-image";
import { Redirect } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandGround, BrandMark } from "@/components/brand-ground";
import { SignInFooter } from "@/components/SignInFooter";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { setLanguage, useLanguage } from "@/lib/i18n";
import { readable } from "@/lib/layout";
import { useBrand } from "@/lib/brand";
import { sideBySide } from "@/lib/pos/login-template";
import { space, useThemeColors } from "@/lib/theme";
import { usePos } from "@/lib/pos/store";

/** True while the keyboard is up, so the footer can make room for the fields. */
function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const up = Keyboard.addListener("keyboardDidShow", () => setShown(true));
    const down = Keyboard.addListener("keyboardDidHide", () => setShown(false));
    return () => {
      up.remove();
      down.remove();
    };
  }, []);
  return shown;
}

// The system admin's template decides the layout, each with an optional footer. "full": the theme's two colours run
// together edge to edge. "half": sideways, two colours side by side, the picture (or the theme's colours) on one half
// and the login box on plain white on the other; upright, the theme's colours fill the screen (the user asked), with
// the picture on top when there is one.
export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const language = useLanguage();
  const brand = useBrand();
  const c = useThemeColors();
  const { width, height } = useWindowDimensions();
  const typing = useKeyboardShown();
  const login = brand.login;
  const half = login.layout === "half";
  const wide = half && sideBySide(width, height);
  // Only the sideways half screen puts the login box on plain white; everywhere else it sits on the theme's colours.
  const paper = wide;
  const ink = paper ? c.onPaper : c.onBrand;
  const onBrand = { color: ink };
  const quiet = onBrand;
  const field =
    (paper ? "border border-[#8a93a6] dark:border-[#8a93a6] " : "") +
    "min-h-[52px] bg-white text-[17px] text-[#0f1b33] placeholder:text-[#56607a] dark:bg-white dark:text-[#0f1b33] dark:placeholder:text-[#56607a]";
  const { user, signIn } = usePos();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const passwordField = useRef<TextInputInstance>(null);
  // The same room above and below, so the group sits in the true middle of the screen.
  const edge = Math.max(insets.top, insets.bottom) + space.inset;

  if (user) return <Redirect href="/" />;

  const submit = async () => {
    if (busy) return;
    if (!username.trim() || !password) {
      setProblem("Enter your username and password.");
      return;
    }
    setBusy(true);
    const result = await signIn(username, password);
    setBusy(false);
    if (!result.ok) setProblem(result.problem);
  };

  const form = (
    <>
        <View
          className="items-center"
          accessible
          accessibilityRole="header"
          accessibilityLabel={brand.name}
        >
          {wide && !brand.loginImage ? null : <BrandMark size={72} color={paper ? c.paperButton : ink} on={paper ? "light" : undefined} />}
          <Text style={onBrand} className="mt-item text-center text-[40px] font-extrabold leading-[48px] tracking-tight">
            {brand.name}
          </Text>
          <Text style={quiet} className="text-[15px] font-semibold leading-[20px] tracking-[3px]">
            POINT OF SALE
          </Text>
        </View>

        <View className="mt-group">
          <Text style={quiet} className="text-center text-[17px] font-medium leading-[22px]">
            Sign in to open your till.
          </Text>

          <View className="mt-inset gap-item">
            <Input
              accessibilityLabel="Username"
              placeholder="Username"
              value={username}
              onChangeText={(text) => {
                setUsername(text);
                setProblem("");
              }}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordField.current?.focus()}
              className={field}
            />
            <Input
              ref={passwordField}
              accessibilityLabel="Password"
              placeholder="Password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                setProblem("");
              }}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              className={field}
            />
            {problem ? (
              <Text
                accessibilityRole="alert"
                style={onBrand}
                className="text-[15px] font-semibold leading-[20px]"
              >
                {problem}
              </Text>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={language === "ar" ? "English" : "Arabic"}
            onPress={() => setLanguage(language === "ar" ? "en" : "ar")}
            style={{ borderColor: ink }}
            className="mt-inset min-h-[44px] items-center justify-center self-center rounded-full border px-5 active:opacity-70"
          >
            <Text style={onBrand} className="text-[15px] font-semibold leading-[20px]">{language === "ar" ? "English" : "العربية"}</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            onPress={submit}
            disabled={busy}
            style={{ backgroundColor: paper ? c.paperButton : c.onBrand }}
            className={`mt-group min-h-[52px] items-center justify-center rounded-full px-4 py-3 active:opacity-85 ${busy ? "opacity-60" : ""}`}
          >
            <Text style={{ color: paper ? c.paperButtonInk : c.brandInk }} className="text-[17px] font-bold">
              {busy ? "Signing in…" : "Sign In"}
            </Text>
          </Pressable>
        </View>
    </>
  );
  const footer = login.footer;

  if (!half) {
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <BrandGround />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ ...readable, flexGrow: 1, justifyContent: "center", paddingHorizontal: space.margin, paddingTop: edge, paddingBottom: footer ? space.group : edge }}>
            {form}
          </View>
          {footer ? <SignInFooter login={login} tone="brand" bottom={insets.bottom} /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // The picture half. Sideways: the chosen picture, or the theme's colours with the logo while none is chosen.
  // Upright: only a chosen picture, on top; with none the theme's colours fill the whole screen.
  const picture = brand.loginImage ? (
    <View style={wide ? { flex: 1 } : { height: Math.max(200, Math.round(height * 0.34)) }}>
      <Image source={{ uri: brand.loginImage }} contentFit="cover" accessible={false} style={StyleSheet.absoluteFill} />
    </View>
  ) : wide ? (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
      <BrandGround />
      <View>
        <BrandMark size={120} />
      </View>
    </View>
  ) : null;

  if (wide) {
    // Left and right are the screen's own sides, also when Arabic runs the layout right to left.
    const boxFirst = (login.side === "left") !== (language === "ar");
    const box = (
      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          width: "100%",
          maxWidth: 520,
          alignSelf: "center",
          paddingHorizontal: space.group,
          paddingTop: insets.top + space.group,
          paddingBottom: (footer ? 0 : insets.bottom) + space.group,
        }}
      >
        {form}
      </ScrollView>
    );
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.paper }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <View style={{ flex: 1, flexDirection: "row" }}>
          {boxFirst ? box : picture}
          {boxFirst ? picture : box}
        </View>
        {footer && !typing ? <SignInFooter login={login} tone="paper" bottom={insets.bottom} /> : null}
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <BrandGround />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        {picture}
        <View style={{ ...readable, flexGrow: 1, justifyContent: "center", paddingHorizontal: space.margin, paddingTop: (picture ? 0 : insets.top) + space.group, paddingBottom: (footer ? 0 : insets.bottom) + space.group }}>
          {form}
        </View>
        {footer ? <SignInFooter login={login} tone="brand" bottom={insets.bottom} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
