import { useBranding } from "@/branding/branding-provider";
import { cn } from "@/lib/utils";

/** The system logo: the built-in mark, or the one the system admin uploaded. */
export function BrandMark({ className }: { className?: string }) {
  const { logoUrl } = useBranding();
  return (
    <img
      src={logoUrl}
      alt=""
      aria-hidden="true"
      width={36}
      height={36}
      decoding="async"
      className={cn("size-9 shrink-0 object-contain", className)}
    />
  );
}

export function Brand({ className }: { className?: string }) {
  const { name } = useBranding();
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      <span data-testid="system-name" className="truncate text-lg font-bold tracking-tight text-foreground">
        {name}
      </span>
    </div>
  );
}
