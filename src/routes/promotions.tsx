import { mayOpen } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CircleAlert, RefreshCw, Tag } from "lucide-react";
import { useEffect } from "react";

import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  errorMessage,
  isApiError,
  posApi,
  type Branch,
  type Company,
  type Session,
} from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { promotionSummary } from "@/pos/promotions";
import { DEFAULT_SETTINGS } from "@/pos/settings";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/promotions")({
  head: () => ({
    meta: [
      { title: "Offers · BeanzPOS" },
      { name: "description", content: "View the promotions and offers supplied for your company." },
      { property: "og:title", content: "Offers · BeanzPOS" },
      { property: "og:description", content: "View the promotions and offers supplied for your company." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PromotionsPage,
});

function PromotionsPage() {
  // Same stage as the POS: signed in with a company and branch chosen.
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  const navigate = useNavigate();
  const permitted = mayOpen("offers", company);

  useEffect(() => {
    if (allowed && !permitted) void navigate({ to: "/pos", replace: true });
  }, [allowed, permitted, navigate]);

  if (!allowed || !permitted || !session || !company || !branch) return <FullScreenLoading />;
  return <PromotionsScreen key={company.id} session={session} company={company} branch={branch} />;
}

function PromotionsScreen({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const queryKey = ["promotions", session.user.id, company.id];
  const options = { retry: false, staleTime: 0 } as const;

  const promotions = useQuery({ queryKey, queryFn: () => posApi.listPromotions(session, company), ...options });
  // The menu gives the groups and items an offer can be for.
  const products = useQuery({
    queryKey: ["products", session.user.id, company.id, branch.id],
    queryFn: () => posApi.listProducts(session, company, branch),
    ...options,
  });
  const settings = useQuery({
    queryKey: ["settings", session.user.id, company.id, branch.id],
    queryFn: () => posApi.getSettings(session, company, branch),
    ...options,
  });
  const currency = (settings.data ?? DEFAULT_SETTINGS).currency;

  const failed = [promotions, products].find((query) => query.isError);
  useExpireOnSessionError(failed?.error ?? null);

  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name;

  let body;
  if (failed) {
    body = isApiError(failed.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState tone="error" icon={<CircleAlert />} title="Offers couldn't be loaded" description={errorMessage(failed.error)}>
        <Button
          className="h-12 px-5"
          onClick={() => [promotions, products].forEach((query) => query.isError && void query.refetch())}
        >
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (!promotions.data || !products.data) {
    body = <LoadingState label="Loading offers…" />;
  } else if (promotions.data.length === 0) {
    body = <MessageState icon={<Tag />} title="No offers yet" description="No offers are currently available for this company." />;
  } else {
    body = (
      <>
        <ul aria-label="Offers" className="divide-y divide-border">
          {promotions.data.map((promotion) => (
            <li key={promotion.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_5rem]">
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground">{promotion.name}</p>
                <p className="text-sm text-muted-foreground">
                  {promotionSummary(promotion.rule, currency, productName)}
                  <span className="sm:hidden"> · {promotion.active ? "On" : "Off"}</span>
                </p>
              </div>
              <span
                className={cn(
                  "hidden w-fit rounded-full px-2.5 py-1 text-xs font-semibold sm:block",
                  promotion.active ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {promotion.active ? "On" : "Off"}
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <FlowShell
      wide
      title="Offers"
      description={
        <>
          Promotions that apply by themselves to orders at{" "}
          <strong className="font-semibold text-foreground">{company.name}</strong>
        </>
      }
      actions={
        <>
          <Button asChild variant="outline" className="h-12 px-4">
            <Link to="/pos">
              <ArrowLeft /> <BackHomeLabel />
            </Link>
          </Button>
        </>
      }
    >
      {body}
    </FlowShell>
  );
}
