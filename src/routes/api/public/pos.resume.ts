import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { BranchScope, PosHeldOrder } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/resume")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "resumePosHeldOrder",
        summary: "Takes a held order off the list and returns it; only one till can resume it.",
        input: BranchScope.extend({ orderId: z.uuid() }),
        output: PosHeldOrder,
        handler: async ({ input, supabase }) => {
          const { answered, phoneHeldOrder } = await import("@/integrations/beanz/phone-api.server");
          const { resumeHeldOrder } = await import("@/integrations/beanz/supabase-catalog.server");
          return answered(async () => phoneHeldOrder(await resumeHeldOrder(supabase, input.companyId, input.branchId, input.orderId)));
        },
      }),
    ),
  },
});
