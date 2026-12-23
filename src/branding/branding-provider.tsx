import { queryOptions, useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

import builtInLogo from "@/assets/beanz-logo.png.asset.json";
import { posApi } from "@/integrations/beanz";
import {
  DEFAULT_SYSTEM_NAME,
  brandingCssVars,
  defaultBranding,
  type SystemBranding,
} from "@/pos/branding";

export const brandingQueryKey = ["system-branding"] as const;

/** Shared by the root loader, so the first page already arrives with the saved look. */
export const brandingQueryOptions = queryOptions({
  queryKey: brandingQueryKey,
  queryFn: () => posApi.getBranding(),
  staleTime: 5 * 60_000,
  retry: 1,
});

/** The look as attributes for <html>, so it is in place before the first paint. */
export function brandingRootProps(branding: SystemBranding | null | undefined): {
  className?: string;
  style?: Record<string, string>;
} {
  if (!branding) return {};
  const vars = brandingCssVars(branding);
  return {
    ...(branding.theme === "dark" ? { className: "dark" } : {}),
    ...(Object.keys(vars).length > 0 ? { style: vars } : {}),
  };
}

interface BrandingValue {
  name: string;
  logoUrl: string;
  /** True while the built-in logo is in use. */
  builtInLogo: boolean;
  branding: SystemBranding;
}

const fallback: BrandingValue = {
  name: DEFAULT_SYSTEM_NAME,
  logoUrl: builtInLogo.url,
  builtInLogo: true,
  branding: defaultBranding,
};
const BrandingContext = createContext<BrandingValue>(fallback);

const COLOR_VARS = [
  "--primary",
  "--primary-foreground",
  "--ring",
  "--primary-glow",
  "--accent",
  "--accent-foreground",
];

/**
 * Applies the system name, logo, theme and colour to the whole app. `initial` is what the
 * root loader read while the page was being prepared, so no built-in look flashes first.
 * Nothing is kept in browser storage; a failed load simply leaves the built-in look.
 */
export function BrandingProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: SystemBranding | null;
}) {
  const query = useQuery({
    ...brandingQueryOptions,
    ...(initial ? { initialData: initial } : {}),
  });
  const branding = query.data ?? defaultBranding;
  const path = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    const root = document.documentElement;
    const vars = brandingCssVars(branding);
    for (const name of COLOR_VARS) {
      const value = vars[name];
      if (value) root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    }
  }, [branding]);

  useEffect(() => {
    if (!branding.logoUrl) return;
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const previous = icon?.getAttribute("href") ?? null;
    icon?.setAttribute("href", branding.logoUrl);
    return () => {
      if (icon && previous) icon.setAttribute("href", previous);
    };
  }, [branding.logoUrl]);

  // Page titles are written with the built-in name; show the system admin's name instead.
  useEffect(() => {
    if (branding.name === DEFAULT_SYSTEM_NAME) return;
    const rename = () => {
      if (document.title.includes(DEFAULT_SYSTEM_NAME)) {
        document.title = document.title.replaceAll(DEFAULT_SYSTEM_NAME, branding.name);
      }
    };
    rename();
    const title = document.querySelector("title");
    if (!title) return;
    const observer = new MutationObserver(rename);
    observer.observe(title, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [branding.name, path]);

  const value = useMemo<BrandingValue>(
    () => ({
      name: branding.name,
      logoUrl: branding.logoUrl ?? builtInLogo.url,
      builtInLogo: !branding.logoUrl,
      branding,
    }),
    [branding],
  );
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding(): BrandingValue {
  return useContext(BrandingContext);
}
