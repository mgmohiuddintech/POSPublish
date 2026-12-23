import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { PosSession } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/session")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosSession",
        summary: "The signed-in user and the companies they may open.",
        output: PosSession,
        handler: async ({ supabase, userId }) => {
          const { phoneSession } = await import("@/integrations/beanz/phone-api.server");
          return phoneSession(supabase, userId);
        },
      }),
    ),
  },
});
