// Light, dark or the same as the device. The choice belongs to the device and is kept on it, like the language.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { colorScheme } from "nativewind";
import { useSyncExternalStore } from "react";

export type Appearance = "system" | "light" | "dark";

const KEY = "beanzpos.appearance";
let appearance: Appearance = "system";
const watchers = new Set<() => void>();

function apply(next: Appearance): void {
  appearance = next;
  try {
    colorScheme.set(next);
  } catch {
    // The screens keep the appearance they have.
  }
  watchers.forEach((watcher) => watcher());
}

void AsyncStorage.getItem(KEY)
  .catch(() => null)
  .then((saved) => {
    if ((saved === "light" || saved === "dark") && appearance === "system") apply(saved);
  });

export function setAppearance(next: Appearance): void {
  if (next === appearance) return;
  apply(next);
  void AsyncStorage.setItem(KEY, next).catch(() => undefined);
}

export const currentAppearance = (): Appearance => appearance;

/** The appearance chosen on this device, for a component; it draws again when the choice changes. */
export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    () => appearance,
    () => appearance,
  );
}
