import { arabicName } from "@/lib/i18n";
import { useEffect, useRef } from "react";

import { useToast } from "@/components/ui/Toast";
import { printSale, printsAfterSale } from "@/lib/pos/print-sale";
import { usePos } from "@/lib/pos/store";
import { pictureUri } from "@/lib/pos/till";

/**
 * Print direct: when the branch prints without showing the print slip, each new sale prints its receipt and
 * kitchen order at once and the cashier stays on the till. Draws nothing.
 */
export function DirectPrint() {
  const pos = usePos();
  const toast = useToast();
  const sale = pos.lastSale;
  const direct = pos.settings.checkoutPrintMode === "direct";
  const printed = useRef<string | null>(sale?.id ?? null);
  const latest = useRef(pos);
  latest.current = pos;

  useEffect(() => {
    if (!sale || printed.current === sale.id) return;
    printed.current = sale.id;
    if (!direct) return;
    const { company, branch, settings } = latest.current;
    const place = {
      companyName: company?.name ?? "",
      branchName: branch?.name ?? "",
      vatRegistrationNumber: company?.vatRegistrationNumber ?? "",
      vatRegistrationName: company?.vatRegistrationName ?? "",
      logo: pictureUri(company?.logo),
      arabicName,
    };
    void (async () => {
      const wanted = await printsAfterSale(settings.printing);
      if (wanted.length === 0) {
        toast.show({ message: `${sale.invoiceNumber} saved. No printer is chosen on this device, so nothing printed.` });
        return;
      }
      const problems = await printSale(sale, wanted, place, settings.printing);
      // The sale is saved either way; a printout that failed is said, never passed over.
      toast.show({ message: problems.length > 0 ? `${sale.invoiceNumber} saved. ${problems.join(" ")}` : `${sale.invoiceNumber} saved and printed` });
    })();
  }, [sale, direct, toast]);
  return null;
}
