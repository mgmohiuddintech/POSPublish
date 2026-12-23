import { createMiddleware } from "@tanstack/react-start";

import { getSupabaseBrowser } from "./supabase-browser";

/** Adds the in-memory Supabase bearer token to server-function requests, never to app storage. */
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const { data } = await getSupabaseBrowser().auth.getSession();
    const token = data.session?.access_token;
    return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  },
);
