import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { deliverInvoiceFile } from "@/pos/invoice-export";
import { masterWorkbook, type MasterCell } from "@/pos/master-export";

/** Saves a list as an Excel file: `rows` is asked for at the click, so the file holds what is on record then. */
export function ExportExcelButton({ sheet, filename, rows, disabled = false }: { sheet: string; filename: string; rows: () => MasterCell[][]; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  // The Excel writer is fetched ahead, so the click itself is quick enough for the browser to allow the download.
  useEffect(() => void import("write-excel-file/universal-single-thread").catch(() => undefined), []);
  const save = async () => {
    setBusy(true);
    try {
      await deliverInvoiceFile(await masterWorkbook(sheet, rows()), filename);
    } catch {
      toast.error("The Excel file could not be made. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="outline" className="h-12 px-4" disabled={disabled || busy} onClick={() => void save()}>
      <Download /> {busy ? "Preparing…" : "Export Excel"}
    </Button>
  );
}
