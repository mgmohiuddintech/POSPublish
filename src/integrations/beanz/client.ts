/** The one shared HTTP client for the backend. UI code never calls fetch directly. */
import { apiBaseUrl } from "./config";
import { attachSession, type EndpointDef } from "./contract";
import { ApiError, type Session } from "./types";

export interface ApiRequestOptions {
  session?: Session | null;
  body?: unknown;
  query?: Record<string, string>;
  signal?: AbortSignal;
}

export async function apiRequest<T>(
  endpoint: EndpointDef | null,
  options: ApiRequestOptions = {},
): Promise<T> {
  if (!apiBaseUrl || !endpoint) {
    throw new ApiError("not_configured", "The API connection is not set up yet.");
  }

  const url = new URL(apiBaseUrl + endpoint.path);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(key, value);
  }

  let init: RequestInit = {
    method: endpoint.method,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
  };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  if (options.signal) init.signal = options.signal;
  if (options.session) init = attachSession(init, options.session);

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError("network", "Could not reach the server.");
  }

  if (response.status === 401) {
    // With a session the server no longer accepts it; without one the sign-in was refused.
    throw options.session
      ? new ApiError("session_expired", "The session has expired.", 401)
      : new ApiError("invalid_credentials", "The username or password is incorrect.", 401);
  }
  if (!response.ok) {
    throw new ApiError("server", `The server returned an error (${response.status}).`, response.status);
  }
  if (response.status === 204) return undefined as T;

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("server", "The server sent a response that could not be read.");
  }
}
