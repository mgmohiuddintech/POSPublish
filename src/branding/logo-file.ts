import { SYSTEM_LOGO_MAX_CHARS, SYSTEM_LOGO_SIZE } from "@/pos/branding";

const TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Shrinks the chosen picture to a small embedded logo. Browser only: call it from an event handler. */
export async function logoFromFile(file: File): Promise<string> {
  if (!TYPES.includes(file.type)) throw new Error("Choose a PNG, JPEG or WebP image.");
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose an image up to 5 MB.");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("That image couldn't be read. Choose another.");
  const scale = Math.min(1, SYSTEM_LOGO_SIZE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("That image couldn't be read. Choose another.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const [type, quality] of [["image/png", 1], ["image/webp", 0.85], ["image/jpeg", 0.8]] as const) {
    const data = canvas.toDataURL(type, quality);
    if (data.startsWith(`data:${type}`) && data.length <= SYSTEM_LOGO_MAX_CHARS) return data;
  }
  throw new Error("That image is too large. Choose a smaller one.");
}
