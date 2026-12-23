import type { Ref } from "react";
import { TextInput, type TextInputInstance, type TextInputProps } from "react-native";

import { arabic, useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface InputProps extends TextInputProps {
  className?: string;
  ref?: Ref<TextInputInstance>;
}

export function Input({ className, ref, placeholder, ...props }: InputProps) {
  const language = useLanguage();
  return (
    <TextInput
      ref={ref}
      className={cn(
        "min-h-[44px] rounded-control bg-input px-4 py-3 text-base text-foreground placeholder:text-muted-foreground",
        className,
      )}
      placeholder={placeholder && language === "ar" ? arabic(placeholder) : placeholder}
      {...props}
    />
  );
}
