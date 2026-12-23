import { Check, ChevronDown, Search } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** The most choices drawn at once; typing narrows a longer list. */
export const SELECT_SHOWN_MAX = 100;

export type SelectChoice = { value: string; label: string; group: string; disabled: boolean };

/** The choices whose label or group holds every typed word, in their own order. */
export function matchingChoices(choices: SelectChoice[], typed: string): SelectChoice[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return choices;
  return choices.filter((choice) => {
    const text = `${choice.label} ${choice.group}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

function readChoices(select: HTMLSelectElement): SelectChoice[] {
  return Array.from(select.options, (option) => ({
    value: option.value,
    label: option.text.trim(),
    group: option.parentElement instanceof HTMLOptGroupElement ? option.parentElement.label : "",
    disabled: option.disabled,
  }));
}

/**
 * A dropdown with a search box. It takes the same `<option>` children and
 * `onChange` as a `<select>`: the real select stays in the page, hidden, and
 * receives each choice, so callers read `event.target.value` as before.
 */
export function SearchSelect({
  id,
  label,
  className,
  children,
  disabled,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
  ...props
}: Omit<ComponentProps<"select">, "multiple" | "size"> & { label?: string | undefined }) {
  const select = useRef<HTMLSelectElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const [choices, setChoices] = useState<SelectChoice[]>([]);
  const [picked, setPicked] = useState({ value: "", label: "" });
  const name = label ?? ariaLabel ?? "choices";

  // The hidden select is the source of the choices, whatever component drew them.
  useLayoutEffect(() => {
    const node = select.current;
    if (!node) return;
    const option = node.options[node.selectedIndex] ?? node.options[0];
    const next = { value: option?.value ?? "", label: option?.text.trim() ?? "" };
    if (next.value !== picked.value || next.label !== picked.label) setPicked(next);
    if (!open) return;
    const first = node.options[0]?.value;
    const last = node.options[node.options.length - 1]?.value;
    if (node.options.length !== choices.length || first !== choices[0]?.value || last !== choices[choices.length - 1]?.value) {
      setChoices(readChoices(node));
    }
  });

  const found = matchingChoices(choices, typed);
  const shown = found.slice(0, SELECT_SHOWN_MAX);

  function choose(choice: SelectChoice) {
    const node = select.current;
    setOpen(false);
    if (!node || choice.disabled || choice.value === node.value) return;
    node.value = choice.value;
    node.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function move(step: number) {
    if (shown.length === 0) return;
    const next = Math.min(shown.length - 1, Math.max(0, active + step));
    setActive(next);
    list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <>
      <select ref={select} hidden aria-hidden tabIndex={-1} data-select-for={id} disabled={disabled} {...props}>
        {children}
      </select>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next && select.current) {
            const read = readChoices(select.current);
            setChoices(read);
            setTyped("");
            setActive(Math.max(0, read.findIndex((choice) => choice.value === select.current?.value)));
          }
          setOpen(next);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            id={id}
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label={ariaLabel}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            disabled={disabled}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-md border border-input px-3 text-left shadow-sm disabled:cursor-not-allowed disabled:opacity-50",
              className,
            )}
          >
            <span className="min-w-0 truncate">{picked.label}</span>
            <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-64 p-0"
          // Inside a popup, the page's scroll lock would otherwise swallow the wheel.
          onWheel={(event) => event.stopPropagation()}
          onTouchMove={(event) => event.stopPropagation()}
        >
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              type="search"
              aria-label={`Search ${name}`}
              placeholder="Search…"
              autoComplete="off"
              className="h-12 w-full bg-transparent text-base placeholder:text-muted-foreground"
              // The list below shows where typing goes; the page's focus outline is unlayered, so only a style removes it.
              style={{ outline: "none" }}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  move(1);
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  move(-1);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const choice = shown[active];
                  if (choice) choose(choice);
                }
              }}
            />
          </div>
          <div ref={list} role="listbox" aria-label={name} className="max-h-72 overflow-y-auto p-1">
            {shown.length === 0 ? <p className="px-3 py-4 text-sm text-muted-foreground">Nothing found.</p> : null}
            {shown.map((choice, index) => {
              const chosen = choice.value === picked.value;
              const heading = choice.group && choice.group !== shown[index - 1]?.group ? choice.group : "";
              return (
                <div key={`${choice.value}-${index}`}>
                  {heading ? <p className="px-3 pt-2 pb-1 text-xs font-semibold text-muted-foreground uppercase">{heading}</p> : null}
                  <button
                    type="button"
                    role="option"
                    data-index={index}
                    aria-selected={chosen}
                    disabled={choice.disabled}
                    onClick={() => choose(choice)}
                    onMouseEnter={() => setActive(index)}
                    className={cn(
                      "flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-3 py-2 text-left text-base disabled:opacity-50",
                      index === active && "bg-accent text-accent-foreground",
                      chosen && "font-semibold",
                    )}
                  >
                    <span className="min-w-0 break-words">{choice.label}</span>
                    {chosen ? <Check aria-hidden className="size-4 shrink-0" /> : null}
                  </button>
                </div>
              );
            })}
            {found.length > shown.length ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                Showing the first {shown.length} of {found.length}. Type to narrow the list.
              </p>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
