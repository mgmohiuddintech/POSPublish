import { createFileRoute } from "@tanstack/react-router";

import type { OfflineSale } from "@/integrations/beanz/types";
import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosOfflineSaleInput, PosOfflineSaleResult } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/sync")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "syncPosOfflineSale",
        summary: "Saves a sale the till made without internet, once, under the number printed on its receipt.",
        input: PosOfflineSaleInput,
        output: PosOfflineSaleResult,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { recordOfflineSale, requireBranchAccess } = await import("@/integrations/beanz/supabase-catalog.server");
          const { requireSellingDevice } = await import("@/integrations/beanz/supabase-devices.server");
          return answered(async () => {
            await requireBranchAccess(supabase, input.companyId, input.branchId);
            await requireSellingDevice(input.branchId, input.deviceId, "sync");
            return recordOfflineSale(supabase, userId, input.companyId, input.branchId, input.sale as OfflineSale);
          });
        },
      }),
    ),
  },
});
