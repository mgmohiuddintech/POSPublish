import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { PosShiftList, PosShiftListInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shifts")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listPosShifts",
        summary:
          "Shifts opened between two moments: every cashier's for the company's admin, the caller's own otherwise.",
        input: PosShiftListInput,
        output: PosShiftList,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { listShifts } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(async () => ({
            shifts: await listShifts(supabase, userId, input.companyId, input.branchId, input),
          }));
        },
      }),
    ),
  },
});
