import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosAuthenticator, PosAuthenticatorConfirmInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/authenticator/confirm")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "confirmPosAuthenticator",
        summary: "Turns the signed-in user's new authenticator on once they type a code it shows.",
        input: PosAuthenticatorConfirmInput,
        output: PosAuthenticator,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { confirmAuthenticator } = await import("@/integrations/beanz/supabase-shifts.server");
          return answered(async () => {
            await confirmAuthenticator(supabase, userId, input.companyId, userId, input.code);
            return { allowed: true, ready: true };
          });
        },
      }),
    ),
  },
});
