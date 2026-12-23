// The menu pictures saved on this device, so they open at once and without the internet. Only pictures are kept
// here, never menu records. The files live in the app's own folder; the schedule and the time of the last sync are
// device preferences.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo";
import type * as FileSystem from "expo-file-system";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { DEFAULT_EVERY, newestFiles, pictureFileName, pictureKey, readEvery, type SyncEvery } from "./pictures";

export type SaveResult = { ok: true; saved: number; failed: number } | { ok: false; problem: string };

export interface PictureState {
  /** Each saved picture's place on the device, by its key. */
  saved: Readonly<Record<string, string>>;
  running: boolean;
  done: number;
  total: number;
  /** When every picture was last synced on this device, or null when never. */
  lastSync: number | null;
  every: SyncEvery;
}

const EVERY_KEY = "beanzpos.pictures.every";
const LAST_KEY = "beanzpos.pictures.last";
const FOLDER = "pictures";
const AT_ONCE = 4;
const NOT_IN_BROWSER = "The preview in a browser cannot save pictures. Use the app installed on the device.";
const NOT_IN_BUILD = "This copy of the app cannot save pictures yet. Install the newest build.";

// Read on first use and only in a build that carries it; reading it elsewhere throws.
let loaded: typeof FileSystem | null | undefined;
function files(): typeof FileSystem | null {
  if (loaded !== undefined) return loaded;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see above
  loaded = Platform.OS !== "web" && requireOptionalNativeModule("FileSystem") ? (require("expo-file-system") as typeof FileSystem) : null;
  return loaded;
}

let state: PictureState = { saved: {}, running: false, done: 0, total: 0, lastSync: null, every: DEFAULT_EVERY };
const listeners = new Set<() => void>();
function set(change: Partial<PictureState>) {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

const ready: Promise<void> = (async () => {
  const [every, last] = await Promise.all([AsyncStorage.getItem(EVERY_KEY).catch(() => null), AsyncStorage.getItem(LAST_KEY).catch(() => null)]);
  const saved: Record<string, string> = {};
  try {
    const fs = files();
    if (fs) {
      const folder = new fs.Directory(fs.Paths.document, FOLDER);
      if (folder.exists) {
        const { newest, old } = newestFiles(folder.list().map((entry) => entry.name));
        for (const [key, name] of Object.entries(newest)) saved[key] = new fs.File(folder, name).uri;
        for (const name of old) new fs.File(folder, name).delete();
      }
    }
  } catch {
    // A folder that cannot be read only means the pictures are downloaded again.
  }
  const stamp = Number(last);
  set({ saved, every: readEvery(every), lastSync: last && Number.isFinite(stamp) ? stamp : null });
})();

export const pictures = {
  ready,
  /**
   * Saves pictures on the device. Without `all`, only the ones not saved yet; with it, every picture is downloaded
   * again, which is what a sync does. A picture that fails keeps its earlier copy.
   */
  async save(uris: readonly string[], all = false): Promise<SaveResult> {
    await ready;
    const fs = files();
    if (!fs) return { ok: false, problem: Platform.OS === "web" ? NOT_IN_BROWSER : NOT_IN_BUILD };
    if (state.running) return { ok: false, problem: "The pictures are already being synced." };
    const wanted = [...new Map(uris.map((uri) => [pictureKey(uri), uri])).entries()].filter(([key]) => all || !state.saved[key]);
    if (wanted.length === 0) {
      if (all) await finished();
      return { ok: true, saved: 0, failed: 0 };
    }
    set({ running: true, done: 0, total: wanted.length });
    const saved = { ...state.saved };
    let done = 0;
    let failed = 0;
    try {
      const folder = new fs.Directory(fs.Paths.document, FOLDER);
      if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
      const stamp = Date.now();
      const next = wanted[Symbol.iterator]();
      const worker = async () => {
        for (let item = next.next(); !item.done; item = next.next()) {
          const [key, uri] = item.value;
          try {
            const file = await fs.File.downloadFileAsync(uri, new fs.File(folder, pictureFileName(uri, stamp)), { idempotent: true });
            const earlier = saved[key];
            saved[key] = file.uri;
            if (earlier && earlier !== file.uri) {
              try {
                new fs.File(earlier).delete();
              } catch {
                // An older copy left behind is removed the next time the app opens.
              }
            }
          } catch {
            failed += 1;
          }
          done += 1;
          if (done % 8 === 0) set({ done });
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
    } catch {
      failed = wanted.length;
    }
    set({ saved, running: false, done: wanted.length });
    if (failed === wanted.length) return { ok: false, problem: "The pictures could not be downloaded. Check the internet and try again." };
    if (all) await finished();
    return { ok: true, saved: wanted.length - failed, failed };
  },
  async setEvery(every: SyncEvery) {
    set({ every });
    await AsyncStorage.setItem(EVERY_KEY, JSON.stringify(every)).catch(() => undefined);
  },
  state: () => state,
};

async function finished() {
  const now = Date.now();
  set({ lastSync: now });
  await AsyncStorage.setItem(LAST_KEY, String(now)).catch(() => undefined);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** The saved pictures, the sync in progress and the schedule; a screen using it follows every change. */
export function usePictures(): PictureState {
  return useSyncExternalStore(subscribe, pictures.state, pictures.state);
}
