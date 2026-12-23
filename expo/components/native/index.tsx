import type { ComponentProps } from "react";

import { arabic, useLanguage } from "@/lib/i18n";

import { DateField as PlainDateField } from "./DateField";
import { HeaderActions as PlainHeaderActions } from "./HeaderActions";
import { SegmentedControl as PlainSegmentedControl } from "./SegmentedControl";
import { Toggle as PlainToggle } from "./Toggle";
import type { SegmentedControlProps } from "./types";

export { NativeHost } from "./NativeHost";
export { ProgressRing } from "./ProgressRing";
export { MenuButton } from "./MenuButton";
export { Countdown, LiveTime } from "./LiveTime";
export { useNow, useAtTime, type Granularity } from "./useNow";
export { Meter } from "./Meter";
export { Stepper } from "./Stepper";
export { platformStackOptions } from "./stackOptions";
export { usePlatformTabsOptions } from "./tabsOptions";
export { SwipeList } from "./SwipeList";
export { previewPhotos, type PhotoSource } from "./PhotoPreview";
export { EmptyState } from "./EmptyState";

// The controls below draw their own labels, so they are given them in the app's language here.
export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const said = useLanguage() === "ar";
  return <PlainSegmentedControl {...props} options={said ? props.options.map((option) => ({ ...option, label: arabic(option.label) })) : props.options} />;
}

export function Toggle(props: ComponentProps<typeof PlainToggle>) {
  const said = useLanguage() === "ar";
  if (!said) return <PlainToggle {...props} />;
  return <PlainToggle {...props} label={arabic(props.label)} {...(props.detail ? { detail: arabic(props.detail) } : {})} />;
}

export function DateField(props: ComponentProps<typeof PlainDateField>) {
  const said = useLanguage() === "ar";
  return <PlainDateField {...props} label={said ? arabic(props.label) : props.label} />;
}

export function HeaderActions(props: ComponentProps<typeof PlainHeaderActions>) {
  const said = useLanguage() === "ar";
  if (!said) return <PlainHeaderActions {...props} />;
  return <PlainHeaderActions {...props} actions={props.actions.map((action) =>
        action.menu ? { ...action, label: arabic(action.label), menu: action.menu.map((item) => ({ ...item, label: arabic(item.label) })) } : { ...action, label: arabic(action.label) },
      )} />;
}
