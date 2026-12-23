import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { BranchScope, PosHandover, PosHandoverFixInput, PosHandovers } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shift/handovers")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listPosHandovers",
        summary: "For an admin or manager: the cash handed to a next cashier in the branch that still waits to be confirmed.",
        input: BranchScope,
        output: PosHandovers,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { waitingHandovers } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(async () => ({ handovers: await waitingHandovers(supabase, userId, input.companyId, input.branchId) }));
        },
      }),
      apiPost({
        name: "correctPosHandover",
        summary:
          "An admin or manager sets the cash found in the cash box for a waiting handover, with the reason; the next cashier opens with exactly that amount.",
        input: PosHandoverFixInput,
        output: PosHandover,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { correctHandover } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() =>
            correctHandover(supabase, userId, input.companyId, input.branchId, input.shiftId, { amount: input.amount, reason: input.reason }),
          );
        },
      }),
    ),
  },
});
