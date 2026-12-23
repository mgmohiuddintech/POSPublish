import { Redirect } from "expo-router";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Dropdown } from "@/components/Dropdown";
import { PictureSync } from "@/components/PictureSync";
import { customerDisplay, customerDisplayText } from "@/lib/pos/customer-display";
import { PrinterSetup } from "@/components/PrinterSetup";
import { Section } from "@/components/Section";
import { SegmentedControl, Toggle } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import { CURRENCIES, parseTaxPercent, PAYMENT_METHODS } from "@/lib/pos/money";
import { ADS_WAITS } from "@/lib/pos/customer-screen";
import { usePos } from "@/lib/pos/store";
import { CARDS_PER_ROW, DISPLAY_LAYOUTS, pictureUri } from "@/lib/pos/till";
import type { Settings } from "@/lib/pos/types";
import { setAppearance, useAppearance } from "@/lib/appearance";
import { arabicName, setLanguage, useLanguage } from "@/lib/i18n";
import { space } from "@/lib/theme";

// Each branch keeps its own settings; only the company's admin can change them. Every change is saved at once.
export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const pos = usePos();
  const toast = useToast();
  const [tax, setTax] = useState(String(pos.settings.taxPercent));
  const latest = useRef(pos.settings);
  const language = useLanguage();
  const appearance = useAppearance();
  if (!pos.user || !pos.branch) return <Redirect href="/" />;
  if (!pos.isAdmin) return <Redirect href="/" />;

  const settings = pos.settings;
  latest.current = settings;
  // Each change is saved for the branch at once; one the server refuses goes back and says why.
  // Two changes made one right after the other (leaving a field by tapping a switch) must both be kept, so each
  // builds on the newest settings rather than on what the screen last drew.
  const save = async (change: Partial<Settings>) => {
    latest.current = { ...latest.current, ...change };
    const result = await pos.saveSettings(latest.current);
    if (!result.ok) toast.show({ message: result.problem });
  };
  const taxValue = parseTaxPercent(tax);
  const layout = DISPLAY_LAYOUTS.find((item) => item.value === settings.displayLayout);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingBottom: insets.bottom + space.group }}
      >
        <Text className="pt-stack text-[15px] leading-[20px] text-muted-foreground">{pos.branch.name}</Text>

        <Section title="Language" hint="The language of this device only.">
          <SegmentedControl
            options={[
              { label: "English", value: "en" },
              { label: "العربية", value: "ar" },
            ]}
            value={language}
            onChange={setLanguage}
          />
        </Section>

        <Section title="Appearance" hint="Light or dark screens, on this device only.">
          <SegmentedControl
            options={[
              { label: "Same as device", value: "system" },
              { label: "Light", value: "light" },
              { label: "Dark", value: "dark" },
            ]}
            value={appearance}
            onChange={setAppearance}
          />
        </Section>

        <Section title="Menu" hint="Groups first opens on the group cards; tap a group to see its items.">
          <SegmentedControl
            options={[
              { label: "Groups first", value: "groups" },
              { label: "Items first", value: "items" },
            ]}
            value={settings.menuView}
            onChange={(menuView) => save({ menuView })}
          />
          <View className="gap-inline">
            <Text className="text-[15px] leading-[20px] text-muted-foreground">Items and groups in a row</Text>
            <SegmentedControl
              options={CARDS_PER_ROW.map((count) => ({ label: String(count), value: String(count) }))}
              value={String(settings.cardsPerRow)}
              onChange={(count) => save({ cardsPerRow: Number(count) })}
            />
            <Text className="text-[13px] leading-[18px] text-muted-foreground">A narrow phone shows as many of them as fit.</Text>
          </View>
          <Toggle
            label="Sell negative stock"
            detail="Items with no stock can still be sold."
            value={settings.sellNegativeStock}
            onChange={(sellNegativeStock) => save({ sellNegativeStock })}
          />
        </Section>

        <Section title="Currency" hint="The currency only labels amounts; prices are not converted.">
          <SegmentedControl options={CURRENCIES} value={settings.currency} onChange={(currency) => save({ currency })} />
        </Section>

        <Section title="Tax">
          <View className="flex-row items-center gap-item">
            <Text className="flex-1 text-[17px] leading-[22px]">Tax %</Text>
            <Input
              accessibilityLabel="Tax percent"
              value={tax}
              onChangeText={(text) => {
                setTax(text);
                const value = parseTaxPercent(text);
                if (value !== null) save({ taxPercent: value });
              }}
              keyboardType="decimal-pad"
              className="min-w-[96px] text-right text-[17px]"
            />
          </View>
          {taxValue === null ? (
            <Text accessibilityRole="alert" className="text-[15px] leading-[20px] text-destructive">
              Enter a tax rate from 0 to 100. 0 means no tax.
            </Text>
          ) : null}
          <Toggle
            label="Prices include the tax"
            detail="Off adds the tax on top of the prices."
            value={settings.taxIncludedInPrices}
            onChange={(taxIncludedInPrices) => save({ taxIncludedInPrices })}
          />
        </Section>

        <Section title="Payment methods">
          {PAYMENT_METHODS.map((method) => (
            <Toggle
              key={method.value}
              label={method.label}
              value={settings.enabledPaymentMethods.includes(method.value)}
              onChange={(on) =>
                save({
                  enabledPaymentMethods: PAYMENT_METHODS.map((item) => item.value).filter((value) =>
                    value === method.value ? on : settings.enabledPaymentMethods.includes(value),
                  ),
                })
              }
            />
          ))}
          <Toggle
            label="Note buttons for Amount given"
            detail="Each tap adds that note to the amount."
            value={settings.cashNoteButtons}
            onChange={(cashNoteButtons) => save({ cashNoteButtons })}
          />
        </Section>

        <PictureSync />
        <Section title="Customer screen" hint="On a till with a second screen, customers see the order and its total while you add items.">
          <Text className="text-[17px] leading-[22px]">{customerDisplayText(customerDisplay.state())}</Text>
          <View className="gap-inline">
            <Text className="text-[15px] leading-[20px] text-muted-foreground">Display columns</Text>
            <Dropdown
              label="Customer screen columns"
              value={layout?.label ?? ""}
              options={DISPLAY_LAYOUTS.map((item) => ({ label: item.label, onPress: () => void save({ displayLayout: item.value }) }))}
            />
            <Text className="text-[13px] leading-[18px] text-muted-foreground">{layout?.columns}</Text>
          </View>
          <Toggle
            label="Thank-you message after a sale"
            detail="The customer screen shows Thank you with the total for a few seconds."
            value={settings.thankYou}
            onChange={(thankYou) => save({ thankYou })}
          />
          {settings.adsUrl ? (
            <Toggle
              label="Turn ads off"
              detail="The customer screen shows no ads at this branch. Its ads link is kept."
              value={settings.adsOff}
              onChange={(adsOff) => save({ adsOff })}
            />
          ) : null}
          {settings.adsUrl && !settings.adsOff ? (
            <View className="gap-inline">
              <Text className="text-[15px] leading-[20px] text-muted-foreground">Ads size</Text>
              <SegmentedControl
                options={[
                  { label: "Full screen", value: "full" },
                  { label: "Half screen", value: "half" },
                ]}
                value={settings.adsSize}
                onChange={(adsSize) => void save({ adsSize })}
              />
              <Text className="text-[15px] leading-[20px] text-muted-foreground">Ads run</Text>
              <SegmentedControl
                options={[
                  { label: "When idle", value: "idle" },
                  { label: "Always", value: "always" },
                ]}
                value={settings.adsRun}
                onChange={(adsRun) => void save({ adsRun })}
              />
              <Text className="text-[13px] leading-[18px] text-muted-foreground">
                {settings.adsRun === "always" ? "The ads keep running on half of the screen while an order is open." : "The ads show only while no order is open. An open order takes the whole screen."}
              </Text>
              {settings.adsSize === "half" || settings.adsRun === "always" ? (
                <>
                  <Text className="text-[15px] leading-[20px] text-muted-foreground">Ads side on a shared screen</Text>
                  <SegmentedControl
                    options={[
                      { label: "Left", value: "left" },
                      { label: "Right", value: "right" },
                    ]}
                    value={settings.adsSide}
                    onChange={(adsSide) => void save({ adsSide })}
                  />
                </>
              ) : null}
              <Text className="text-[15px] leading-[20px] text-muted-foreground">Wait before the ads come back</Text>
              <SegmentedControl
                options={ADS_WAITS.map((seconds) => ({ label: seconds === 0 ? "None" : `${seconds} s`, value: String(seconds) }))}
                value={String(settings.adsWaitSeconds)}
                onChange={(seconds) => void save({ adsWaitSeconds: Number(seconds) })}
              />
              <Text className="text-[13px] leading-[18px] text-muted-foreground">The passcode is asked for once on this till and remembered after that.</Text>
              <Button
                variant="tinted"
                className="min-h-[48px]"
                onPress={() => {
                  if (!customerDisplay.canOpenAds()) toast.show({ message: customerDisplayText("unsupported") });
                  else if (!customerDisplay.openAds(settings.adsUrl, language === "ar" ? "تم" : "Done")) toast.show({ message: "The ads page could not be opened." });
                }}
              >
                Enter ads passcode
              </Button>
            </View>
          ) : null}
        </Section>

        <Section title="Checkout printing" hint="Print direct prints the receipt at once and goes straight back to the till. Show print slip opens the sale with its Print button.">
          <SegmentedControl
            options={[
              { label: "Show print slip", value: "slip" },
              { label: "Print direct", value: "direct" },
            ]}
            value={settings.checkoutPrintMode}
            onChange={(checkoutPrintMode) => save({ checkoutPrintMode })}
          />
        </Section>

        <Section title="Print" hint="A printout that is off is not printed at this branch, by itself or from the Print button.">
          {(["kitchen", "delivery"] as const).map((destination) => (
            <Toggle
              key={destination}
              label={destination === "kitchen" ? "Kitchen" : "Delivery"}
              detail={settings.printing[destination].enabled ? "Enabled" : "Disabled"}
              value={settings.printing[destination].enabled}
              onChange={(enabled) => void save({ printing: { ...latest.current.printing, [destination]: { ...latest.current.printing[destination], enabled } } })}
            />
          ))}
        </Section>

        <PrinterSetup
          place={{
            companyName: pos.company?.name ?? "",
            branchName: pos.branch.name,
            vatRegistrationNumber: pos.company?.vatRegistrationNumber ?? "",
            vatRegistrationName: pos.company?.vatRegistrationName ?? "",
            logo: pictureUri(pos.company?.logo),
            arabicName,
          }}
          settings={settings}
          onTemplate={(destination, change) => void save({ printing: { ...latest.current.printing, [destination]: { ...latest.current.printing[destination], ...change } } })}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
