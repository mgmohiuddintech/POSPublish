import { Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { SelectField } from "@/components/beanz/field";
import { PrintLinesPreview } from "@/components/beanz/print-lines";
import { Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Branch, Company, OrderDraft, PrintDestination, SystemSettings } from "@/integrations/beanz/types";
import { canPrintDemoOrder, demoOrderLines } from "@/pos/demo-printing";
import type { OrderPricing } from "@/pos/order";
import { printFailureMessage, sendDirectPrint } from "@/pos/print-job";
import { DEFAULT_PRINTING, PRINT_DESTINATIONS, printoutOn } from "@/pos/printing";
import { printTemplatePreview } from "@/pos/printers";

export function DemoOrderPrint({ demo, open, onClose, company, branch, order, pricing, settings }: {
  demo: boolean; open: boolean; onClose: () => void; company: Company; branch: Branch;
  order: OrderDraft; pricing: OrderPricing; settings: SystemSettings;
}) {
  const [destination, setDestination] = useState<PrintDestination>("pos");
  const [printing, setPrinting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const directStarted = useRef(false);
  const profile = (settings.printing ?? DEFAULT_PRINTING)[destination];
  const previewMode = profile.printPreview === true;
  const lines = demoOrderLines(destination, profile, company, branch, order, pricing, settings.currency);

  function report(next: { ok: boolean; text: string }) {
    setResult(next);
    if (!previewMode) {
      if (next.ok) toast.success(next.text);
      else toast.error(next.text);
    }
  }

  async function print() {
    if (printing || !canPrintDemoOrder(demo, order)) return;
    setPrinting(true);
    setResult(null);
    try {
      if (profile.printPreview === true) {
        if (!preview.current) throw new Error("The print preview is unavailable. Please try again.");
        await printTemplatePreview(preview.current, profile.paperWidth, "Demo order · Not a sale");
        report({ ok: true, text: "Opened the print window." });
        return;
      }
      const printer = await sendDirectPrint(destination, profile, company, lines);
      report({ ok: true, text: `Sent to ${printer}.` });
    } catch (error) {
      report({ ok: false, text: printFailureMessage(error) });
    } finally {
      setPrinting(false);
    }
  }

  // Cart Print is the explicit action. Direct mode sends immediately; only preview mode opens a dialog.
  useEffect(() => {
    if (!open) {
      directStarted.current = false;
      return;
    }
    if (!demo || previewMode || directStarted.current) return;
    directStarted.current = true;
    void print().finally(onClose);
    // The order snapshot and callback belong to this explicit opening; the ref prevents repeat jobs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, demo, previewMode, onClose]);

  if (!demo || !previewMode) return null;
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !printing) { setResult(null); onClose(); } }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Print demo order</DialogTitle></DialogHeader>
        <SelectField id="demo-print-template" label="Printout template" value={destination} disabled={printing} onChange={(event) => {
          const next = event.target.value;
          if (next === "pos" || next === "kitchen" || next === "delivery") { setDestination(next); setResult(null); }
        }}>
          {PRINT_DESTINATIONS.filter((item) => printoutOn(item.key, settings.printing)).map((item) => <option key={item.key} value={item.key}>{item.template}</option>)}
        </SelectField>
        <PrintLinesPreview ref={preview} label="Demo order printout" lines={lines} logoUrl={profile.showLogo ? company.logoUrl : undefined} logoAlt={company.name} />
        {result ? <p role={result.ok ? "status" : "alert"} className={`text-sm font-medium ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.text}</p> : null}
        <Button className="h-13 w-full text-base" disabled={printing || !canPrintDemoOrder(demo, order)} onClick={() => void print()}>
          {printing ? <Spinner className="size-5" /> : <Printer />} {printing ? "Printing…" : "Print demo order"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}