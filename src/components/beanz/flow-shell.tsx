import { ChevronRight, LogOut, Maximize, Menu } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useBranding } from "@/branding/branding-provider";
import { webSaleOn } from "@/pos/branding";
import { roleLabel } from "@/pos/dashboard";
import { useSession } from "@/session/session-provider";
import { useSignOut } from "@/session/use-sign-out";

import { Brand } from "./brand";
import { toggleMenu } from "./menu-state";
import { CompanyLogoLink, HeaderMenu, SideMenu, useMenuPlace } from "./side-menu";

/** Page frame for every screen outside the till; it fills the page from edge to edge. */
export function FlowShell({
  title,
  description,
  children,
  bare = false,
  actions,
}: {
  /** The children bring their own cards instead of sitting in one. */
  bare?: boolean;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Kept for the screens that pass it; every screen now uses the full page width. */
  wide?: boolean;
  /** Controls shown beside the title. */
  actions?: ReactNode;
}) {
  const { session, company, branch } = useSession();
  // With a company and branch open, the side menu holds Sign Out and the way to every screen.
  const menu = Boolean(session && company && branch);
  const { signOut, signingOut } = useSignOut();
  // While Web Sale is on there is no side menu on any screen: the menu sits in the top bar.
  const { branding } = useBranding();
  const top = menu && webSaleOn(branding);

  const place = useMenuPlace();
  const initials = (session?.user.displayName ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");

  return (
    <div className="bg-workspace flex min-h-dvh">
      {/* The menu stays in view while a long screen scrolls. */}
      {top ? null : <SideMenu brand className="sticky top-0 h-dvh self-start" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-card">
          <div className="grid h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 sm:px-5">
            {menu ? (
              <div className="flex min-w-0 items-center gap-3">
                {top && company ? (
                  <CompanyLogoLink company={company} />
                ) : (
                  <Button variant="ghost" size="icon" className="hidden size-11 shrink-0 lg:inline-flex" aria-label="Fold or open the menu" title="Menu" onClick={toggleMenu}>
                    <Menu />
                  </Button>
                )}
                <p className="min-w-0 truncate text-sm font-medium text-muted-foreground">
                  <strong className="font-semibold text-foreground">{company?.name}</strong> · {branch?.name}
                </p>
              </div>
            ) : (
              <Brand />
            )}
            <div className="flex items-center gap-2">
              {top ? <HeaderMenu /> : null}
              {menu ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="hidden size-11 sm:inline-flex"
                  aria-label="Full screen"
                  title="Full screen"
                  onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}
                >
                  <Maximize />
                </Button>
              ) : null}
              {session && !top ? (
                <div className="flex items-center gap-2.5 sm:border-l sm:border-border sm:pl-4">
                  <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                    {initials}
                  </span>
                  <span className="hidden min-w-0 sm:block">
                    <span className="block max-w-48 truncate text-sm font-semibold text-foreground">{session.user.displayName}</span>
                    {company ? <span className="block text-xs text-muted-foreground">{roleLabel(company.role)}</span> : null}
                  </span>
                </div>
              ) : null}
              {menu ? null : (
                <Button variant="outline" className="h-11" onClick={signOut} disabled={signingOut}>
                  <LogOut />
                  Sign Out
                </Button>
              )}
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-3 py-6 sm:px-6 sm:py-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-foreground">{title}</h1>
              {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {place ? (
                <nav aria-label="You are here" className="hidden items-center gap-1.5 text-sm text-muted-foreground md:flex">
                  <span>{place.section || "Home"}</span>
                  <ChevronRight aria-hidden="true" className="size-4" />
                  <span className="font-semibold text-primary">{place.label}</span>
                </nav>
              ) : null}
              {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
            </div>
          </div>
          {bare ? (
            <div className="mt-5">{children}</div>
          ) : (
            <div className="mt-5 rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">{children}</div>
          )}
        </main>
      </div>
    </div>
  );
}
