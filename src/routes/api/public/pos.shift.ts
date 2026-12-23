import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { PosShift, PosShiftOpenInput, PosShiftState, PosShiftStateInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/shift")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosShift",
        summary:
          "The signed-in cashier's own open shift in the branch, with its sales so far; null when none is open.",
        input: PosShiftStateInput,
        output: PosShiftState,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { currentShift, deviceShift, incomingCash, outgoingCash } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(async () => {
            const shift = await currentShift(supabase, userId, input.companyId, input.branchId);
            return {
              shift,
              // Cash handed over is confirmed when opening, so it matters only while no shift is open.
              incoming: shift ? null : await incomingCash(supabase, userId, input.companyId, input.branchId),
              outgoing: shift ? null : await outgoingCash(supabase, userId, input.companyId, input.branchId),
              deviceShift:
                shift || !input.deviceId
                  ? null
                  : await deviceShift(supabase, userId, input.companyId, input.branchId, input.deviceId),
            };
          });
        },
      }),
      apiPost({
        name: "openPosShift",
        summary:
          "Opens the cashier's shift with the cash in the drawer, or with the cash a previous cashier handed over; a shift already open is given back unchanged.",
        input: PosShiftOpenInput,
        output: PosShift,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { currentShift, incomingCash, openShift } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(async () => {
            // Cash handed over waits to be confirmed: the cashier does not open with a typed amount instead.
            if (
              !input.fromShiftId &&
              !(await currentShift(supabase, userId, input.companyId, input.branchId)) &&
              (await incomingCash(supabase, userId, input.companyId, input.branchId))
            )
              throw new Error("handover_changed");
            return openShift(supabase, userId, input.companyId, input.branchId, input.openingCash, input.fromShiftId, input.deviceId);
          });
        },
      }),
    ),
  },
});
