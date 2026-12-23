import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { CompanyScope, PosAuthenticator, PosAuthenticatorSetup } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/authenticator")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosAuthenticator",
        summary: "Whether the signed-in user may collect cash in the company and has their authenticator set up.",
        input: CompanyScope,
        output: PosAuthenticator,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { authenticatorState } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() => authenticatorState(supabase, userId, input.companyId));
        },
      }),
      apiPost({
        name: "startPosAuthenticator",
        summary: "Gives the signed-in authorized person a new authenticator key, to be confirmed with a code.",
        input: CompanyScope,
        output: PosAuthenticatorSetup,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { startAuthenticator } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(() => startAuthenticator(supabase, userId, input.companyId, userId));
        },
      }),
    ),
  },
});
