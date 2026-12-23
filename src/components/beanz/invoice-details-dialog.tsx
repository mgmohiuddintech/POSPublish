import { MessageCircle, Printer } from "lucide-react";
import { useRef, useState } from "react";

import { PrintLinesPreview } from "@/components/beanz/print-lines";
import { Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Company, ReportSale, SystemSettings } from "@/integrations/beanz/types";
import { invoiceCopyLines, orderTypeLabel, returnCopyLines, whatsappLink } from "@/pos/invoice-copy";
import { printFailureMessage, sendDirectPrint } from "@/pos/print-job";
import { printTemplatePreview } from "@/pos/printers";
import { DEFAULT_PRINTING } from "@/pos/printing";
import { receiptDate } from "@/pos/receipt";
import { paymentLabel } from "@/pos/reports";
import type { SaleReturn } from "@/pos/returns";
import { formatMoney } from "@/pos/settings";

export type InvoiceDetails = { kind: "sale"; sale: ReportSale } | { kind: "return"; ret: SaleReturn };

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
    <dd className="font-semibold break-words text-foreground">{children}</dd>
  </div>
);

/** Everything saved with one invoice or return, with a printed copy and, for a customer with a mobile, WhatsApp. */
export function InvoiceDetailsDialog({ details, company, branchName, settings, onClose }: {
  details: InvoiceDetails; company: Company; branchName: string; settings: SystemSettings | undefined; onClose: () => void;
}) {
  const preview = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const profile = (settings?.printing ?? DEFAULT_PRINTING).pos;
  const sale = details.kind === "sale" ? details.sale : null;
  const ret = details.kind === "return" ? details.ret : null;
  const number = sale ? sale.invoiceNumber : ret!.returnNumber;
  const lines = sale ? invoiceCopyLines(profile, company, branchName, sale) : returnCopyLines(company, branchName, ret!);
  const whatsapp = sale ? whatsappLink(company, branchName, sale) : null;
  const money = (amount: number) => (sale ? formatMoney(amount, sale.currency) : `${ret!.currency} ${amount.toFixed(2)}`);

  const rows: { name: string; quantity: number; total: number; unitPrice?: number | undefined; note?: string | undefined }[] = sale ? sale.items : ret!.lines;

  async function print() {
    setPrinting(true);
    setResult(null);
    try {
      if (profile.printPreview === true) {
        if (!preview.current) throw new Error("The copy preview is unavailable. Please try again.");
        await printTemplatePreview(preview.current, profile.paperWidth, `Copy ${number}`);
        setResult({ ok: true, text: "Opened the print window." });
      } else {
        setResult({ ok: true, text: `Copy sent to ${await sendDirectPrint("pos", profile, company, lines)}.` });
      }
    } catch (error) {
      setResult({ ok: false, text: `The copy did not print. ${printFailureMessage(error)}` });
    } finally {
      setPrinting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !printing) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{sale ? "Invoice" : "Sales return"} <span data-testid="details-number">{number}</span></DialogTitle>
          <DialogDescription>{company.name} · {branchName}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-border p-4 sm:grid-cols-3">
              <Fact label="Date">{receiptDate(sale ? sale.soldAt : ret!.returnedAt)}</Fact>
              <Fact label="Cashier">{sale ? sale.cashierName : ret!.cashierName}</Fact>
              {sale ? (
                <>
                  <Fact label="Customer">{sale.customerName || "Walk-in Customer"}</Fact>
                  <Fact label="Mobile">{sale.customerMobile || "—"}</Fact>
                  <Fact label="Order">{orderTypeLabel(sale.orderType) || "—"}</Fact>
                  <Fact label="Table">{sale.tableName || "—"}</Fact>
                </>
              ) : (
                <>
                  <Fact label="Invoice">{ret!.invoiceNumber}</Fact>
                  <Fact label="Reason">{ret!.reason}</Fact>
                  {ret!.note.trim() ? <Fact label="Note">{ret!.note}</Fact> : null}
                </>
              )}
            </dl>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm" data-testid="details-items">
                <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-medium">Item</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Qty</th>
                    {sale ? <th scope="col" className="px-3 py-2.5 text-right font-medium">Price</th> : null}
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((item, index) => (
                    <tr key={index}>
                      <td className="px-3 py-2.5 font-medium">
                        {item.name}
                        {item.note ? <span className="block text-xs text-muted-foreground">{item.note}</span> : null}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{item.quantity}</td>
                      {sale ? <td className="px-3 py-2.5 text-right tabular-nums">{item.unitPrice !== undefined ? item.unitPrice.toFixed(2) : "—"}</td> : null}
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{item.total.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="space-y-1.5 rounded-xl border border-border p-4 text-sm">
              {sale ? (
                <>
                  <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Total</dt><dd className="tabular-nums">{money(sale.subtotal)}</dd></div>
                  {sale.discount > 0 ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums">-{money(sale.discount)}</dd></div> : null}
                  <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Tax{sale.taxPercent === undefined ? "" : ` ${sale.taxPercent}%`}</dt><dd className="tabular-nums">{money(sale.tax)}</dd></div>
                  <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-bold"><dt>Net Total</dt><dd className="tabular-nums" data-testid="details-total">{money(sale.total)}</dd></div>
                  {sale.payments.map((payment, index) => (
                    <div key={index} className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Paid by {paymentLabel(payment.name)}{payment.reference ? ` · ${payment.reference}` : ""}</dt>
                      <dd className="tabular-nums">{money(payment.amount)}</dd>
                    </div>
                  ))}
                  {sale.returned > 0 ? <div className="flex justify-between gap-3 font-medium text-destructive"><dt>Returned</dt><dd className="tabular-nums">-{money(sale.returned)}</dd></div> : null}
                  {sale.note ? <p className="pt-1 text-muted-foreground">Note: {sale.note}</p> : null}
                </>
              ) : (
                <>
                  <div className="flex justify-between gap-3 text-base font-bold"><dt>Money given back</dt><dd className="tabular-nums" data-testid="details-total">{money(ret!.total)}</dd></div>
                  {ret!.refunds.map((refund, index) => (
                    <div key={index} className="flex justify-between gap-3"><dt className="text-muted-foreground">By {refund.name}</dt><dd className="tabular-nums">{money(refund.amount)}</dd></div>
                  ))}
                </>
              )}
            </dl>
          </div>
          <div className="min-w-0">
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Printed copy</p>
            <PrintLinesPreview ref={preview} label="Copy" lines={lines} logoUrl={profile.showLogo ? company.logoUrl : undefined} logoAlt={company.name} />
          </div>
        </div>
        {result ? <p role={result.ok ? "status" : "alert"} className={`text-sm font-medium ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.text}</p> : null}
        {sale && !whatsapp ? (
          <p className="text-sm text-muted-foreground">
            {sale.customerMobile ? "WhatsApp needs this customer's mobile with its country code." : "This invoice has no customer mobile number, so it cannot be sent by WhatsApp."}
          </p>
        ) : null}
        <DialogFooter className="gap-2">
          {whatsapp ? (
            <Button asChild variant="outline" className="h-12 px-5">
              <a href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle /> Send by WhatsApp</a>
            </Button>
          ) : null}
          <Button className="h-12 px-5" disabled={printing} onClick={() => void print()}>
            {printing ? <Spinner className="size-5" /> : <Printer />} {printing ? "Printing…" : "Print copy"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
