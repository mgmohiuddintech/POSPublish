import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { format, parseISO } from "date-fns";

import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { FlowShell } from "@/components/beanz/flow-shell";
import { ForceCloseDialog } from "@/components/beanz/force-close-dialog";
import { FullScreenLoading, LoadingState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, posApi } from "@/integrations/beanz";
import type { Company, Session } from "@/integrations/beanz/types";
import { mayOpen } from "@/pos/permissions";
import { mayCollect, mayForceClose, type Shift } from "@/pos/shifts";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

const DESCRIPTION = "The branches with a shift open right now, with force close.";

export const Route = createFileRoute("/open-shifts")({
  head: () => ({
    meta: [
      { title: "Open shifts · BeanzPOS" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Open shifts · BeanzPOS" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OpenShiftsPage,
});

function OpenShiftsPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  if (!allowed || !session || !company || !branch) return <FullScreenLoading />;
  return <OpenShiftsScreen session={session} company={company} />;
}

// Every shift open now in the branches the admin or manager may see. Any of them but their own can be force closed.
function OpenShiftsScreen({ session, company }: { session: Session; company: Company }) {
  const role = company.role ?? "";
  const allowed = mayCollect(role) && mayOpen("shiftClose", company);
  /** The shift being force closed now. */
  const [forcing, setForcing] = useState<Shift | null>(null);
  const open = useQuery({
    queryKey: ["open-shifts", session.user.id, company.id],
    queryFn: () => posApi.openShifts(session, company),
    enabled: allowed,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(open.error);
  const branches = open.data ?? [];
  const count = branches.reduce((sum, item) => sum + item.shifts.length, 0);

  return (
    <FlowShell
      wide
      title="Open shifts"
      description={
        <>
          {company.name} · {role === "admin" ? "All company branches" : "Your branches"}
        </>
      }
      actions={
        <Button asChild variant="outline" className="h-12">
          <Link to="/pos">
            <ArrowLeft />
            <BackHomeLabel />
          </Link>
        </Button>
      }
    >
      <div className="space-y-4">
        {!allowed ? (
          <p role="alert" className="rounded-lg bg-muted px-3.5 py-3 text-base font-medium">
            Only an admin or manager can see the open shifts.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                {open.isSuccess && count > 0
                  ? `${count} open ${count === 1 ? "shift" : "shifts"} in ${branches.length} ${branches.length === 1 ? "branch" : "branches"}. To force close one, count the cash in its drawer first.`
                  : "The branches with a shift open right now. You can force close a shift its cashier left open."}
              </p>
              <Button
                variant="outline"
                className="h-12"
                disabled={open.isFetching}
                onClick={() => void open.refetch()}
              >
                <RefreshCw />
                Refresh
              </Button>
            </div>
            {open.isError ? (
              <p role="alert" className="text-destructive">
                The open shifts couldn’t be loaded. {errorMessage(open.error)}{" "}
                <Button variant="outline" onClick={() => void open.refetch()}>
                  Try again
                </Button>
              </p>
            ) : open.isPending ? (
              <LoadingState label="Loading open shifts" />
            ) : branches.length === 0 ? (
              <p
                data-testid="no-open-shifts"
                className="rounded-xl border border-border p-6 text-base"
              >
                No shift is open in your branches.
              </p>
            ) : (
              <div data-testid="open-shift-branches" className="space-y-6">
                {branches.map((item) => (
                  <section key={item.branchId} aria-label={item.branchName} className="space-y-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="min-w-0 truncate text-xl font-bold">{item.branchName}</h2>
                      <p className="shrink-0 text-sm text-muted-foreground">
                        {item.shifts.length === 1
                          ? "1 open shift"
                          : `${item.shifts.length} open shifts`}
                      </p>
                    </div>
                    <ul className="space-y-3">
                      {item.shifts.map((shift) => (
                        <li
                          key={shift.id}
                          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-xl border border-border bg-card p-4"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="truncate text-lg font-bold">
                              {shift.cashierName || "Cashier"}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              Open since {format(parseISO(shift.openedAt), "dd MMM yyyy HH:mm")}
                            </p>
                            {shift.refusedName === null ? null : (
                              <p className="text-sm font-medium text-destructive">
                                {shift.refusedName || "Another cashier"} is waiting to use this till
                              </p>
                            )}
                            <p className="text-sm text-muted-foreground tabular-nums">
                              Opening cash {shift.openingCash.toFixed(2)} · {shift.salesCount}{" "}
                              {shift.salesCount === 1 ? "sale" : "sales"} ·{" "}
                              {shift.salesTotal.toFixed(2)} · Expected cash{" "}
                              {shift.expectedCash.toFixed(2)}
                            </p>
                          </div>
                          {mayForceClose(role, session.user.id, shift) ? (
                            <Button
                              className="h-12 shrink-0 px-5"
                              aria-label={`Force close ${shift.cashierName}'s shift, ${item.branchName}`}
                              onClick={() => setForcing(shift)}
                            >
                              Force close
                            </Button>
                          ) : (
                            <p className="max-w-40 shrink-0 text-sm text-muted-foreground">
                              Your own shift
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {forcing ? (
        <ForceCloseDialog
          session={session}
          company={company}
          shift={forcing}
          onClose={() => setForcing(null)}
          onClosed={() => void open.refetch()}
        />
      ) : null}
    </FlowShell>
  );
}
