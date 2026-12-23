import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPut } from "@/lib/api-route";
import { PosSettings, PosSettingsInput } from "@/lib/api-schemas/pos";
import { copyPrinting } from "@/pos/printing";

const PHONE_METHODS = ["cash", "visa", "mastercard", "bank_transfer"];

export const Route = createFileRoute("/api/public/pos/settings")({
  server: {
    handlers: apiHandlers(
      apiPut({
        name: "savePosSettings",
        summary: "Saves the settings the phone shows for a branch; the branch's other settings stay as they are. Admins only.",
        input: PosSettingsInput,
        output: PosSettings,
        handler: async ({ input, supabase, userId }) => {
          const { answered, branchSettings, phoneSettings } = await import("@/integrations/beanz/phone-api.server");
          const { saveBranchSettings } = await import("@/integrations/beanz/supabase-admin.server");
          // The ads link is set on the website's Branches page only; one sent by an older build is ignored.
          const { companyId, branchId, enabledPaymentMethods, printing, adsUrl: _ads, ...shown } = input;
          return answered(async () => {
            const saved = await branchSettings(supabase, branchId);
            // Methods the phone has no switch for (Customer balance) keep the website's choice.
            const kept = saved.enabledPaymentMethods.filter((method) => !PHONE_METHODS.includes(method));
            // The phone changes a template's wording, logo and QR choice; its printer and paper stay the website's.
            const before = copyPrinting(saved.printing);
            const templates = printing
              ? { printing: { pos: { ...before.pos, ...printing.pos }, kitchen: { ...before.kitchen, ...printing.kitchen }, delivery: { ...before.delivery, ...printing.delivery } } }
              : {};
            const next = { ...saved, ...shown, ...templates, enabledPaymentMethods: [...enabledPaymentMethods, ...kept] };
            return phoneSettings(await saveBranchSettings(supabase, userId, companyId, branchId, next));
          });
        },
      }),
    ),
  },
});
