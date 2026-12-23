import { Redirect } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { suggestedDeviceName } from "@/lib/pos/device";
import { usePos } from "@/lib/pos/store";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

// No device sells by default. Staff type the branch's licence key here once; the device then waits until the
// company's admin approves it on the website.
export default function DeviceScreen() {
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const pos = usePos();
  const [licenseKey, setLicenseKey] = useState("");
  const [name, setName] = useState(suggestedDeviceName);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const { status } = pos.device;
  const { checkDevice } = pos;
  // While the device waits, the screen asks by itself so the approval shows without a tap.
  useEffect(() => {
    if (status !== "pending") return;
    const timer = setInterval(() => void checkDevice(), 10_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  if (!pos.user || !pos.branch) return <Redirect href="/" />;

  const check = async () => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    const result = await pos.checkDevice();
    setBusy(false);
    if (!result.ok) setProblem(result.problem);
  };
  const register = async () => {
    if (busy) return;
    if (!licenseKey.trim()) return setProblem("Enter the licence key of this branch.");
    if (!name.trim()) return setProblem("Give this device a name the admin will recognise.");
    setBusy(true);
    setProblem("");
    const result = await pos.registerDevice(licenseKey, name);
    setBusy(false);
    if (!result.ok) setProblem(result.problem);
    else setLicenseKey("");
  };

  const heading =
    status === "approved"
      ? "This device can sell"
      : status === "pending"
        ? "Waiting for the admin's approval"
        : status === "removed"
          ? "This device was removed"
          : status === "unknown"
            ? "Checking this device"
            : "This device can't sell yet";
  const detail =
    status === "approved"
      ? `${pos.device.name} is approved for ${pos.branch.name}.`
      : status === "pending"
        ? `${pos.device.name} has asked to sell in ${pos.branch.name}. The company's admin approves it on the BeanzPOS website, under Admin settings, Branches.`
        : status === "removed"
          ? `The admin removed this device from ${pos.branch.name}. Enter the branch's licence key to ask again.`
          : status === "unknown"
            ? "Asking the server whether this device may sell."
            : `Enter the licence key of ${pos.branch.name}. The company's admin then approves this device on the BeanzPOS website.`;
  const canAsk = status === "none" || status === "removed";

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.group, paddingBottom: insets.bottom + space.group }}
      >
        <View className="flex-row items-start gap-item">
          <SymbolView {...symbolProps(status === "approved" ? "checkmark.circle" : status === "pending" ? "clock" : "lock")} size={28} tintColor={c.primary} />
          <View className="flex-1 gap-inline">
            <Text accessibilityRole="header" className="text-[22px] font-bold leading-[28px]">
              {heading}
            </Text>
            <Text className="text-[16px] leading-[22px] text-muted-foreground">{detail}</Text>
          </View>
        </View>

        {canAsk ? (
          <>
            <Section title="Licence key">
              <Input
                accessibilityLabel="Licence key"
                placeholder="The key issued for this branch"
                value={licenseKey}
                onChangeText={(text) => {
                  setLicenseKey(text);
                  setProblem("");
                }}
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-[52px] text-[17px]"
              />
            </Section>
            <Section title="Device name" hint="The admin sees this name when approving the device.">
              <Input accessibilityLabel="Device name" value={name} onChangeText={setName} maxLength={60} className="min-h-[52px] text-[17px]" />
            </Section>
          </>
        ) : null}

        {problem ? (
          <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
            {problem}
          </Text>
        ) : null}

        {canAsk ? (
          <Button onPress={register} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
            {busy ? "Checking the key…" : "Ask to sell on this device"}
          </Button>
        ) : status !== "approved" ? (
          <Button onPress={check} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
            {busy ? "Checking…" : "Check again"}
          </Button>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
