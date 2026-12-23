// The company's logo as printer dots. The picture is read and sized by the device's own picture software, then
// turned into black and white here, so every kind of printer gets the same logo.
import { requireOptionalNativeModule } from "expo";
import type * as ExpoImage from "expo-image";
import type * as Manipulator from "expo-image-manipulator";

import { fromBase64, rasterOf, type PrintImage } from "./escpos";

type Upng = { decode(data: ArrayBuffer): { width: number; height: number }; toRGBA8(image: unknown): ArrayBuffer[] };

const kept = new Map<string, PrintImage>();

/**
 * The logo at `dots` wide at most, and never taller than four fifths of that. Null when the logo cannot be read
 * or this copy of the app has no picture software; the printout then goes without it.
 */
export async function logoImage(uri: string, dots: number): Promise<PrintImage | null> {
  const key = `${dots}|${uri}`;
  const earlier = kept.get(key);
  if (earlier) return earlier;
  // Read on first use and only in a build that carries it; reading it elsewhere throws.
  if (!requireOptionalNativeModule("ExpoImageManipulator")) return null;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports -- loaded only when a logo is printed; see above */
    const { Image } = require("expo-image") as typeof ExpoImage;
    const { ImageManipulator, SaveFormat } = require("expo-image-manipulator") as typeof Manipulator;
    const upng = require("upng-js") as Upng;
    /* eslint-enable @typescript-eslint/no-require-imports */
    const source = await Image.loadAsync(uri);
    if (!(source.width > 0) || !(source.height > 0)) return null;
    const scale = Math.min(dots / source.width, (dots * 0.8) / source.height);
    const width = Math.max(8, Math.round(source.width * scale));
    const rendered = await ImageManipulator.manipulate(source).resize({ width }).renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
    if (!saved.base64) return null;
    const bytes = fromBase64(saved.base64);
    const png = upng.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const pixels = upng.toRGBA8(png)[0];
    if (!pixels) return null;
    const image = rasterOf(new Uint8Array(pixels), png.width, png.height);
    if (kept.size > 6) kept.clear();
    kept.set(key, image);
    return image;
  } catch {
    return null;
  }
}
