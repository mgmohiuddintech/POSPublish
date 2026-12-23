import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden="true" className={cn("size-5 animate-spin", className)} />;
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-12 text-muted-foreground">
      <Spinner className="size-7 text-primary" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function FullScreenLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <LoadingState label={label} />
    </div>
  );
}

export function MessageState({
  icon,
  title,
  description,
  tone = "neutral",
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  tone?: "neutral" | "error";
  children?: ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className="flex flex-col items-center px-2 py-10 text-center"
    >
      <div
        className={cn(
          "flex size-14 items-center justify-center rounded-full [&_svg]:size-7",
          tone === "error" ? "bg-destructive/10 text-destructive" : "bg-accent text-accent-foreground",
        )}
      >
        {icon}
      </div>
      <h2 className="mt-4 text-lg font-semibold text-foreground">{title}</h2>
      {description ? (
        <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">{description}</p>
      ) : null}
      {children ? <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div> : null}
    </div>
  );
}
