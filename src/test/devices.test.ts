import { describe, expect, it } from "vitest";

import { deviceMaySell, deviceMaySync } from "@/pos/devices";

describe("mobile device verification", () => {
  it("lets only an approved device sell", () => {
    expect(deviceMaySell("approved")).toBe(true);
    for (const status of ["pending", "removed", "none", null, undefined] as const) expect(deviceMaySell(status)).toBe(false);
  });

  it("saves offline sales of a device that was approved, even after it was removed, and never of one that was not", () => {
    expect(deviceMaySync({ status: "approved", approvedAt: "2026-12-19T10:00:00Z" })).toBe(true);
    expect(deviceMaySync({ status: "removed", approvedAt: "2026-12-19T10:00:00Z" })).toBe(true);
    expect(deviceMaySync({ status: "removed", approvedAt: null })).toBe(false);
    expect(deviceMaySync({ status: "pending", approvedAt: null })).toBe(false);
    expect(deviceMaySync(null)).toBe(false);
  });
});
