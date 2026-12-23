import { useEffect, useState } from "react";
import { qrImageData } from "@/pos/print-qr";
import type { Ref } from "react";

import type { PrintLine } from "@/pos/print-helper";

/** A printout as it will look on paper; also the element the browser print window prints. */
export function PrintLinesPreview({ lines, logoUrl, logoAlt, label, ref }: {
  lines: readonly PrintLine[]; logoUrl?: string | undefined; logoAlt?: string; label: string; ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div ref={ref} aria-label={label} className="border border-border bg-card p-4 font-mono text-sm text-foreground">
      {logoUrl ? <img src={logoUrl} alt={logoAlt ?? ""} className="mx-auto mb-3 size-16 object-contain" /> : null}
      {lines.map((line, index) => line.type === "qr" ? <PrintQrPreview key={index} text={line.text} error={line.error} /> : line.type === "image" ? <img key={index} src={line.data} alt="Tax invoice QR code" className="mx-auto my-3 size-40" /> : line.type === "rule" ? <hr key={index} className="my-2 border-border" /> : line.type === "space" ? <div key={index} className="h-3" /> : line.type === "columns" ? (
        <div key={index} className={`flex justify-between gap-3 ${line.bold ? "font-bold" : ""}`}>
          {line.cells.map((cell, cellIndex) => <span key={cellIndex} className="min-w-0 break-words">{cell}</span>)}
        </div>
      ) : <p key={index} className={`break-words ${line.align === "center" ? "text-center" : ""} ${line.bold ? "font-bold" : ""}`}>{line.text}</p>)}
    </div>
  );
}

export function PrintQrPreview({ text, error }: { text: string; error?: string | undefined }) {
  const [image, setImage] = useState<{ text: string; data: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setFailure(null);
    if (!error && text) void qrImageData(text).then((data) => { if (active) setImage({ text, data }); }).catch(() => { if (active) setFailure("QR code could not be generated."); });
    return () => { active = false; };
  }, [text, error]);
  if (error || failure) return <p data-qr-error={error || failure} role="alert" className="text-center text-xs text-destructive">{error || failure}</p>;
  return <div data-print-qr={text} className="my-3 text-center">
    {image?.text === text ? <img src={image.data} alt="Tax invoice QR code" className="mx-auto size-40" /> : <span>Preparing QR code…</span>}
  </div>;
}
