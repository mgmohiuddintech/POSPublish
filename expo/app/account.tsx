import { Redirect } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ReceiptRow } from "@/components/ReceiptRow";
import { Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import { passwordChangeProblem, roleLabel } from "@/lib/pos/account";
import { usePos } from "@/lib/pos/store";
import { space } from "@/lib/theme";

// Who is signed in on this till, and the one thing they change themselves: their own password.
export default function AccountScreen() {
  const insets = useSafeAreaInsets();
  const pos = usePos();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  if (!pos.user) return <Redirect href="/" />;

  const save = async () => {
    if (busy) return;
    const bad = passwordChangeProblem(current, next, again);
    if (bad) return setProblem(bad);
    setBusy(true);
    setProblem("");
    const result = await pos.changePassword(current, next);
    setBusy(false);
    if (!result.ok) return setProblem(result.problem);
    setCurrent("");
    setNext("");
    setAgain("");
    toast.show({ message: "Password changed." });
  };
  const leave = () => {
    void pos.signOut().then((result) => {
      if (!result.ok) toast.show({ message: result.problem });
      else if (result.held) toast.show({ message: "The open order was put on hold." });
    });
  };
  const field = (label: string, value: string, set: (text: string) => void, kind: "current-password" | "new-password") => (
    <Input
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={(text) => {
        set(text);
        setProblem("");
      }}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={kind}
      textContentType={kind === "current-password" ? "password" : "newPassword"}
      className="min-h-[52px] text-[17px]"
    />
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.stack, paddingBottom: insets.bottom + space.group }}
      >
        <Section title="Signed in as">
          <ReceiptRow label="Name" value={pos.user.displayName || pos.user.username} />
          <ReceiptRow label="User ID" value={pos.user.username} />
          {pos.company ? <ReceiptRow label="Role" value={roleLabel(pos.company.role ?? "")} /> : null}
          {pos.company ? <ReceiptRow label="Company" value={pos.company.name} /> : null}
          {pos.branch ? <ReceiptRow label="Branch" value={pos.branch.name} /> : null}
        </Section>
        <Section title="Change password" hint="Use at least 8 characters. You stay signed in on this till.">
          {field("Current password", current, setCurrent, "current-password")}
          {field("New password", next, setNext, "new-password")}
          {field("Repeat new password", again, setAgain, "new-password")}
        </Section>
        {problem ? (
          <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
            {problem}
          </Text>
        ) : null}
        <Button onPress={save} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
          {busy ? "Saving…" : "Save new password"}
        </Button>
        <Button variant="tinted" onPress={leave} className="mt-item min-h-[52px]">
          Sign out
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
