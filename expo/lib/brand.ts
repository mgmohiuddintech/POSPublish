// The app's name, logo and colours. They come from the server and are the same on every till; the last ones seen
// are kept on the device so the sign-in screen opens in them at once, also without a connection.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { getPosTheme, savePosLoginTemplate, savePosTheme } from "./api.gen";
import { defaultTheme, normalizeTheme, type AppTheme } from "./pos/app-theme";
import type { LoginTemplate } from "./pos/login-template";
import { problemText } from "./pos/till";

const KEY = "beanzpos.theme";
let theme: AppTheme = defaultTheme;
let fromServer = false;
const watchers = new Set<() => void>();

function apply(next: AppTheme): void {
  theme = next;
  watchers.forEach((watcher) => watcher());
}
function keep(next: AppTheme): void {
  fromServer = true;
  apply(next);
  void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

void AsyncStorage.getItem(KEY)
  .catch(() => null)
  .then((saved) => {
    if (!saved || fromServer) return;
    try {
      apply(normalizeTheme(JSON.parse(saved)));
    } catch {
      // The built-in look stays.
    }
  });

/** Asks the server for the look. Without a connection the look already on the device stays. */
export async function refreshBrand(): Promise<void> {
  try {
    keep(normalizeTheme(await getPosTheme()));
  } catch {
    // Keep what is shown.
  }
}

/** Saves the look for every till; the server lets only the system admin. A logo left out keeps its current picture. */
export async function saveBrand(input: { name: string; primaryColor: string | null; shadeColor: string | null; logo?: string | null; logoLight?: string | null }): Promise<{ ok: true } | { ok: false; problem: string }> {
  try {
    keep(normalizeTheme(await savePosTheme(input)));
    return { ok: true };
  } catch (error) {
    return { ok: false, problem: problemText(error) };
  }
}

/** Saves the sign-in screen template for every till; the server lets only the system admin. `image` left out keeps the current picture. */
export async function saveLogin(input: LoginTemplate & { image?: string | null }): Promise<{ ok: true } | { ok: false; problem: string }> {
  try {
    keep(normalizeTheme(await savePosLoginTemplate(input)));
    return { ok: true };
  } catch (error) {
    return { ok: false, problem: problemText(error) };
  }
}

/** The look in use, for a component; it draws again when the look changes. */
export function useBrand(): AppTheme {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    () => theme,
    () => theme,
  );
}
