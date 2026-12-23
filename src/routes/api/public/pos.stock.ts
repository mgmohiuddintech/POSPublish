import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosStockInput, PosStockResult } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/stock")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "changePosStock",
        summary: "Stock In or Stock Out for one item at the branch. Admins only.",
        input: PosStockInput,
        output: PosStockResult,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { applyStockChange } = await import("@/integrations/beanz/supabase-catalog.server");
          const { companyId, branchId, ...change } = input;
          return answered(async () => {
            const saved = await applyStockChange(supabase, userId, companyId, branchId, change);
            return { reference: saved.reference, stockChange: saved.stockChange, stockAfter: saved.stockAfter };
          });
        },
      }),
    ),
  },
});
