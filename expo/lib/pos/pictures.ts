// The rules for the menu pictures kept on the device: how often they are synced, when a sync is due and how a
// picture's file is named. Pure, so they are tested without a device; `picture-store.ts` does the saving.

export type SyncUnit = "hours" | "minutes";
/** How often the pictures are synced by themselves, as the user set it in Settings. */
export interface SyncEvery {
  amount: number;
  unit: SyncUnit;
}
export const DEFAULT_EVERY: SyncEvery = { amount: 12, unit: "hours" };

/** A typed schedule number: a whole number from 1 to 999, or null when it is not one. */
export function parseAmount(text: string): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return value >= 1 ? value : null;
}

export function readEvery(saved: string | null): SyncEvery {
  if (!saved) return DEFAULT_EVERY;
  try {
    const value = JSON.parse(saved) as Partial<SyncEvery>;
    const amount = parseAmount(String(value.amount));
    return amount !== null && (value.unit === "hours" || value.unit === "minutes") ? { amount, unit: value.unit } : DEFAULT_EVERY;
  } catch {
    return DEFAULT_EVERY;
  }
}

export const everyMs = (every: SyncEvery) => every.amount * (every.unit === "hours" ? 3_600_000 : 60_000);

/** True when the pictures were never synced, or the last sync is at least the schedule ago. */
export function syncDue(last: number | null, every: SyncEvery, now: number): boolean {
  return last === null || now - last >= everyMs(every);
}

export function everyText(every: SyncEvery): string {
  const unit = every.unit === "hours" ? "hour" : "minute";
  return `${every.amount} ${every.amount === 1 ? unit : `${unit}s`}`;
}

function hash(text: string, seed: number): string {
  let value = seed;
  for (let i = 0; i < text.length; i += 1) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value >>> 0).toString(16).padStart(8, "0");
}

/**
 * One picture's name on the device. The server hands out a fresh web address for the same picture at every
 * sign-in; only the part after "?" changes, so that part is left out and the picture is found again.
 */
export function pictureKey(uri: string): string {
  const path = uri.split(/[?#]/)[0] ?? uri;
  return hash(path, 2166136261) + hash(path, 40503);
}

/** The saved file's name: the picture's key, when it was saved, and its kind. */
export function pictureFileName(uri: string, stamp: number): string {
  const kind = /\.(png|jpe?g|webp|gif)$/i.exec(uri.split(/[?#]/)[0] ?? "")?.[1]?.toLowerCase() ?? "jpg";
  return `${pictureKey(uri)}.${stamp}.${kind}`;
}

/** From the saved files' names: the newest file of each picture, and the older copies to remove. */
export function newestFiles(names: readonly string[]): { newest: Record<string, string>; old: string[] } {
  const newest: Record<string, string> = {};
  const stamps: Record<string, number> = {};
  const old: string[] = [];
  for (const name of names) {
    const match = /^([0-9a-f]{16})\.(\d+)\.[a-z]+$/.exec(name);
    if (!match) continue;
    const key = match[1]!;
    const stamp = Number(match[2]);
    const kept = newest[key];
    if (kept === undefined || stamp > (stamps[key] ?? 0)) {
      if (kept !== undefined) old.push(kept);
      newest[key] = name;
      stamps[key] = stamp;
    } else old.push(name);
  }
  return { newest, old };
}

/** The picture to show: the copy saved on the device when there is one, otherwise the one on the internet. */
export function shownPicture(saved: Readonly<Record<string, string>>, uri: string | undefined): string | undefined {
  return uri ? (saved[pictureKey(uri)] ?? uri) : undefined;
}
