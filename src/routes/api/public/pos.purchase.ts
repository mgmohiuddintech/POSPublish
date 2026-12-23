import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { PosPurchase, PosPurchaseInput, PosPurchaseListInput, PosPurchases } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/purchase")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listPosPurchases",
        summary: "The purchases of a date range (both dates included): every branch of the company for its admin, the open branch otherwise.",
        input: PosPurchaseListInput,
        output: PosPurchases,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { listPurchases } = await import("@/integrations/beanz/supabase-purchases.server");
          return answered(async () => ({ purchases: await listPurchases(supabase, userId, input.companyId, input.branchId, { from: input.from, to: input.to }) }));
        },
      }),
      apiPost({
        name: "recordPosPurchase",
        summary:
          "Saves a purchase of raw materials from a supplier: cash payments come out of the chosen open shifts' cash boxes; the server refuses a Net Total the user did not see.",
        input: PosPurchaseInput,
        output: PosPurchase,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { recordPurchase } = await import("@/integrations/beanz/supabase-purchases.server");
          const { companyId, branchId, payments, pricesIncludeTax, lines, ...rest } = input;
          // The rules take a payment with the cash box left out, never as undefined.
          const clean = payments.map(({ shiftId, ...payment }) => ({ ...payment, ...(shiftId ? { shiftId } : {}) }));
          const lined = lines.map((line) => ({ ...line, taxIncluded: line.taxIncluded ?? pricesIncludeTax ?? false }));
          return answered(() => recordPurchase(supabase, userId, companyId, branchId, { ...rest, lines: lined, payments: clean }));
        },
      }),
    ),
  },
});
