import { qrImageData } from "@/pos/print-qr";
import type { PrintProfile } from "@/integrations/beanz/types";
import { loadLogoData } from "@/pos/print-helper";

/** Print only the selected preview, never the surrounding Settings screen. */
export async function printTemplatePreview(preview: HTMLElement, paperWidth: PrintProfile["paperWidth"], printNote = "Template preview · Not a sale"): Promise<void> {
  const qrError = preview.querySelector("[data-qr-error]");
  if (qrError) throw new Error(qrError.getAttribute("data-qr-error") || "Tax QR unavailable.");
  const frame = document.createElement("iframe");
  frame.title = "Print template preview";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;bottom:0;left:0;";
  document.body.append(frame);
  const printWindow = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!printWindow || !doc) {
    frame.remove();
    throw new Error("Print window unavailable");
  }
  try {
    doc.title = preview.getAttribute("aria-label") ?? "BeanzPOS template preview";
    const ready: Promise<unknown>[] = [];
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((source) => {
      const copy = source.cloneNode(true);
      if (copy instanceof HTMLLinkElement) {
        ready.push(new Promise<void>((resolve, reject) => {
          copy.onload = () => resolve();
          copy.onerror = () => reject(new Error("Print styles unavailable"));
        }));
      }
      doc.head.append(copy);
    });
    const style = doc.createElement("style");
    const width = paperWidth === "58mm" ? "50mm" : paperWidth === "80mm" ? "72mm" : "auto";
    style.textContent = `@page { size: ${paperWidth === "A4" ? "A4" : "auto"}; margin: 4mm; }
      body { margin: 0; width: ${width}; background: var(--background); color: var(--foreground); }
      body > div { border: 0; box-shadow: none; padding: 0; }
      img { max-width: 100%; }`;
    doc.head.append(style);
    const content = preview.cloneNode(true);
    if (content instanceof HTMLElement) {
      for (const qr of content.querySelectorAll<HTMLElement>("[data-print-qr]")) {
        const image = doc.createElement("img");
        image.src = await qrImageData(qr.getAttribute("data-print-qr") || "");
        image.alt = "Tax invoice QR code";
        image.className = "mx-auto size-40";
        qr.replaceChildren(image);
      }
    }
    doc.body.append(content);
    const note = doc.createElement("p");
    note.textContent = printNote;
    note.className = "mt-4 text-center font-mono text-xs text-muted-foreground";
    doc.body.append(note);
    doc.querySelectorAll("img").forEach((image) => {
      ready.push((async () => {
        const data = await loadLogoData(image.src);
        if (!data) throw new Error("The company logo could not be loaded. Please try again.");
        image.src = data;
        await image.decode();
      })());
    });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all(ready).then(() => doc.fonts.ready),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("Print preview took too long to load")), 10000); }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
    const cleanup = () => frame.remove();
    printWindow.addEventListener("afterprint", cleanup, { once: true });
    printWindow.focus();
    printWindow.print();
    // Some browsers do not dispatch afterprint when the dialog is cancelled.
    setTimeout(cleanup, 60000);
  } catch (error) {
    frame.remove();
    throw error;
  }
}