// Choosing the system logo from the device's pictures and shrinking it to a small embedded picture.
import { requireOptionalNativeModule } from "expo";
import type * as Manipulator from "expo-image-manipulator";
import type * as Picker from "expo-image-picker";
import { Platform } from "react-native";

import { SYSTEM_LOGO_MAX_CHARS, SYSTEM_LOGO_SIZE } from "./app-theme";
import { LOGIN_IMAGE_MAX_CHARS, LOGIN_IMAGE_SIZE } from "./login-template";

/** False in a copy of the app installed before pictures could be chosen; the screen then says so. */
export function canPickLogo(): boolean {
  if (Platform.OS === "web") return true;
  return Boolean(requireOptionalNativeModule("ExponentImagePicker")) && Boolean(requireOptionalNativeModule("ExpoImageManipulator"));
}

export type PickedLogo = { ok: true; logo: string } | { ok: false; problem: string | null };

type Try = readonly ["png" | "jpeg", number];

async function pick(longSide: number, maxChars: number, tries: readonly Try[]): Promise<PickedLogo> {
  if (!canPickLogo()) return { ok: false, problem: "Install the newest version of the app to choose a picture." };
  try {
    /* eslint-disable @typescript-eslint/no-require-imports -- loaded only when a picture is chosen; see canPickLogo */
    const picker = require("expo-image-picker") as typeof Picker;
    const { ImageManipulator, SaveFormat } = require("expo-image-manipulator") as typeof Manipulator;
    /* eslint-enable @typescript-eslint/no-require-imports */
    const picked = await picker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset) return { ok: false, problem: null };
    const wide = asset.width >= asset.height;
    const size = Math.min(longSide, Math.max(asset.width, asset.height) || longSide);
    const rendered = await ImageManipulator.manipulate(asset.uri).resize(wide ? { width: size } : { height: size }).renderAsync();
    for (const [type, compress] of tries) {
      const saved = await rendered.saveAsync({ format: type === "png" ? SaveFormat.PNG : SaveFormat.JPEG, compress, base64: true });
      const logo = saved.base64 ? `data:image/${type};base64,${saved.base64.replace(/\s/g, "")}` : "";
      if (logo && logo.length <= maxChars) return { ok: true, logo };
    }
    return { ok: false, problem: "That picture is too large. Choose a smaller one." };
  } catch {
    return { ok: false, problem: "That picture couldn't be read. Choose another." };
  }
}

/** The system logo. `problem` is null when the person simply closed the picture list. */
// PNG keeps a see-through background; a photo too heavy for it is saved as JPEG.
export const pickLogo = (): Promise<PickedLogo> => pick(SYSTEM_LOGO_SIZE, SYSTEM_LOGO_MAX_CHARS, [["png", 1], ["jpeg", 0.8]]);

/** The sign-in screen's picture: a photo, so it is saved as JPEG, lighter each try until it fits. */
export const pickLoginImage = (): Promise<PickedLogo> => pick(LOGIN_IMAGE_SIZE, LOGIN_IMAGE_MAX_CHARS, [["jpeg", 0.8], ["jpeg", 0.6], ["jpeg", 0.4]]);
