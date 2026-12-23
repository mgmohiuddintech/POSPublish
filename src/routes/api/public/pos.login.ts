import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPut } from "@/lib/api-route";
import { PosLoginTemplateInput, PosTheme } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/login")({
  server: {
    handlers: apiHandlers(
      apiPut({
        name: "savePosLoginTemplate",
        summary: "Saves the app's sign-in screen template (layout, picture and footer) for every till. System admin only.",
        input: PosLoginTemplateInput,
        output: PosTheme,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { saveLoginTemplate } = await import("@/integrations/beanz/supabase-system.server");
          const { image, ...rest } = input;
          return answered(() => saveLoginTemplate(supabase, userId, { ...rest, ...(image === undefined ? {} : { image }) }));
        },
      }),
    ),
  },
});
