import { expect, mock, test } from "bun:test";

mock.module("@react-native-async-storage/async-storage", () => ({ default: { getItem: async () => null, setItem: async () => undefined } }));
mock.module("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-000000000000" }));
mock.module("react-native", () => ({ Platform: { OS: "android", constants: { Brand: "iMin", Model: "D4" } } }));

const { deviceMaySell, suggestedDeviceName, toDeviceState } = await import("./device");

test("only a device the admin approved may sell", () => {
  expect(deviceMaySell("approved")).toBe(true);
  for (const status of ["unknown", "none", "pending", "removed"] as const) expect(deviceMaySell(status)).toBe(false);
});

test("a status this build does not know never sells", () => {
  expect(toDeviceState({ status: "__unknown__", name: "Till" }).status).toBe("unknown");
  expect(toDeviceState({ status: "approved", name: "Till" })).toEqual({ status: "approved", name: "Till" });
});

test("suggests the device's make and model as its name", () => {
  expect(suggestedDeviceName()).toBe("iMin D4");
});
