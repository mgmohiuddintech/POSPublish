import { cn } from "@/lib/utils";

export interface CheckListItem {
  id: string;
  label: string;
  detail?: string;
}

/** Touch-sized tick list; the caller owns which ids are ticked. */
export function CheckList({
  legend,
  items,
  selected,
  disabled = false,
  error,
  empty,
  onChange,
}: {
  legend: string;
  items: CheckListItem[];
  selected: readonly string[];
  disabled?: boolean;
  error?: string | undefined;
  empty: string;
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="space-y-1.5" disabled={disabled}>
      <legend className="text-sm font-medium text-foreground">{legend}</legend>
      {items.length === 0 ? (
        <p className="rounded-lg bg-muted px-3.5 py-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className={cn("max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-input", error && "border-destructive")}>
          {items.map((item) => {
            const checked = selected.includes(item.id);
            return (
              <li key={item.id}>
                <label className="flex min-h-13 cursor-pointer items-center gap-3 px-3.5 py-2.5">
                  <input
                    type="checkbox"
                    className="size-6 shrink-0 accent-primary"
                    checked={checked}
                    onChange={() =>
                      onChange(checked ? selected.filter((id) => id !== item.id) : [...selected, item.id])
                    }
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-foreground">{item.label}</span>
                    {item.detail ? (
                      <span className="block truncate text-sm font-normal text-muted-foreground">{item.detail}</span>
                    ) : null}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
    </fieldset>
  );
}
