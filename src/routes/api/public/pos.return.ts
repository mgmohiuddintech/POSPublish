import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { PosReturnFindInput, PosReturnFound, PosReturnInput, PosSaleReturn } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/return")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "findPosReturnSale",
        summary: "The invoice of the branch a cashier typed, with what is still left to return on it; null when there is none.",
        input: PosReturnFindInput,
        output: PosReturnFound,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { findReturnableSale } = await import("@/integrations/beanz/supabase-returns.server");
          return answered(async () => ({ sale: await findReturnableSale(supabase, userId, input.companyId, input.branchId, input.invoiceNumber) }));
        },
      }),
      apiPost({
        name: "returnPosSale",
        summary:
          "Returns chosen items and quantities of an invoice in the cashier's open shift; the money goes back the way it was paid, and the server refuses a refund total the cashier did not see.",
        input: PosReturnInput,
        output: PosSaleReturn,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { recordReturn } = await import("@/integrations/beanz/supabase-returns.server");
          const { companyId, branchId, ...rest } = input;
          return answered(() => recordReturn(supabase, userId, companyId, branchId, rest));
        },
      }),
    ),
  },
});
