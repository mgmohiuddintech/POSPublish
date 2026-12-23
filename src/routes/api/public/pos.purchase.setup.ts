import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { BranchScope, PosPurchaseSetup } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/purchase/setup")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosPurchaseSetup",
        summary: "What a new purchase starts from: the company's raw materials, the units, the branch's open cash boxes, its tax and currency.",
        input: BranchScope,
        output: PosPurchaseSetup,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { purchaseSetup } = await import("@/integrations/beanz/supabase-purchases.server");
          return answered(() => purchaseSetup(supabase, userId, input.companyId, input.branchId));
        },
      }),
    ),
  },
});
