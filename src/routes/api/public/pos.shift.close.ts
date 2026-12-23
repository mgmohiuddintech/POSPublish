import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosShift, PosShiftCloseInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shift/close")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "closePosShift",
        summary:
          "Closes the cashier's open shift with the cash they counted; the answer carries the expected cash and the difference.",
        input: PosShiftCloseInput,
        output: PosShift,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { closeShift } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() =>
            closeShift(supabase, userId, input.companyId, input.branchId, {
              countedCash: input.countedCash,
              note: input.note ?? "",
              handover: input.handover,
            }),
          );
        },
      }),
    ),
  },
});
