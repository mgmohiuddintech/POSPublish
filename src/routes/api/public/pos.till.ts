import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { BranchScope, PosTill } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/till")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosTill",
        summary: "Everything a branch's till sells with: settings, menu with stock, offers, discounts, tables and held orders.",
        input: BranchScope,
        output: PosTill,
        handler: async ({ input, supabase }) => {
          const { phoneTill } = await import("@/integrations/beanz/phone-api.server");
          return phoneTill(supabase, input.companyId, input.branchId);
        },
      }),
    ),
  },
});
