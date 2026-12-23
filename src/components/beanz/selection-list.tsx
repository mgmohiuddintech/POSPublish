import { ChevronRight, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Input } from "@/components/ui/input";

import { Spinner } from "./states";

export interface SelectionItem {
  id: string;
  name: string;
  detail?: string;
  code?: string;
  /** Shown in place of the list's icon, e.g. a company logo. */
  imageUrl?: string;
}

export function SelectionList({
  items,
  label,
  searchPlaceholder,
  icon,
  pendingId,
  onSelect,
}: {
  items: SelectionItem[];
  /** Plural noun for the list, e.g. "companies". */
  label: string;
  searchPlaceholder: string;
  icon: ReactNode;
  pendingId: string | null;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const busy = pendingId !== null;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      [item.name, item.detail, item.code].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [items, query]);

  return (
    <div>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className="h-12 bg-background pl-11 text-base md:text-base"
        />
      </div>

      <p className="mt-4 mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase" aria-live="polite">
        {visible.length} of {items.length} {label}
      </p>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          No {label} match “{query.trim()}”.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSelect(item.id)}
                className="grid min-h-16 w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:border-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt=""
                    width={56}
                    height={56}
                    decoding="async"
                    className="size-14 rounded-lg border border-border bg-white object-contain p-1"
                  />
                ) : (
                  <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground [&_svg]:size-5">
                    {icon}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-foreground">{item.name}</span>
                  {item.detail || item.code ? (
                    <span className="block truncate text-sm text-muted-foreground">
                      {[item.code, item.detail].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                </span>
                {pendingId === item.id ? (
                  <Spinner className="text-primary" />
                ) : (
                  <ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
