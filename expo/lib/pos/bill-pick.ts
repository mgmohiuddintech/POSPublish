// Choosing a picture of the supplier's bill from the device's pictures, shrunk so one request can carry it.
import type * as Manipulator from "expo-image-manipulator";
import type * as Picker from "expo-image-picker";

import { canPickLogo } from "./logo-pick";
import { PURCHASE_PHOTO_MAX_CHARS } from "./purchases";

export type BillPhoto = { name: string; type: "image/jpeg"; data: string };
/** `problem` is null when the person simply closed the picture list. */
export type PickedBill = { ok: true; photo: BillPhoto } | { ok: false; problem: string | null };

/** Long side and JPEG quality, lighter each try until the picture fits. A bill stays readable at the last one. */
const TRIES: readonly (readonly [number, number])[] = [[1600, 0.7], [1600, 0.45], [1100, 0.45]];

export async function pickBillPhoto(): Promise<PickedBill> {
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
    const longest = Math.max(asset.width, asset.height);
    const name = `${(asset.fileName ?? "").replace(/\.[^.]*$/, "").trim().slice(0, 100) || "Bill"}.jpg`;
    for (const [longSide, compress] of TRIES) {
      const size = Math.min(longSide, longest || longSide);
      const rendered = await ImageManipulator.manipulate(asset.uri).resize(wide ? { width: size } : { height: size }).renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
      const data = (saved.base64 ?? "").replace(/\s/g, "");
      if (data && data.length <= PURCHASE_PHOTO_MAX_CHARS) return { ok: true, photo: { name, type: "image/jpeg", data } };
    }
    return { ok: false, problem: "That picture is too large. Choose a smaller one." };
  } catch {
    return { ok: false, problem: "That picture couldn't be read. Choose another." };
  }
}
