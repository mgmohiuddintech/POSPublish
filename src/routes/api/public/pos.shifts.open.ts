import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { CompanyScope, PosOpenShifts } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shifts/open")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listPosOpenShifts",
        summary: "For an admin or manager: the company's branches they may see that have a shift open right now, with each open shift's figures.",
        input: CompanyScope,
        output: PosOpenShifts,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { openShifts } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(async () => ({ branches: await openShifts(supabase, userId, input.companyId) }));
        },
      }),
    ),
  },
});
