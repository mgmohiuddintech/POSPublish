import { useIsFetching } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Building2, Store, UserRound } from "lucide-react";
import { useRef } from "react";

import { brandingQueryKey, useBranding } from "@/branding/branding-provider";
import { PosWorkspace } from "@/components/beanz/pos-workspace";
import { CompanyLogoLink, HeaderMenu, SideMenu } from "@/components/beanz/side-menu";
import { WebDashboard } from "@/components/beanz/web-dashboard";
import { webSaleOn } from "@/pos/branding";
import { FullScreenLoading } from "@/components/beanz/states";
import { useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/pos")({
  head: () => ({
    meta: [
      { title: "Point of sale · BeanzPOS" },
      { name: "description", content: "BeanzPOS point of sale." },
      { property: "og:title", content: "Point of sale · BeanzPOS" },
      { property: "og:description", content: "BeanzPOS point of sale." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PosPage,
});

function PosPage() {
  const allowed = useFlowGuard("/pos");
  const brand = useBranding();
  const { session, company, branch } = useSession();

  // Right after sign-in the Web Sale switch is asked again; wait for the answer before the first screen,
  // but never take an open till away for a later refresh.
  const checking = useIsFetching({ queryKey: brandingQueryKey }) > 0;
  const shown = useRef(false);
  if (!allowed || !session || !company || !branch) return <FullScreenLoading />;
  if (checking && !shown.current) return <FullScreenLoading />;
  shown.current = true;
  // The selling screen keeps the whole width: its menu sits in the top bar instead of down the side.
  const selling = webSaleOn(brand.branding);

  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="border-b border-border bg-card">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-2 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <CompanyLogoLink company={company} />
            <dl className="flex min-w-0 items-center gap-4 sm:gap-6">
              <div className="min-w-0">
                <dt className="flex items-center gap-1 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
                  <Building2 aria-hidden="true" className="size-3" /> Company
                </dt>
                <dd
                  data-testid="active-company"
                  className="truncate text-sm font-bold text-foreground sm:text-base"
                >
                  {company.name}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="flex items-center gap-1 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
                  <Store aria-hidden="true" className="size-3" /> Branch
                </dt>
                <dd
                  data-testid="active-branch"
                  className="truncate text-sm font-bold text-primary sm:text-base"
                >
                  {branch.name}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {selling ? (
              <HeaderMenu />
            ) : (
              <span
                data-testid="active-user"
                className="mr-1 hidden items-center gap-1.5 text-sm font-medium text-muted-foreground md:flex"
              >
                <UserRound aria-hidden="true" className="size-4" />
                <span className="max-w-40 truncate">{session.user.displayName}</span>
              </span>
            )}
            <div className="ml-1 hidden shrink-0 flex-col items-center gap-0.5 sm:flex">
              <img
                data-testid="brand-logo"
                src={brand.logoUrl}
                alt=""
                width={28}
                height={28}
                decoding="async"
                className="size-7 object-contain"
              />
              <span className="text-[0.625rem] leading-3 font-bold text-foreground">{brand.name}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {selling ? null : <SideMenu />}
        {selling ? (
          // Keyed by company and branch so order state never carries over between them.
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <PosWorkspace key={`${company.id}:${branch.id}`} session={session} company={company} branch={branch} />
          </div>
        ) : (
          <WebDashboard session={session} company={company} branch={branch} />
        )}
      </div>
    </div>
  );
}
