import { contractReady } from "./contract";

const env = import.meta.env;

function readString(name: string): string {
  const value: unknown = env[name];
  return typeof value === "string" ? value.trim() : "";
}

/** Base URL of the existing backend, without a trailing slash. Empty when not set. */
export const apiBaseUrl = readString("VITE_API_BASE_URL").replace(/\/+$/, "");

/** Why the app runs on sample data: asked for explicitly, or because no backend connection exists yet. */
export type DemoReason = "preview" | "not_configured";

/**
 * Decides once, from configuration alone, whether the app runs on sample data.
 * A failed API call never changes this.
 */
export function resolveDemoReason(input: {
  demoRequested: boolean;
  apiBaseUrl: string;
  contractReady: boolean;
}): DemoReason | null {
  if (input.demoRequested) return "preview";
  if (!input.apiBaseUrl || !input.contractReady) return "not_configured";
  return null;
}

export const demoReason = resolveDemoReason({
  demoRequested: readString("VITE_ENABLE_DEMO_MODE").toLowerCase() === "true",
  apiBaseUrl,
  contractReady,
});

/** Sample POS data only: in-memory, no backend calls for menu, stock or orders. */
export const demoMode = demoReason !== null;
/** Explicit preview mode keeps the whole old demo, including its sample sign-in accounts. */
export const previewMode = demoReason === "preview";
/** Outside explicit preview, connected Supabase owns sign-in even while POS data is still sample data. */
export const supabaseAuthMode =
  !previewMode && Boolean(readString("VITE_SUPABASE_URL") && readString("VITE_SUPABASE_PUBLISHABLE_KEY"));

export interface IntegrationStatus {
  ready: boolean;
  issues: string[];
}

export function describeIntegration(input: {
  demoMode: boolean;
  apiBaseUrl: string;
  contractReady: boolean;
}): IntegrationStatus {
  if (input.demoMode) return { ready: true, issues: [] };
  const issues: string[] = [];
  if (!input.apiBaseUrl) issues.push("VITE_API_BASE_URL is not set.");
  if (!input.contractReady) {
    issues.push(
      "The backend API details (endpoints, payloads and authentication) have not been added yet.",
    );
  }
  return { ready: issues.length === 0, issues };
}

export const integrationStatus = describeIntegration({ demoMode, apiBaseUrl, contractReady });
