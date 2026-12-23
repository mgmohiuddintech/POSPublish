import { PrintQrPreview } from "@/components/beanz/print-lines";
import { prepareQrLines, taxInvoiceQr } from "@/pos/print-qr";
import { Download, ExternalLink, FileText, Printer, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SelectField, TextField } from "@/components/beanz/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Company, PrintDestination, PrintProfile, PrintingSettings } from "@/integrations/beanz/types";
import { PRINT_DESTINATIONS, SWITCHABLE_PRINTOUTS, printerWebUrl, printoutOn } from "@/pos/printing";
import { Switch } from "@/components/ui/switch";
import { buildTemplateJob, currentPrintDevice, type PrintDevice, type DevicePrinter, listDevicePrinters, requiredLogoData, PRINT_HELPER_DOWNLOAD, printDirect, printHelperMessage } from "@/pos/print-helper";
import { checkNativeAddress, discoverNativePrinters, getNativeAssignments, mergeNativePrinters, type NativeAssignments, NativePrintError, type NativePrinter, nativePrintMessage, nativePrintingAvailable, openNativeDiagnostics, printNativeTemplate, setNativeAssignment } from "@/pos/native-printing";
import { printTemplatePreview } from "@/pos/printers";

export function PrinterSettings({ value, company, onChange }: {
  value: PrintingSettings;
  company: Company;
  onChange: (next: PrintingSettings) => void;
}) {
  const [editing, setEditing] = useState<PrintDestination | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(false);
  const [printerError, setPrinterError] = useState(false);
  const [printers, setPrinters] = useState<DevicePrinter[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const destination = PRINT_DESTINATIONS.find((item) => item.key === editing);
  const [device, setDevice] = useState<PrintDevice | null>(null);
  useEffect(() => { setDevice(currentPrintDevice()); }, []);
  const directAvailable = device === "windows";
  const appLabel = device === "ios" ? "BeanzPOS iPhone / iPad app" : "BeanzPOS Android app";
  /** Inside a BeanzPOS mobile app: it finds network printers and keeps each template's printer on the device. */
  const [appAvailable, setAppAvailable] = useState(false);
  const [appPrinters, setAppPrinters] = useState<NativePrinter[] | null>(null);
  const [unsupported, setUnsupported] = useState<string[]>([]);
  const [builtInNote, setBuiltInNote] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<NativeAssignments | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [manualAddress, setManualAddress] = useState("");
  useEffect(() => {
    if (!nativePrintingAvailable()) return;
    setAppAvailable(true);
    getNativeAssignments().then(setAssignments).catch((error: unknown) => setFindError(nativePrintMessage(error)));
  }, []);

  async function findPrinters() {
    if (finding || (!directAvailable && !appAvailable)) return;
    setFinding(true);
    setFindError(null);
    try {
      if (appAvailable) {
        const found = await discoverNativePrinters();
        setAppPrinters((current) => mergeNativePrinters(found.printers, (current ?? []).filter((item) => item.source === "manual")));
        setUnsupported(found.unsupported);
        setBuiltInNote(found.builtInProblem ? nativePrintMessage(new NativePrintError(found.builtInProblem)) : null);
      } else {
        setPrinters(await listDevicePrinters());
      }
    } catch (error) {
      setFindError(appAvailable ? nativePrintMessage(error) : printHelperMessage(error));
    } finally {
      setFinding(false);
    }
  }

  async function addPrinterByAddress() {
    const address = manualAddress.trim();
    if (finding || !appAvailable || !address) return;
    setFinding(true);
    setFindError(null);
    try {
      const printer = await checkNativeAddress(address);
      setAppPrinters((current) => mergeNativePrinters(current ?? [], [printer]));
      setManualAddress("");
    } catch (error) {
      setFindError(nativePrintMessage(error));
    } finally {
      setFinding(false);
    }
  }

  async function assignPrinter(key: PrintDestination, id: string) {
    const printer = id ? (appPrinters ?? []).find((item) => item.id === id) : null;
    if (assigning || (id && !printer)) return;
    setAssigning(true);
    setFindError(null);
    try {
      setAssignments(await setNativeAssignment(key, printer ?? null, value[key].paperWidth));
    } catch (error) {
      setFindError(nativePrintMessage(error));
    } finally {
      setAssigning(false);
    }
  }

  async function testPrint() {
    if (testing || !editing) return;
    if (value[editing].printPreview === true) { await printPreview(); return; }
    if ((!directAvailable && !appAvailable) || value[editing].mode === "web") return;
    const profile = value[editing];
    setTesting(true);
    setTestResult(null);
    try {
      if (appAvailable) {
        const assigned = assignments?.[editing];
        if (!assigned) throw new NativePrintError("no_assignment");
        await printNativeTemplate(editing, profile, company, assigned.printerId);
        setTestResult({ ok: true, text: `Sent to ${assigned.printerName}.` });
        return;
      }
      const logo = await requiredLogoData(profile, company);
      const job = buildTemplateJob(editing, profile, company, logo);
      await printDirect({ ...job, lines: await prepareQrLines(job.lines) });
      setTestResult({ ok: true, text: `Sent to ${profile.printerName}.` });
    } catch (error) {
      setTestResult({ ok: false, text: appAvailable ? nativePrintMessage(error) : error instanceof Error && !("problem" in error) ? error.message : printHelperMessage(error) });
    } finally {
      setTesting(false);
    }
  }

  async function printPreview() {
    if (printing || !editing || !previewRef.current) return;
    setPrinting(true);
    setPrinterError(false);
    setTestResult(null);
    try {
      await printTemplatePreview(previewRef.current, value[editing].paperWidth);
      setTestResult({ ok: true, text: "Opened the print window." });
    } catch (error) {
      setTestResult({ ok: false, text: error instanceof Error ? error.message : "The print window could not be opened." });
      setPrinterError(true);
    } finally {
      setPrinting(false);
    }
  }

  function change(key: PrintDestination, patch: Partial<PrintProfile>) {
    onChange({ ...value, [key]: { ...value[key], ...patch } });
  }

  return (
    <>
      <section aria-labelledby="printers-title">
        <h2 id="printers-title" className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">Printers</h2>
        {appAvailable ? <p role="status" className="text-sm text-muted-foreground">{appLabel}: press Find printers to search this Wi-Fi / network for receipt printers, then choose one for each template. Choices are kept on this device. Print preview opens the print popup; otherwise printing goes directly to the chosen printer.</p> : directAvailable ? <p className="text-sm text-muted-foreground">Direct template test printing requires the BeanzPOS Printer Helper running on this Windows device. Add printers in Windows Settings → Printers &amp; scanners first.</p> : device ? <p role="status" className="text-sm text-muted-foreground">{device === "ios" ? "iPhone / iPad: direct printing needs the printer bridge in your BeanzPOS app. Without it, browser printing requires an AirPrint-compatible printer on the same network." : device === "android" ? "Android: to find Wi-Fi printers here, open BeanzPOS inside the BeanzPOS Android app. In a browser, printing requires a compatible printer service enabled on this device." : "The BeanzPOS Printer Helper is available only on Windows."} Fixed direct printing is not connected on this device. Saved Windows printer assignments are kept.</p> : null}
        {appAvailable ? <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" className="h-12 px-4" disabled={finding} onClick={() => void findPrinters()}>
              <Search /> {finding ? "Looking for printers…" : "Find printers"}
            </Button>
            <Button type="button" variant="ghost" className="h-12 px-4" onClick={() => void openNativeDiagnostics().catch((error: unknown) => setFindError(nativePrintMessage(error)))}>
              <Printer /> Printer diagnostics
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-56">
              <TextField id="printer-manual-address" label="Printer IP address" optional value={manualAddress} placeholder="192.168.1.100" maxLength={100} inputMode="decimal" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(event) => setManualAddress(event.target.value)} />
            </div>
            <Button type="button" variant="outline" className="h-12 px-4" disabled={finding || !manualAddress.trim()} onClick={() => void addPrinterByAddress()}>Add printer</Button>
          </div>
        </div> : null}
        {directAvailable ? <div className="mt-3 flex flex-wrap gap-3">
          <Button type="button" variant="outline" className="h-12 px-4" disabled={finding} onClick={() => void findPrinters()}>
            <Search /> {finding ? "Looking for printers…" : "Find printers"}
          </Button>
          <Button asChild variant="ghost" className="h-12 px-4">
            <a href={PRINT_HELPER_DOWNLOAD} download><Download /> Download printer helper</a>
          </Button>
        </div> : null}
        {findError ? <p role="alert" className="mt-3 text-sm font-medium text-destructive">{findError}</p> : null}
        {appAvailable && appPrinters && !findError ? <p role="status" className="mt-3 text-sm text-muted-foreground">{appPrinters.length === 0 ? "No printers found. Check the printer is on and on the same Wi-Fi, or add it by its IP address." : `${appPrinters.length} ${appPrinters.length === 1 ? "printer" : "printers"} found on this network.`}</p> : null}
        {appAvailable && builtInNote ? <p data-testid="built-in-printer-note" className="mt-2 text-sm text-muted-foreground">Built-in printer: {builtInNote}</p> : null}
        {appAvailable && unsupported.length > 0 ? <p className="mt-2 text-sm text-muted-foreground">Cannot print receipts: {unsupported.join(", ")}.</p> : null}
        {printers && !findError ? <p role="status" className="mt-3 text-sm text-muted-foreground">{printers.length === 0 ? "No printers are installed on this device." : `${printers.length} ${printers.length === 1 ? "printer" : "printers"} found on this device.`}</p> : null}
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {PRINT_DESTINATIONS.map(({ key, printer }) => {
            const saved = value[key].printerName;
            const missing = saved !== "" && !(printers ?? []).some((item) => item.name === saved);
            const assigned = assignments?.[key] ?? null;
            return (
              <div key={key} className="min-w-0 space-y-3">
                <h3 id={`printer-mode-${key}`} className="font-semibold text-foreground">{printer}</h3>
                <RadioGroup aria-label={`${printer} connection`} value={value[key].mode ?? "direct"} onValueChange={(mode) => { if (mode === "direct" || mode === "web") change(key, { mode }); }} className="gap-2">
                  <label htmlFor={`direct-${key}`} className="flex min-h-12 cursor-pointer items-center gap-3"><RadioGroupItem id={`direct-${key}`} value="direct" className="size-5" />Direct printer</label>
                  <label htmlFor={`web-${key}`} className="flex min-h-12 cursor-pointer items-center gap-3"><RadioGroupItem id={`web-${key}`} value="web" className="size-5" />Web printer</label>
                </RadioGroup>
                {value[key].mode === "web" ? <>
                  <TextField id={`printer-address-${key}`} label={`${printer} address`} value={value[key].printerAddress ?? ""} placeholder="192.168.1.100 or https://printer.example" maxLength={500} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(event) => change(key, { printerAddress: event.target.value })} error={value[key].printerAddress && !printerWebUrl(value[key].printerAddress) ? "Enter an IP address or an HTTP / HTTPS address without spaces or sign-in details." : undefined} />
                  {printerWebUrl(value[key].printerAddress ?? "") ? <Button asChild type="button" variant="outline" className="h-12"><a href={printerWebUrl(value[key].printerAddress ?? "") ?? undefined} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open printer address</a></Button> : null}
                  <p className="text-sm text-muted-foreground">This opens the printer’s web page. Sending receipts directly needs a compatible printer connection; an address alone does not enable printing.</p>
                </> : appAvailable ? <SelectField id={`printer-${key}`} label={printer} value={assigned?.printerId ?? ""} disabled={assigning || !assignments} onChange={(event) => void assignPrinter(key, event.target.value)}>
                <option value="">Not set</option>
                {assigned && !(appPrinters ?? []).some((item) => item.id === assigned.printerId) ? <option value={assigned.printerId}>{assigned.printerName}</option> : null}
                {(appPrinters ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}{item.address && item.address !== item.name ? ` · ${item.address}` : ""}</option>
                ))}
              </SelectField> : <SelectField id={`printer-${key}`} label={printer} value={saved} disabled={!directAvailable} onChange={(event) => change(key, { printerName: event.target.value })}>
                <option value="">Not set</option>
                {missing ? <option value={saved}>{printers ? `${saved} (not found)` : saved}</option> : null}
                {(printers ?? []).map((item) => (
                  <option key={item.name} value={item.name}>{item.name}{item.isNetwork ? " · Network" : " · Local"}{item.isDefault ? " · Default" : ""}</option>
                ))}
              </SelectField>}
              </div>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="print-switches-title">
        <h2 id="print-switches-title" className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">Print</h2>
        <div className="divide-y divide-border border-y border-border">
          {SWITCHABLE_PRINTOUTS.map((key) => {
            const name = key === "kitchen" ? "Kitchen" : "Delivery";
            const on = printoutOn(key, value);
            return (
              <label key={key} htmlFor={`print-enabled-${key}`} className="grid min-h-14 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                <span className="min-w-0">
                  <span className="block font-semibold text-foreground">{name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {on ? `Enabled: the ${name} printout is printed at this branch.` : `Disabled: no ${name} printout is printed at this branch.`}
                  </span>
                </span>
                <Switch id={`print-enabled-${key}`} checked={on} onCheckedChange={(checked) => change(key, { enabled: checked })} />
              </label>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="templates-title">
        <h2 id="templates-title" className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">Printout Templates</h2>
        <div className="divide-y divide-border border-y border-border">
          {PRINT_DESTINATIONS.map(({ key, template, printer }) => (
            <div key={key} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <FileText aria-hidden="true" className="size-5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <h3 className="font-semibold text-foreground">{template}{printoutOn(key, value) ? "" : " · Disabled"}</h3>
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Printer aria-hidden="true" className="size-3.5 shrink-0" /> <span className="break-all">{value[key].mode === "web" ? `Web printer · ${value[key].printerAddress || "Address not set"}` : (appAvailable ? assignments?.[key]?.printerName : value[key].printerName) || `${printer} not set`} · {value[key].paperWidth}</span>
                  </p>
                </div>
              </div>
              <Button type="button" variant="outline" className="h-12 px-4" aria-label={`Edit ${template}`} onClick={() => { setPrinterError(false); setTestResult(null); setEditing(key); }}>
                <FileText /> Edit template
              </Button>
            </div>
          ))}
        </div>
      </section>
      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>{destination?.template ?? "Printout Template"}</DialogTitle></DialogHeader>
          {editing && destination ? (
            <div className="grid min-w-0 gap-6 md:grid-cols-2">
              <div className="space-y-4">
                <SelectField id="print-paper" label="Paper size" value={value[editing].paperWidth} onChange={(event) => {
                  const width = event.target.value;
                  if (width === "58mm" || width === "80mm" || width === "A4") change(editing, { paperWidth: width });
                }}>
                  <option value="58mm">58mm</option><option value="80mm">80mm</option><option value="A4">A4</option>
                </SelectField>
                <TextField id="print-heading" label="Heading" value={value[editing].heading} maxLength={80} onChange={(event) => change(editing, { heading: event.target.value })} />
                <TextField id="print-footer" label="Footer" optional value={value[editing].footer} maxLength={200} onChange={(event) => change(editing, { footer: event.target.value })} />
                <label htmlFor="print-preview" className="flex min-h-12 cursor-pointer items-center gap-3 font-medium">
                  <Checkbox id="print-preview" checked={value[editing].printPreview === true} onCheckedChange={(checked) => change(editing, { printPreview: checked === true })} />
                  Print preview
                </label>
                <p className="text-sm text-muted-foreground">On: show the print popup. Off: print directly to the assigned printer, without a browser fallback.</p>
                <label htmlFor="print-logo" className="flex cursor-pointer items-center gap-3 py-2 font-medium">
                  <Checkbox id="print-logo" checked={value[editing].showLogo} onCheckedChange={(checked) => change(editing, { showLogo: checked === true })} />
                  Show company logo
                </label>
                <label htmlFor="print-qr-code" className="flex min-h-12 cursor-pointer items-center gap-3 font-medium">
                  <Checkbox id="print-qr-code" checked={value[editing].printQrCode === true} onCheckedChange={(checked) => change(editing, { printQrCode: checked === true })} />
                  Print QRCode
                </label>
                <SelectField id="qr-code-place" label="QRCode Place" value={value[editing].qrCodePlace ?? "bottom"} disabled={value[editing].printQrCode !== true} onChange={(event) => {
                  const place = event.target.value;
                  if (place === "top" || place === "bottom") change(editing, { qrCodePlace: place });
                }}>
                  <option value="top">Top</option><option value="bottom">Bottom</option>
                </SelectField>
                <p className="text-sm text-muted-foreground">QR codes contain the seller, VAT number, sale date, Net Total and tax. This template preview uses sample invoice values; actual receipts use the saved sale.</p>
                {(value[editing].printPreview === true || ((directAvailable || appAvailable) && value[editing].mode !== "web")) ? <Button type="button" variant="outline" className="h-12 w-full" disabled={testing || printing || (value[editing].printPreview !== true && !(appAvailable ? assignments?.[editing] : value[editing].printerName))} onClick={() => void testPrint()}>
                  <Printer /> {testing || printing ? "Printing…" : "Test print"}
                </Button> : null}
                {(directAvailable || appAvailable) && value[editing].mode !== "web" && !(appAvailable ? assignments?.[editing] : value[editing].printerName) ? <p className="text-sm text-muted-foreground">Choose the {destination.printer} above to print directly.</p> : null}
                {value[editing].mode === "web" ? <p className="text-sm text-muted-foreground">Web printer: {value[editing].printerAddress || "Address not set"}. Automatic printing is not connected; use the browser print window below.</p> : null}
                {testResult ? <p role={testResult.ok ? "status" : "alert"} className={testResult.ok ? "text-sm font-medium text-foreground" : "text-sm font-medium text-destructive"}>{testResult.text}</p> : null}
                {appAvailable ? null : <Button type="button" variant="ghost" className="h-12 w-full" disabled={printing} onClick={() => void printPreview()}>
                  <Printer /> {printing ? "Opening print window…" : directAvailable ? "Print with Windows window" : "Print with browser window"}
                </Button>}
                {printerError ? <p role="alert" data-testid="print-window-error" className="text-sm font-medium text-destructive">The print window could not be opened. Please try again.</p> : null}
                <Button type="button" className="h-12 w-full" onClick={() => setEditing(null)}>Done</Button>
              </div>
              <div className="min-w-0">
                <h3 className="mb-2 text-sm font-semibold text-muted-foreground">Preview</h3>
                <div ref={previewRef} aria-label={`${destination.template} preview`} className="border border-border bg-background p-5 font-mono text-xs text-foreground shadow-sm">
                  {value[editing].printQrCode && value[editing].qrCodePlace === "top" ? <QrPlacementPreview company={company} /> : null}
                  <div className="space-y-2 border-b border-dashed border-border pb-4 text-center">
                    {value[editing].showLogo && company.logoUrl ? <img src={company.logoUrl} alt={company.name} className="mx-auto size-12 object-contain" /> : null}
                    <p className="font-bold break-words">{company.name}</p>
                    <p className="font-bold break-words whitespace-pre-wrap">{value[editing].heading}</p>
                  </div>
                  <div className="space-y-2 py-3">
                    <p>Order: —</p><p>Date: —</p><p>Table / Takeaway: —</p>
                    {editing !== "kitchen" ? <><p>Customer: —</p><p>Mobile: —</p></> : null}
                  </div>
                  <div className="flex justify-between gap-2 border-y border-dashed border-border py-3 font-bold">
                    <span>Item</span><span>Qty</span>{editing === "pos" ? <span>Amount</span> : null}
                  </div>
                  <div className="min-h-16 border-b border-dashed border-border" />
                  <div className="space-y-2 py-3">
                    {editing === "pos" ? <><p className="flex justify-between">Total <span>—</span></p><p className="flex justify-between">Discount <span>—</span></p><p className="flex justify-between">Tax <span>—</span></p><p className="flex justify-between font-bold">Net Total <span>—</span></p></> : null}
                    {editing === "kitchen" ? <p>Notes: —</p> : null}
                    {editing === "delivery" ? <><p>Delivery address: —</p><p>Received by: —</p><p>Signature: __________</p></> : null}
                  </div>
                  <p className="text-center break-words whitespace-pre-wrap">{value[editing].footer}</p>
                  {value[editing].printQrCode && value[editing].qrCodePlace !== "top" ? <QrPlacementPreview company={company} /> : null}
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
function QrPlacementPreview({ company }: { company: Company }) {
  if (!company.vatRegistrationName?.trim()) {
    return <p className="text-center text-xs text-destructive">Add VAT Registration Name in Company to preview the tax QR.</p>;
  }
  const text = taxInvoiceQr({ ...company, vatRegistrationNumber: company.vatRegistrationNumber || "300000000000003" }, "2026-01-01T00:00:00Z", 115, 15);
  return <div aria-label="QR code placement preview">
    <PrintQrPreview text={text} />
    <p className="text-center text-xs text-muted-foreground">Sample tax QR — not a sale</p>
  </div>;
}
