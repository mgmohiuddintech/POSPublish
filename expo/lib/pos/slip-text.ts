// Receipt printers only know Latin letters. A printout line that carries Arabic is drawn by the device itself as
// printer dots (the app's own Android part, `modules/beanz-slip-text`) and sent to the printer as a picture.
import { requireOptionalNativeModule } from "expo";

import { fromBase64, pictureLine, type PrintImage } from "./escpos";
import type { PrintBlock } from "./receipt";

interface SlipText {
  render(payload: string): string;
}
// Absent in Quick view, on iPhone and in a build made before this part was added.
const drawer = requireOptionalNativeModule<SlipText>("BeanzSlipText");

/**
 * The lines of a printout that must print as pictures, by their place in it. Null when this copy of the app
 * cannot draw them; the printout is then refused rather than printed with "?" in place of the Arabic.
 */
export function textPictures(blocks: PrintBlock[], dots: number): Map<number, PrintImage> | null {
  const pictures = new Map<number, PrintImage>();
  for (const [index, block] of blocks.entries()) {
    const line = pictureLine(block);
    if (!line) continue;
    if (!drawer) return null;
    try {
      const drawn = JSON.parse(drawer.render(JSON.stringify({ ...line, width: dots }))) as { width: number; height: number; bits: string };
      pictures.set(index, { width: drawn.width, height: drawn.height, bits: fromBase64(drawn.bits) });
    } catch {
      return null;
    }
  }
  return pictures;
}
