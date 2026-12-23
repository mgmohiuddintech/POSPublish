import { SymbolView } from "expo-symbols";
import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SaleReceipt } from "@/components/SaleReceipt";
import { AnchoredMenu } from "@/components/native/AnchoredMenu";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { readable } from "@/lib/layout";
import { TEMPLATES, templateOn, type Template } from "@/lib/pos/escpos";
import { SlipPreview } from "@/components/SlipPreview";
import { arabicName, tr, useLanguage } from "@/lib/i18n";
import { printSale, printsAfterSale, saleBlocks } from "@/lib/pos/print-sale";
import { readAutoPrint, usePrinterSetup } from "@/lib/pos/printer";
import { usePos } from "@/lib/pos/store";
import { pictureUri } from "@/lib/pos/till";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

const ACTION_HEIGHT = 52;

// The ending of a sale, and (with an id) an invoice opened again from Reports.
export default function SaleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const pos = usePos();
  const sale = id ? pos.report?.sales.find((item) => item.id === id) : pos.lastSale;
  const toast = useToast();
  const [printing, setPrinting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useLanguage();
  /** The printout being looked at before it prints. */
  const [preview, setPreview] = useState<Template | null>(null);
  const templates = usePrinterSetup().templates;
  /** The printouts the branch uses that have a printer on this device. */
  const printable = TEMPLATES.filter((item) => templateOn(item.id, pos.settings.printing) && templates[item.id].kind !== "none");
  const printingRef = useRef(pos.settings.printing);
  printingRef.current = pos.settings.printing;
  const companyName = pos.company?.name ?? "";
  const branchName = sale ? ((pos.branches.find((item) => item.id === sale.branchId) ?? pos.report?.branches.find((item) => item.id === sale.branchId))?.name ?? "") : "";

  const place = { companyName, branchName, vatRegistrationNumber: pos.company?.vatRegistrationNumber ?? "", vatRegistrationName: pos.company?.vatRegistrationName ?? "", logo: pictureUri(pos.company?.logo), arabicName };
  const previewed = (template: Template) => pos.settings.printing[template === "receipt" ? "pos" : template].printPreview;
  /** The Print button: a template with Print preview on shows the printout first. */
  const ask = (template: Template) => (previewed(template) ? setPreview(template) : void print([template]));
  const print = async (wanted: Template[]) => {
    if (!sale || printing) return;
    setPrinting(true);
    // Each printout follows the branch's own template: its heading, footer, logo and tax QR code.
    for (const problem of await printSale(sale, wanted, place, pos.settings.printing)) toast.show({ message: problem });
    setPrinting(false);
  };
  // A sale just completed prints its receipt and its kitchen order once by themselves, on the printers chosen for
  // them on this device, when the choice is on. The delivery note prints only from the Print button.
  const printRef = useRef(print);
  printRef.current = print;
  const previewedRef = useRef(previewed);
  previewedRef.current = previewed;
  const saleId = !id && sale ? sale.id : null;
  useEffect(() => {
    if (!saleId) return;
    let live = true;
    void Promise.all([readAutoPrint(), printsAfterSale(printingRef.current)]).then(([on, all]) => {
      // A printout with Print preview on waits for the Print button.
      const wanted = all.filter((template) => !previewedRef.current(template));
      if (live && on && wanted.length > 0) void printRef.current(wanted);
    });
    return () => {
      live = false;
    };
  }, [saleId]);

  if (!sale || !pos.company) return <Redirect href="/" />;
  const time = sale.soldAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <View className="flex-1 bg-background">
      {id ? <Stack.Screen options={{ title: tr("Invoice"), headerBackVisible: true, gestureEnabled: true }} /> : null}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.inset, paddingBottom: insets.bottom + ACTION_HEIGHT + space.group }}
      >
        <View className="mb-stack items-center gap-stack">
          {id ? null : <SymbolView {...symbolProps("checkmark.circle.fill")} size={56} tintColor={c.primary} />}
          <Text className="text-[28px] font-bold leading-[34px]" style={{ fontVariant: ["tabular-nums"] }}>
            {sale.invoiceNumber}
          </Text>
          <Text className="text-center text-[15px] leading-[20px] text-muted-foreground">
            {[companyName, branchName].filter(Boolean).join(", ")}
          </Text>
          <Text className="text-center text-[15px] leading-[20px] text-muted-foreground">
            {time}, {sale.cashierName}
          </Text>
        </View>
        {sale.pending ? (
          <View className="mb-inset rounded-xl bg-muted p-inset">
            <Text className="text-center text-[15px] leading-[20px]">
              Made without internet. This sale is kept on this phone and is sent by itself when the internet is back.
            </Text>
          </View>
        ) : null}
        <SaleReceipt sale={sale} />
      </ScrollView>
      <Modal visible={preview !== null} animationType="slide" onRequestClose={() => setPreview(null)}>
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom + space.stack }}>
          <Text className="px-margin py-stack text-[20px] font-bold leading-[26px]">Print preview</Text>
          <ScrollView contentContainerStyle={{ padding: space.margin }}>
            {preview ? <SlipPreview blocks={saleBlocks(sale, preview, place, pos.settings.printing)} paper={templates[preview].kind === "none" ? 80 : (templates[preview].paper ?? 80)} /> : null}
          </ScrollView>
          <View className="flex-row gap-item px-margin pt-stack">
            <Button variant="tinted" className="min-h-[52px] flex-1" onPress={() => setPreview(null)}>
              Close
            </Button>
            <Button
              className="min-h-[52px] flex-1"
              onPress={() => {
                const template = preview;
                setPreview(null);
                if (template) void print([template]);
              }}
            >
              Print
            </Button>
          </View>
        </View>
      </Modal>
      <View className="bg-background px-margin" style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: space.stack, paddingBottom: insets.bottom + space.stack }}>
        <View className="flex-row gap-item" style={readable}>
          {printable.length > 0 ? (
            <View className="flex-1">
              <Button
                variant="tinted"
                disabled={printing}
                className={`min-h-[52px] ${printing ? "opacity-40" : ""}`}
                onPress={() => {
                  const only = printable.length === 1 ? printable[0] : undefined;
                  if (only) ask(only.id);
                  else setMenuOpen(true);
                }}
              >
                {printing ? "Printing…" : printable.length === 1 && printable[0]?.id === "receipt" ? "Print receipt" : "Print"}
              </Button>
              <AnchoredMenu open={menuOpen} onClose={() => setMenuOpen(false)} items={printable.map((item) => ({ label: tr(item.label), onPress: () => ask(item.id) }))} />
            </View>
          ) : null}
          <Button onPress={() => (id ? router.back() : router.replace("/"))} className="min-h-[52px] flex-1">
            {id ? "Back to reports" : "New order"}
          </Button>
        </View>
      </View>
    </View>
  );
}
