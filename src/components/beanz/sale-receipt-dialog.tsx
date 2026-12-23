import { isOfflineInvoice } from "@/pos/offline";
import { CircleCheck, Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PrintLinesPreview } from "@/components/beanz/print-lines";
import { Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Branch, Company, Sale, SystemSettings } from "@/integrations/beanz";
import { paymentLabel } from "@/pos/checkout";
import { printFailureMessage, sendDirectPrint } from "@/pos/print-job";
import { printTemplatePreview } from "@/pos/printers";
import { DEFAULT_PRINTING } from "@/pos/printing";
import { saleReceiptLines } from "@/pos/receipt";
import { formatMoney } from "@/pos/settings";

/**
 * Shown after a sale is saved: the change to give back and the receipt. With Print preview off the
 * receipt goes straight to the POS printer once; with it on, the cashier presses Print receipt to
 * open the print window (browsers block a print window nobody pressed for).
 */
export function SaleReceiptDialog({ sale, company, branch, settings, onClose }: {
  sale: Sale | null; company: Company; branch: Branch; settings: SystemSettings; onClose: () => void;
}) {
  const [printing, setPrinting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const printedFor = useRef<string | null>(null);
  const directCheckout = settings.checkoutPrintMode === "direct";
  const configuredProfile = (settings.printing ?? DEFAULT_PRINTING).pos;
  const profile = directCheckout ? { ...configuredProfile, printPreview: false } : configuredProfile;
  const previewMode = profile.printPreview === true;

  async function print(current: Sale, announce: boolean, closeAfter = false) {
    setPrinting(true);
    setResult(null);
    try {
      let text: string;
      if (previewMode) {
        if (!preview.current) throw new Error("The receipt preview is unavailable. Please try again.");
        await printTemplatePreview(preview.current, profile.paperWidth, `Receipt ${current.invoiceNumber}`);
        text = "Opened the print window.";
      } else {
        const lines = saleReceiptLines(profile, company, branch, current);
        text = `Receipt sent to ${await sendDirectPrint("pos", profile, company, lines)}.`;
      }
      setResult({ ok: true, text });
      if (announce) toast.success(text);
    } catch (error) {
      const text = `The sale is saved, but the receipt did not print. ${printFailureMessage(error)}`;
      setResult({ ok: false, text });
      if (announce) toast.error(text, directCheckout ? {
        duration: 15000,
        action: { label: "Retry print", onClick: () => { void print(current, true); } },
      } : undefined);
    } finally {
      setPrinting(false);
      if (directCheckout && closeAfter) onClose();
    }
  }

  // Direct mode prints each sale once, as soon as it is saved.
  useEffect(() => {
    if (!sale) {
      setResult(null);
      return;
    }
    if (previewMode || printedFor.current === sale.id) return;
    printedFor.current = sale.id;
    void print(sale, true, true);
    // The sale id alone decides; the ref stops a second job for the same sale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sale?.id, previewMode]);

  if (!sale || directCheckout) return null;
  const money = (amount: number) => formatMoney(amount, sale.currency);
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !printing) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CircleCheck aria-hidden="true" className="size-6 text-primary" /> Sale complete</DialogTitle>
          <DialogDescription>
            Invoice <span data-testid="sale-invoice" className="font-semibold text-foreground">{sale.invoiceNumber}</span>{" "}
            {isOfflineInvoice(sale.invoiceNumber) ? "is kept on this device and will be sent when the internet is back." : "has been saved."}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-border px-4 py-3">
            <dt className="text-sm font-medium text-muted-foreground">{sale.payment ? `Paid by ${paymentLabel(sale.payment)}` : "Total"}</dt>
            <dd data-testid="sale-total" className="text-2xl font-bold tabular-nums text-foreground">{money(sale.total)}</dd>
          </div>
          <div className="rounded-lg bg-accent px-4 py-3 text-accent-foreground">
            <dt className="text-sm font-medium">Change to give</dt>
            <dd data-testid="sale-change" className="text-2xl font-bold tabular-nums">{money(sale.payment?.change ?? 0)}</dd>
          </div>
        </dl>
        <PrintLinesPreview ref={preview} label="Receipt" lines={saleReceiptLines(profile, company, branch, sale)}
          logoUrl={profile.showLogo ? company.logoUrl : undefined} logoAlt={company.name} />
        {result ? <p role={result.ok ? "status" : "alert"} className={`text-sm font-medium ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.text}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-14 px-6 text-base" disabled={printing} onClick={() => void print(sale, false)}>
            {printing ? <Spinner className="size-5" /> : <Printer />} {printing ? "Printing…" : "Print receipt"}
          </Button>
          <Button className="h-14 flex-1 px-6 text-base font-semibold" disabled={printing} onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
