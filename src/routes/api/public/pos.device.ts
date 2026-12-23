import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers, apiPost } from "@/lib/api-route";
import { PosDevice, PosDeviceRegisterInput, PosDeviceScope } from "@/lib/api-schemas/pos";

export const Route = createFileRoute("/api/public/pos/device")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getPosDevice",
        summary: "Whether this device may sell in the branch: not registered, waiting for the admin, approved or removed.",
        input: PosDeviceScope,
        output: PosDevice,
        handler: async ({ input, supabase }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { deviceState } = await import("@/integrations/beanz/supabase-devices.server");
          return answered(() => deviceState(supabase, input.companyId, input.branchId, input.deviceId));
        },
      }),
      apiPost({
        name: "registerPosDevice",
        summary: "Registers this device under the branch's licence key; it sells only after the admin approves it.",
        input: PosDeviceRegisterInput,
        output: PosDevice,
        handler: async ({ input, supabase, userId }) => {
          const { answered } = await import("@/integrations/beanz/phone-api.server");
          const { registerDevice } = await import("@/integrations/beanz/supabase-devices.server");
          const { companyId, branchId, ...device } = input;
          return answered(() => registerDevice(supabase, userId, companyId, branchId, device));
        },
      }),
    ),
  },
});
