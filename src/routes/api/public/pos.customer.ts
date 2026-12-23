import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { PosCustomerKeepInput, PosCustomerKept, PosCustomerLookup, PosCustomerLookupInput } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/customer")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "findPosCustomer",
        summary: "The name of the company's customer with this mobile number, for Customer Details; found is false when there is none.",
        input: PosCustomerLookupInput,
        output: PosCustomerLookup,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { findCustomerByMobile } = await import("@/integrations/beanz/supabase-catalog.server");
          // Only someone who works at the company may look its customers up, and only the name comes back.
          const customer = await answered(() => findCustomerByMobile(supabase, userId, input.companyId, input.mobile));
          return { found: customer !== null, name: customer?.name ?? "" };
        },
      }),
      apiPost({
        name: "keepPosCustomer",
        summary: "Continue in Customer Details: uses the customer who has this mobile number, or saves a new number with its name as a customer.",
        input: PosCustomerKeepInput,
        output: PosCustomerKept,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { keepCustomerByMobile } = await import("@/integrations/beanz/supabase-catalog.server");
          return answered(() => keepCustomerByMobile(supabase, userId, input.companyId, input.mobile, input.name));
        },
      }),
    ),
  },
});
