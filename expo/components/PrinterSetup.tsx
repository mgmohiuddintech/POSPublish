import { useEffect, useState } from "react";
import { Platform, View } from "react-native";

import { Dropdown } from "@/components/Dropdown";
import { Section } from "@/components/Section";
import { SlipPreview } from "@/components/SlipPreview";
import { SegmentedControl, Toggle } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { listedPrinters, printerKey, TEMPLATES, type ListedPrinter, type PrinterChoice, type Template } from "@/lib/pos/escpos";
import { printer, printerName, readAutoPrint, saveAutoPrint, usePrinterSetup } from "@/lib/pos/printer";
import { taxQr, testBlocks, type PrintPlace } from "@/lib/pos/receipt";
import type { PrintDestination, PrintTemplate, Settings } from "@/lib/pos/types";

/** One fixed moment for the sample printout, so the preview does not change while typing. */
const PREVIEW_TIME = new Date();

const NOT_KEPT = "The choice could not be kept on this device.";

/** One printout (POS Receipt, Kitchen or Delivery) with the dropdown that picks its printer. */
function TemplatePrinter({
  template,
  label,
  options,
  place,
  layout,
  onLayout,
}: {
  template: Template;
  label: string;
  options: ListedPrinter[];
  place: PrintPlace;
  /** The branch's template for this printout, shared with the website. */
  layout: PrintTemplate;
  onLayout: (change: Partial<PrintTemplate>) => void;
}) {
  const toast = useToast();
  const choice = usePrinterSetup().templates[template];
  const [printing, setPrinting] = useState(false);
  /** Why the printer cannot be used, an empty text when it is ready, or null while it is being asked. */
  const [problem, setProblem] = useState<string | null>(null);
  // The wording is typed here and saved for the branch when the field is left.
  const [heading, setHeading] = useState(layout.heading);
  const [footer, setFooter] = useState(layout.footer);
  useEffect(() => setHeading(layout.heading), [layout.heading]);
  useEffect(() => setFooter(layout.footer), [layout.footer]);
  const qr = layout.printQrCode ? taxQr(place, new Date(), 0, 0) : null;
  const key = printerKey(choice);
  useEffect(() => {
    let live = true;
    setProblem(null);
    if (key !== "none") void printer.problem(template).then((text) => live && setProblem(text));
    return () => {
      live = false;
    };
  }, [key, template]);

  const assign = (next: PrinterChoice) => void printer.assign(template, next).catch(() => toast.show({ message: NOT_KEPT }));
  // Two printers with the same name are told apart by their address.
  const names = options.map(printerName);
  const items = [
    { label: "No printer", onPress: () => assign({ kind: "none" }) },
    ...options.map((option, index) => ({
      label: names.indexOf(names[index] ?? "") !== index || names.lastIndexOf(names[index] ?? "") !== index ? `${names[index]} (${option.kind === "bluetooth" ? option.address : index + 1})` : (names[index] ?? ""),
      // Picking the printer already in use keeps its paper width.
      onPress: () => assign(printerKey(option) === key ? choice : option),
    })),
  ];
  const hasPaper = choice.kind !== "none";

  return (
    <View className="gap-item rounded-control bg-secondary p-inset">
      <Text className="text-[15px] leading-[20px] text-muted-foreground">Printer</Text>
      <Dropdown label={`${label} printer`} value={printerName(choice)} options={items} />
      {key === "none" ? null : (
        <Text accessibilityRole={problem ? "alert" : undefined} className={`text-[15px] leading-[20px] ${problem ? "text-destructive" : "text-muted-foreground"}`}>
          {problem === null ? "Checking the printer…" : problem || "Ready to print."}
        </Text>
      )}
      {hasPaper ? (
        <SegmentedControl
          options={[
            { label: "80 mm paper", value: "80" },
            { label: "58 mm paper", value: "58" },
          ]}
          value={choice.paper === 58 ? "58" : "80"}
          onChange={(value) => assign({ ...choice, paper: value === "58" ? 58 : 80 })}
        />
      ) : null}
      <View className="gap-inline">
        <Text className="text-[15px] leading-[20px] text-muted-foreground">Heading</Text>
        <Input
          accessibilityLabel={`${label} heading`}
          value={heading}
          maxLength={80}
          onChangeText={setHeading}
          onBlur={() => heading !== layout.heading && onLayout({ heading })}
          className="border border-border bg-background text-[17px]"
        />
      </View>
      <View className="gap-inline">
        <Text className="text-[15px] leading-[20px] text-muted-foreground">Footer (optional)</Text>
        <Input
          accessibilityLabel={`${label} footer`}
          value={footer}
          maxLength={200}
          onChangeText={setFooter}
          onBlur={() => footer !== layout.footer && onLayout({ footer })}
          className="border border-border bg-background text-[17px]"
        />
      </View>
      <Toggle label="Print Logo" detail="The company's logo at the top of the printout." value={layout.showLogo} onChange={(showLogo) => onLayout({ showLogo })} />
      <Toggle label="Print QRCode" detail="The tax invoice QR code." value={layout.printQrCode} onChange={(printQrCode) => onLayout({ printQrCode })} />
      {layout.printQrCode ? (
        <View className="gap-inline">
          <Text className="text-[15px] leading-[20px] text-muted-foreground">QR Code Location</Text>
          <SegmentedControl
            options={[
              { label: "Top", value: "top" },
              { label: "Bottom", value: "bottom" },
            ]}
            value={layout.qrCodePlace}
            onChange={(qrCodePlace) => onLayout({ qrCodePlace })}
          />
        </View>
      ) : null}
      <Toggle label="Print Arabic" detail="Arabic beside the English on this printout." value={layout.printArabic} onChange={(printArabic) => onLayout({ printArabic })} />
      <Toggle
        label="Print preview"
        detail="Shows the printout for a look first; it prints when Print is pressed."
        value={layout.printPreview}
        onChange={(printPreview) => onLayout({ printPreview })}
      />
      {qr && "problem" in qr ? (
        <Text accessibilityRole="alert" className="text-[15px] leading-[20px] text-destructive">
          {qr.problem}
        </Text>
      ) : null}
      <Text className="text-[15px] leading-[20px] text-muted-foreground">How it will print, with sample values</Text>
      <SlipPreview blocks={testBlocks(place, { ...layout, heading, footer }, PREVIEW_TIME, template)} paper={choice.kind === "none" ? 80 : (choice.paper ?? 80)} />
      <Button
        variant="tinted"
        accessibilityLabel={`Test print ${label}`}
        disabled={key === "none" || printing}
        className={`min-h-[48px] ${key === "none" || printing ? "opacity-40" : ""}`}
        onPress={async () => {
          setPrinting(true);
          const result = await printer.print(template, testBlocks(place, { ...layout, heading, footer }, new Date(), template));
          setPrinting(false);
          setProblem(result.ok ? "" : result.problem);
          toast.show({ message: result.ok ? `Test print sent to ${printerName(choice)}` : result.problem });
        }}
      >
        {printing ? "Printing…" : "Test print"}
      </Button>
    </View>
  );
}

/** Where this device prints: Find printers, then a printer for each of POS Receipt, Kitchen and Delivery. */
export function PrinterSetup({ place, settings, onTemplate }: { place: PrintPlace; settings: Settings; onTemplate: (destination: PrintDestination, change: Partial<PrintTemplate>) => void }) {
  const toast = useToast();
  const setup = usePrinterSetup();
  const options = listedPrinters(setup, printer.hasBuiltIn);
  const [finding, setFinding] = useState(false);
  /** What the last search turned up, and what it could not search. */
  const [found, setFound] = useState<{ count: number; notes: string[] } | null>(null);
  const [address, setAddress] = useState("");
  const [addressProblem, setAddressProblem] = useState("");
  const [autoPrint, setAutoPrint] = useState(true);
  /** The print template being set up; one shows at a time, picked from the dropdown. */
  const [shown, setShown] = useState<Template>("receipt");
  const template = TEMPLATES.find((item) => item.id === shown) ?? TEMPLATES[0];
  useEffect(() => {
    let live = true;
    void readAutoPrint().then((on) => live && setAutoPrint(on));
    return () => {
      live = false;
    };
  }, []);

  const find = async () => {
    setFinding(true);
    try {
      setFound(await printer.find());
    } catch {
      toast.show({ message: "The search did not finish. Try again." });
    }
    setFinding(false);
  };
  const add = async () => {
    try {
      const result = await printer.addByAddress(address);
      setAddressProblem(result.ok ? "" : result.problem);
      if (result.ok) {
        setAddress("");
        toast.show({ message: "Printer added. Pick it in a dropdown below." });
      }
    } catch {
      toast.show({ message: NOT_KEPT });
    }
  };

  return (
    <Section title="Printers and print templates" hint="The printer and paper are chosen for this device only. The heading, footer, logo and QR code are the branch's print template, shared with the website.">
      <Button disabled={finding} className={`min-h-[48px] ${finding ? "opacity-40" : ""}`} onPress={() => void find()}>
        {finding ? "Looking for printers…" : "Find printers"}
      </Button>
      <Text className="text-[15px] leading-[20px] text-muted-foreground">
        Looks on the shop's Wi-Fi or cable network and among the Bluetooth printers paired with this device. It takes about fifteen seconds.
      </Text>
      {found ? (
        <View accessibilityRole="alert" className="gap-inline rounded-control bg-secondary px-inset py-item">
          <Text className="text-[17px] font-semibold leading-[22px]">
            {found.count === 0 ? "No printers found" : found.count === 1 ? "1 printer found" : `${found.count} printers found`}
          </Text>
          {found.notes.map((note) => (
            <Text key={note} className="text-[15px] leading-[20px] text-muted-foreground">
              {note}
            </Text>
          ))}
        </View>
      ) : null}

      <View className="gap-item rounded-control bg-secondary p-inset">
        <Text className="text-[15px] leading-[20px] text-muted-foreground">
          Not found? Add a network printer by the address on its own test page, next to "IP address".
        </Text>
        <View className="flex-row items-center gap-item">
          <View className="min-w-0 flex-1">
            <Input
              accessibilityLabel="Printer address"
              value={address}
              onChangeText={setAddress}
              placeholder="192.168.1.50"
              keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"}
              autoCapitalize="none"
              autoCorrect={false}
              className="text-[17px]"
            />
          </View>
          <Button variant="tinted" className="min-h-[48px] min-w-[88px]" onPress={() => void add()}>
            Add
          </Button>
        </View>
        {addressProblem ? (
          <Text accessibilityRole="alert" className="text-[15px] leading-[20px] text-destructive">
            {addressProblem}
          </Text>
        ) : null}
        {Platform.OS === "android" ? (
          <Button variant="ghost" className="min-h-[44px]" onPress={() => printer.openBluetoothSettings()}>
            Pair a Bluetooth printer
          </Button>
        ) : null}
      </View>

      <View className="gap-inline">
        <Text className="text-[15px] leading-[20px] text-muted-foreground">Print Template</Text>
        <Dropdown label="Print Template" value={template?.label ?? ""} options={TEMPLATES.map((item) => ({ label: item.label, onPress: () => setShown(item.id) }))} />
      </View>
      {template ? (
        <TemplatePrinter
          key={template.id}
          template={template.id}
          label={template.label}
          options={options}
          place={place}
          layout={settings.printing[template.destination]}
          onLayout={(change) => onTemplate(template.destination, change)}
        />
      ) : null}

      <Toggle
        label="Print after each sale"
        detail="With Show print slip: POS Receipt and Kitchen print by themselves when the slip opens. Print direct always prints them. Delivery prints from the Print button."
        value={autoPrint}
        onChange={(on) => {
          setAutoPrint(on);
          void saveAutoPrint(on).catch(() => toast.show({ message: NOT_KEPT }));
        }}
      />
    </Section>
  );
}
