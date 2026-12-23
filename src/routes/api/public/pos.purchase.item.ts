import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { PosPurchaseNewItem, PosPurchaseNewItemInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/purchase/item")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "addPosPurchaseItem",
        summary: "Adds a raw material (such as milk or tissue) that is not in the list yet, so it can be put on a purchase; a name the company already has gives that one back.",
        input: PosPurchaseNewItemInput,
        output: PosPurchaseNewItem,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { addRawMaterial } = await import("@/integrations/beanz/supabase-purchases.server");
          const { companyId, branchId, ...rest } = input;
          return answered(async () => ({ material: await addRawMaterial(supabase, userId, companyId, branchId, rest) }));
        },
      }),
    ),
  },
});
