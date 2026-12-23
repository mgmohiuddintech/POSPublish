// The app's two languages. Screens are written in English; in Arabic every text the app draws is looked up here
// (`ui/Text`, inputs, toasts, switches and menus do it themselves), and the layout runs right to left. The choice
// belongs to the device and is kept on it. Item and group names come from the menu's own Arabic names.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { PATTERNS, WORDS } from "./i18n-ar";

export type Language = "en" | "ar";

const KEY = "beanzpos.language";
let language: Language = "en";
const watchers = new Set<() => void>();
/** Names from the menu (items and groups) in Arabic, by their English name. */
let names = new Map<string, string>();
const known = new Map<string, string>();

void AsyncStorage.getItem(KEY)
  .catch(() => null)
  .then((saved) => {
    if (saved !== "ar" || language === "ar") return;
    language = "ar";
    watchers.forEach((watcher) => watcher());
  });

export function setLanguage(next: Language): void {
  if (next === language) return;
  language = next;
  watchers.forEach((watcher) => watcher());
  void AsyncStorage.setItem(KEY, next).catch(() => undefined);
}

export const currentLanguage = (): Language => language;

/** The language in use, for a component; it draws again when the language changes. */
export function useLanguage(): Language {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    () => language,
    () => language,
  );
}

/** Tells the app the Arabic names of the menu's items and groups, so they show in Arabic wherever they appear. */
export function setMenuNames(pairs: { name: string; nameAr: string }[]): void {
  names = new Map(pairs.filter((pair) => pair.name && pair.nameAr.trim()).map((pair) => [pair.name, pair.nameAr.trim()]));
  known.clear();
  watchers.forEach((watcher) => watcher());
}

/** A menu name in Arabic, or an empty text when the menu has none for it. */
export const arabicName = (name: string): string => names.get(name) ?? "";

/** The text in Arabic. Text with no Arabic of its own (a customer's name, an amount) stays as it is. */
export function arabic(text: string): string {
  const ready = known.get(text);
  if (ready !== undefined) return ready;
  let result = WORDS[text] ?? names.get(text);
  if (result === undefined) {
    result = text;
    // Only sentences and labels are worth matching; numbers and amounts are left alone quickly.
    if (/[A-Za-z]{2}/.test(text)) {
      for (const [pattern, template] of PATTERNS) {
        const found = pattern.exec(text);
        if (!found) continue;
        result = template.replace(/\{(\d)\}/g, (_, index: string) => arabic(found[Number(index)] ?? ""));
        break;
      }
    }
  }
  if (known.size > 4000) known.clear();
  known.set(text, result);
  return result;
}

/** The text in the language in use. */
export const tr = (text: string): string => (language === "ar" ? arabic(text) : text);
