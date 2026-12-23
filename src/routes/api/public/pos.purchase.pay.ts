import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosPurchase, PosPurchasePayInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/purchase/pay")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "payPosPurchase",
        summary: "Pays some or all of what a saved purchase still owes its supplier; cash comes out of an open shift of the purchase's branch. Answers the purchase as it is now.",
        input: PosPurchasePayInput,
        output: PosPurchase,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { payPurchase } = await import("@/integrations/beanz/supabase-purchases.server");
          const { companyId, purchaseId, shiftId, ...payment } = input;
          return answered(() => payPurchase(supabase, userId, companyId, purchaseId, { ...payment, ...(shiftId ? { shiftId } : {}) }));
        },
      }),
    ),
  },
});
