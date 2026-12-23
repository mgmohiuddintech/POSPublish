import { ArrowBigUp, Delete } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

const TEXT_ROWS = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
const NUMERIC_ROWS = ["123", "456", "789"];

const KEY =
  "flex h-12 min-w-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-background text-base font-semibold text-foreground transition-colors select-none hover:bg-accent active:bg-accent [&_svg]:size-5";

/**
 * On-screen keyboard for touch screens. Its keys never take focus, so the field being typed in
 * stays focused; the owner applies each key to that field's value.
 */
export function TouchKeyboard({
  layout,
  onKey,
  onBackspace,
  onDone,
  decimal,
  className,
}: {
  /** Numeric layout only: a decimal point in place of the plus key, for amounts. */
  decimal?: boolean;
  layout: "text" | "numeric";
  onKey: (character: string) => void;
  onBackspace: () => void;
  /** Shows a Done key when given. */
  onDone?: () => void;
  className?: string;
}) {
  const [shift, setShift] = useState(false);

  function key(label: string, press: () => void, content: ReactNode = label, extra?: string, pressed?: boolean) {
    return (
      <button
        key={label}
        type="button"
        tabIndex={-1}
        aria-label={label}
        aria-pressed={pressed}
        // Keep the focus in the field the keyboard types into.
        onMouseDown={(event) => event.preventDefault()}
        onClick={press}
        className={cn(KEY, extra)}
      >
        {content}
      </button>
    );
  }

  const character = (c: string) =>
    key(c, () => {
      onKey(c);
      setShift(false);
    });

  if (layout === "numeric") {
    return (
      <div role="group" aria-label="On-screen number keyboard" className={cn("mx-auto grid w-full max-w-xs grid-cols-3 gap-1.5", className)}>
        {NUMERIC_ROWS.flatMap((row) => [...row]).map(character)}
        {character(decimal ? "." : "+")}
        {character("0")}
        {key("Backspace", onBackspace, <Delete aria-hidden="true" />)}
      </div>
    );
  }

  return (
    <div role="group" aria-label="On-screen keyboard" className={cn("space-y-1.5", className)}>
      {TEXT_ROWS.map((row, index) => (
        <div key={row} className="flex gap-1.5">
          {index === 3 ? key("Shift", () => setShift((on) => !on), <ArrowBigUp aria-hidden="true" />, cn("flex-[1.5]", shift && "border-primary bg-accent"), shift) : null}
          {[...row].map((c) => {
            const shown = shift ? c.toUpperCase() : c;
            return key(shown, () => { onKey(shown); setShift(false); }, shown, "flex-1");
          })}
          {index === 3 ? key("Backspace", onBackspace, <Delete aria-hidden="true" />, "flex-[1.5]") : null}
        </div>
      ))}
      <div className="flex gap-1.5">
        {key("-", () => onKey("-"), "-", "flex-1")}
        {key("Space", () => onKey(" "), "Space", "flex-[5]")}
        {key(".", () => onKey("."), ".", "flex-1")}
        {onDone ? key("Done", onDone, "Done", "flex-[2] border-primary bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/90") : null}
      </div>
    </div>
  );
}
