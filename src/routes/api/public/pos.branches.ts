import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { PosBranch } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/branches")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listPosBranches",
        summary: "The branches of a company the user may open.",
        input: z.object({ companyId: z.uuid() }),
        output: z.object({ branches: z.array(PosBranch) }),
        handler: async ({ input, supabase, userId }) => {
          const { phoneBranches } = await import("@/integrations/beanz/phone-api.server");
          return { branches: await phoneBranches(supabase, userId, input.companyId) };
        },
      }),
    ),
  },
});
