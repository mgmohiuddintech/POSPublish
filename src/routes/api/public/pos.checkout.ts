import { createFileRoute } from "@tanstack/react-router";

import type { CheckoutInput } from "@/integrations/beanz/types";
import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosCheckoutInput, PosSale } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/checkout")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "checkoutPosOrder",
        summary: "Takes payment and saves the sale; the server prices the order again and refuses a total the cashier did not see.",
        input: PosCheckoutInput,
        output: PosSale,
        handler: async ({ input, supabase, userId }) => {
          const { answered, phoneSale } = await import("@/integrations/beanz/phone-api.server");
          const { checkout, requireBranchAccess } = await import("@/integrations/beanz/supabase-catalog.server");
          const { requireSellingDevice } = await import("@/integrations/beanz/supabase-devices.server");
          const { companyId, branchId, deviceId, ...order } = input;
          return answered(async () => {
            await requireBranchAccess(supabase, companyId, branchId);
            // No mobile device sells until the branch's admin approved it.
            await requireSellingDevice(branchId, deviceId, "sell");
            return phoneSale(await checkout(supabase, userId, companyId, branchId, order as CheckoutInput));
          });
        },
      }),
    ),
  },
});
