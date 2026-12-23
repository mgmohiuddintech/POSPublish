import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { PosDatabase } from "./pos-database";
import { ApiError } from "./types";

let browserClient: SupabaseClient<PosDatabase> | undefined;

/** Usernames are credentials; Supabase Auth only stores them as deterministic synthetic emails. */
export function normalizeAuthUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function usernameAuthEmail(username: string): string {
  return `${normalizeAuthUsername(username)}@beanzpos.local`;
}

/** What Sign In sends: a real email address as typed (the system admin), otherwise the username's own. */
export function signInEmail(identifier: string): string {
  const value = normalizeAuthUsername(identifier);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : usernameAuthEmail(value);
}

/**
 * The signed-in session lives only in this client's memory. Nothing is written to localStorage,
 * the preview broker or cookies, so a reload or reopened tablet always asks for sign-in again.
 */
export function getSupabaseBrowser(): SupabaseClient<PosDatabase> {
  if (browserClient) return browserClient;

  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new ApiError("not_configured", "Supabase sign-in is not configured.");

  const values = new Map<string, string>();
  browserClient = createClient<PosDatabase>(url, key, {
    auth: {
      storage: {
        getItem: (name) => values.get(name) ?? null,
        setItem: (name, value) => {
          values.set(name, value);
        },
        removeItem: (name) => {
          values.delete(name);
        },
      },
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: "beanzpos-memory-auth",
    },
  });
  return browserClient;
}
