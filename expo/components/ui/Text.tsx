import { Text as RNText, type TextProps as RNTextProps } from "react-native";

import { useBrand } from "@/lib/brand";
import { arabic, useLanguage } from "@/lib/i18n";
import { DEFAULT_SYSTEM_NAME } from "@/lib/pos/app-theme";
import { cn } from "@/lib/utils";

interface TextProps extends RNTextProps {
  variant?: "default" | "title" | "subtitle" | "caption";
}

const variantStyles = {
  default: "text-base text-foreground",
  title: "text-2xl font-bold text-foreground",
  subtitle: "text-lg font-semibold text-foreground",
  caption: "text-sm text-muted-foreground",
};

/**
 * Draws text in the app's language: in Arabic, plain text is shown in its Arabic form when it has one.
 * Wherever a sentence names the system, it says the name the system admin gave it.
 */
export function Text({ variant = "default", className, children, ...props }: TextProps) {
  const language = useLanguage();
  const { name } = useBrand();
  let shown = children;
  if (language === "ar") {
    if (typeof children === "string") shown = arabic(children);
    // "{count} items" arrives as pieces; put together, it is one sentence to look up.
    else if (Array.isArray(children) && children.every((part) => typeof part === "string" || typeof part === "number")) shown = arabic(children.join(""));
  }
  if (name !== DEFAULT_SYSTEM_NAME && typeof shown === "string" && shown.includes(DEFAULT_SYSTEM_NAME)) shown = shown.replaceAll(DEFAULT_SYSTEM_NAME, name);
  return (
    <RNText className={cn(variantStyles[variant], className)} {...props}>
      {shown}
    </RNText>
  );
}
