// This device's own id, made once and kept on the device so the server can tell it from other devices. It is not a
// POS record: the server keeps only a fingerprint of it, and a device sells only after the admin approved it.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

const KEY = "beanzpos.device.id";
let known: Promise<string> | null = null;

export function deviceId(): Promise<string> {
  known ??= (async () => {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved && saved.length >= 16) return saved;
    const made = Crypto.randomUUID();
    await AsyncStorage.setItem(KEY, made);
    return made;
  })().catch((problem: unknown) => {
    known = null;
    throw problem;
  });
  return known;
}

export const DEVICE_PLATFORM: "android" | "ios" | "web" = Platform.OS === "android" ? "android" : Platform.OS === "ios" ? "ios" : "web";

/** A name the admin can recognise the device by; staff can change it before asking. */
export function suggestedDeviceName(): string {
  if (Platform.OS === "android") {
    const made = Platform.constants as { Brand?: string; Model?: string };
    return [made.Brand, made.Model].filter(Boolean).join(" ").slice(0, 60) || "Android device";
  }
  return Platform.OS === "ios" ? "iPhone or iPad" : "Preview in a browser";
}

/** unknown: the server has not answered yet. Only "approved" may sell. */
export type DeviceStatus = "unknown" | "none" | "pending" | "approved" | "removed";
export interface DeviceState {
  status: DeviceStatus;
  name: string;
}

export const deviceMaySell = (status: DeviceStatus) => status === "approved";

/** The server's answer as the till understands it; a status this build does not know never sells. */
export function toDeviceState(answer: { status: string; name: string }): DeviceState {
  const status = (["none", "pending", "approved", "removed"] as const).find((item) => item === answer.status) ?? "unknown";
  return { status, name: answer.name };
}

export const DEVICE_NOT_VERIFIED = "This device is not verified to sell yet.";
