import type { ComponentProps, ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { SearchSelect } from "@/components/beanz/search-select";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const CONTROL = "h-12 bg-background text-base md:text-base";

function FieldFrame({
  id,
  label,
  optional,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean | undefined;
  error?: string | undefined;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> (optional)</span> : null}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-sm text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

type SharedProps = { id: string; label: string; optional?: boolean; error?: string | undefined; hint?: string };

export function TextField({
  id,
  label,
  optional,
  error,
  hint,
  className,
  ...props
}: SharedProps & Omit<ComponentProps<"input">, "id">) {
  return (
    <FieldFrame id={id} label={label} optional={optional} error={error} hint={hint}>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(CONTROL, error && "border-destructive", className)}
        {...props}
      />
    </FieldFrame>
  );
}

export function SelectField({
  id,
  label,
  optional,
  error,
  hint,
  className,
  children,
  ...props
}: SharedProps & Omit<ComponentProps<"select">, "id">) {
  return (
    <FieldFrame id={id} label={label} optional={optional} error={error} hint={hint}>
      <SearchSelect
        id={id}
        label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(CONTROL, error && "border-destructive", className)}
        {...props}
      >
        {children}
      </SearchSelect>
    </FieldFrame>
  );
}
