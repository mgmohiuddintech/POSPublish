import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosHandoverTakeBackInput, PosShift } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shift/takeback")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "takeBackPosHandover",
        summary:
          "The closing cashier takes back the cash the next cashier has not confirmed yet; the close is undone and the same shift carries on.",
        input: PosHandoverTakeBackInput,
        output: PosShift,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { takeBackHandover } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() => takeBackHandover(supabase, userId, input.companyId, input.branchId, input.shiftId, input.deviceId));
        },
      }),
    ),
  },
});
