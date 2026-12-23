import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPut } from "@/lib/api-route";
import { PosTheme, PosThemeInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/theme")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosTheme",
        summary: "The app's name, logos and colours. Open to everyone: the sign-in screen shows them.",
        public: true,
        output: PosTheme,
        handler: async () => {
          const { loadAppTheme } = await import("@/integrations/beanz/supabase-system.server");
          return loadAppTheme();
        },
      }),
      apiPut({
        name: "savePosTheme",
        summary: "Saves the app's name, logo and colours for every till. System admin only.",
        input: PosThemeInput,
        output: PosTheme,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { saveAppTheme } = await import("@/integrations/beanz/supabase-system.server");
          const { logo, logoLight, ...rest } = input;
          return answered(() => saveAppTheme(supabase, userId, { ...rest, ...(logo === undefined ? {} : { logo }), ...(logoLight === undefined ? {} : { logoLight }) }));
        },
      }),
    ),
  },
});
