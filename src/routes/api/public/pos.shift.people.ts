import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { PosShiftPeople, PosShiftPeopleInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shift/people")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosShiftPeople",
        summary:
          "Who the cashier may hand the drawer's cash to when closing: authorized persons, and the branch's other users.",
        input: PosShiftPeopleInput,
        output: PosShiftPeople,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { shiftPeople } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() => shiftPeople(supabase, userId, input.companyId, input.branchId, input.shiftId));
        },
      }),
    ),
  },
});
