import { createFileRoute } from "@tanstack/react-router";

import type { OrderDraft } from "@/integrations/beanz/types";
import { apiHandlers, apiPost } from "@/lib/api-route";
import { BranchScope, PosDraft, PosHeldOrder } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/hold")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "holdPosOrder",
        summary: "Holds the open order at the branch.",
        input: BranchScope.extend({ draft: PosDraft }),
        output: PosHeldOrder,
        handler: async ({ input, supabase, userId }) => {
          const { answered, phoneHeldOrder } = await import("@/integrations/beanz/phone-api.server");
          const { holdOrder } = await import("@/integrations/beanz/supabase-catalog.server");
          return answered(async () =>
            phoneHeldOrder(await holdOrder(supabase, userId, input.companyId, input.branchId, input.draft as OrderDraft)),
          );
        },
      }),
    ),
  },
});
