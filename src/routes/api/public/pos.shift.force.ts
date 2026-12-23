import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { PosForceCloseInput, PosForceShiftInput, PosShift } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shift/force")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosForceShift",
        summary: "For an admin or manager: the figures of another cashier's open shift in the branch, before force closing it.",
        input: PosForceShiftInput,
        output: PosShift,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { forceShift } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() => forceShift(supabase, userId, input.companyId, input.branchId, input.shiftId));
        },
      }),
      apiPost({
        name: "forceClosePosShift",
        summary:
          "An admin or manager closes a shift its cashier left open, with the counted cash, giving the cash to an authorized person or the next cashier.",
        input: PosForceCloseInput,
        output: PosShift,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { forceCloseShift } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() =>
            forceCloseShift(supabase, userId, input.companyId, input.branchId, input.shiftId, {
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
