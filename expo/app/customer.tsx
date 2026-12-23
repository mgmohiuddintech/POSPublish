import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, type TextInputInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Chip, Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { findPosCustomer, keepPosCustomer } from "@/lib/api.gen";
import { readable } from "@/lib/layout";
import { usePos } from "@/lib/pos/store";
import { space } from "@/lib/theme";

const TAKEAWAY = "Takeaway";

export default function CustomerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { add, batch, expiry } = useLocalSearchParams<{ add?: string; batch?: string; expiry?: string }>();
  const pos = usePos();
  const current = pos.order.customer;
  const [mobile, setMobile] = useState(current.mobile);
  const [name, setName] = useState(current.name);
  const [place, setPlace] = useState<string | null>(current.takeaway ? TAKEAWAY : (current.table ?? null));
  const nameField = useRef<TextInputInstance>(null);
  /** What looking the mobile number up found: nothing asked yet, asking, a customer, none, or no answer. */
  const [lookup, setLookup] = useState<"idle" | "searching" | "found" | "new" | "failed">("idle");
  const [saving, setSaving] = useState(false);
  // The mobile number whose saved customer's name is showing. That name is the back office's: it cannot be typed
  // over here, and it goes away when the number changes.
  const [knownFor, setKnownFor] = useState<string | null>(current.mobile.trim().length >= 5 && current.name ? current.mobile.trim() : null);
  const toast = useToast();
  const companyId = pos.company?.id;
  const number = mobile.trim();
  const locked = knownFor !== null && knownFor === number;
  const changeMobile = (text: string) => {
    setMobile(text);
    if (knownFor !== null && text.trim() !== knownFor) {
      setKnownFor(null);
      setName("");
    }
  };

  // A moment after the number stops changing it is looked up: a known customer's name is filled in, and for an
  // unknown number the name is asked for. The number the order already carries is not looked up again.
  useEffect(() => {
    if (!companyId || number.length < 5 || number === current.mobile.trim()) {
      setLookup("idle");
      return;
    }
    let live = true;
    setLookup("searching");
    const timer = setTimeout(() => {
      findPosCustomer({ companyId, mobile: number }).then(
        (answer) => {
          if (!live) return;
          if (answer.found) {
            setName(answer.name);
            setKnownFor(number);
            setLookup("found");
          } else {
            setName("");
            setLookup("new");
            nameField.current?.focus();
          }
        },
        () => live && setLookup("failed"),
      );
    }, 600);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [companyId, number, current.mobile]);

  if (!pos.branch) return <Redirect href="/" />;

  // Continue keeps what was typed; Skip is a walk-in customer. Either way the waiting item is added.
  const finish = (walkIn: boolean, useName = name) => {
    pos.setCustomer({
      mobile: walkIn ? "" : mobile,
      name: walkIn ? "" : useName,
      ...(place === TAKEAWAY ? { takeaway: true } : place ? { table: place } : {}),
    });
    const product = add ? pos.products.find((item) => item.id === add) : undefined;
    // The item that opened this screen is added now, with the pack it was scanned from.
    if (product) pos.add(product, batch || expiry ? { batch: batch ?? "", expiry: expiry ?? "" } : null);
    router.back();
  };

  // Continue with a mobile number: a customer who has it is used as saved, a new number with a name is saved as a
  // customer, and a new number without a name asks for the name. The order goes on when the server cannot be reached.
  const next = async () => {
    if (saving) return;
    if (!companyId || number.length < 5) return finish(false);
    setSaving(true);
    try {
      const kept = await keepPosCustomer({ companyId, mobile: number, name });
      if (!kept.found && !kept.saved) {
        setKnownFor(null);
        setLookup("new");
        nameField.current?.focus();
        return;
      }
      if (kept.saved) toast.show({ message: "Customer saved" });
      finish(false, kept.name);
    } catch {
      toast.show({ message: "The customer could not be saved. The order continues with what you typed." });
      finish(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingBottom: insets.bottom + space.group }}
      >
        <Section title="Table">
          <View className="flex-row flex-wrap gap-stack">
            {[TAKEAWAY, ...pos.tables].map((item) => (
              <Chip key={item} label={item} selected={place === item} onPress={() => setPlace(place === item ? null : item)} />
            ))}
          </View>
        </Section>
        <Section title="Customer" hint="Both are optional. Skip saves the order as a walk-in customer.">
          <Input
            accessibilityLabel="Mobile number"
            placeholder="Mobile number"
            value={mobile}
            onChangeText={changeMobile}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            autoFocus
            returnKeyType="next"
            onSubmitEditing={() => nameField.current?.focus()}
            className="min-h-[52px] text-[17px]"
          />
          {lookup !== "idle" ? (
            <Text accessibilityLiveRegion="polite" className={`text-[15px] leading-[20px] ${lookup === "found" ? "font-semibold text-primary" : "text-muted-foreground"}`}>
              {lookup === "searching"
                ? "Looking for this customer…"
                : lookup === "found"
                  ? "Customer found. The name is filled in."
                  : lookup === "new"
                    ? "No customer has this number. Enter the customer's name."
                    : "The customer could not be looked up. Enter the name yourself."}
            </Text>
          ) : null}
          <Input
            ref={nameField}
            accessibilityLabel="Customer name"
            placeholder="Customer name"
            value={name}
            onChangeText={setName}
            editable={!locked}
            accessibilityState={{ disabled: locked }}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            returnKeyType="done"
            onSubmitEditing={() => void next()}
            className={`min-h-[52px] text-[17px] ${locked ? "bg-muted text-muted-foreground" : ""}`}
          />
          {locked ? (
            <Text className="text-[15px] leading-[20px] text-muted-foreground">Only an admin can change this name, on the website.</Text>
          ) : null}
        </Section>
        <View className="mt-group gap-item">
          <Button onPress={() => void next()} disabled={saving} className="min-h-[52px]">
            Continue
          </Button>
          <Button variant="tinted" onPress={() => finish(true)} className="min-h-[52px]">
            Skip
          </Button>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
