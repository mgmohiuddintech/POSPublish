import { createFileRoute } from "@tanstack/react-router";

import { apiDelete, apiHandlers, apiPost } from "@/lib/api-route";
import { PosPurchase, PosPurchaseFileInput, PosPurchaseFileRemoveInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/purchase/file")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "attachPosPurchaseFile",
        summary: "Keeps a picture or PDF of the supplier's bill with a saved purchase (up to 5 per purchase). Answers the purchase as it is now.",
        input: PosPurchaseFileInput,
        output: PosPurchase,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { attachPurchaseFile } = await import("@/integrations/beanz/supabase-purchases.server");
          const bytes = Uint8Array.from(atob(input.data), (char) => char.charCodeAt(0));
          return answered(() => attachPurchaseFile(supabase, userId, input.companyId, input.purchaseId, { name: input.name, type: input.type, bytes }));
        },
      }),
      apiDelete({
        name: "removePosPurchaseFile",
        summary: "Takes an attachment off a saved purchase. Answers the purchase as it is now.",
        input: PosPurchaseFileRemoveInput,
        output: PosPurchase,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { removePurchaseAttachment } = await import("@/integrations/beanz/supabase-purchases.server");
          return answered(() => removePurchaseAttachment(supabase, userId, input.companyId, input.purchaseId, input.attachmentId));
        },
      }),
    ),
  },
});
