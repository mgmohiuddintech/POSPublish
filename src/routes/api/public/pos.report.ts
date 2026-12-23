import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { PosReport, PosReportInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/report")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosReport",
        summary: "Sales and stock history between two moments: every branch for the company's admin, the open branch otherwise.",
        input: PosReportInput,
        output: PosReport,
        handler: async ({ input, supabase, userId }) => {
          const { phoneReport } = await import("@/integrations/beanz/phone-api.server");
          return phoneReport(supabase, userId, input.companyId, input.branchId, input);
        },
      }),
    ),
  },
});
