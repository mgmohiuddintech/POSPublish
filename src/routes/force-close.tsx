import { mayOpen } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { addDays, format, parseISO } from "date-fns";
import { FlowShell } from "@/components/beanz/flow-shell";
import { ForceCloseDialog } from "@/components/beanz/force-close-dialog";
import { FullScreenLoading, LoadingState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, posApi } from "@/integrations/beanz";
import type { Branch, Company, Session } from "@/integrations/beanz/types";
import { dateKey, reportRange } from "@/pos/reports";
import { FORCE_REQUEST_DAYS, forceOffered, mayCollect, type Shift } from "@/pos/shifts";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/force-close")({
  head: () => ({
    meta: [
      { title: "Force close requests · BeanzPOS" },
      { name: "description", content: "Shifts a cashier left open that keep the next cashier off the till." },
      { property: "og:title", content: "Force close requests · BeanzPOS" },
      { property: "og:description", content: "Shifts a cashier left open that keep the next cashier off the till." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForceClosePage,
});

function ForceClosePage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  if (!allowed || !session || !company || !branch) return <FullScreenLoading />;
  return <ForceCloseScreen session={session} company={company} branch={branch} />;
}

function ForceCloseScreen({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const role = company.role ?? "";
  const allowed = mayCollect(role) && mayOpen("shiftClose", company);
  /** The shift being force closed now. */
  const [forcing, setForcing] = useState<Shift | null>(null);
  const to = dateKey(new Date());
  const from = dateKey(addDays(new Date(), -FORCE_REQUEST_DAYS));
  const shifts = useQuery({
    queryKey: ["force-close-requests", session.user.id, company.id, branch.id, from, to],
    queryFn: () => posApi.listShifts(session, company, branch, reportRange("custom", from, to)!),
    enabled: allowed,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(shifts.error);
  const requests = (shifts.data ?? []).filter((shift) => forceOffered(role, session.user.id, shift));

  return (
    <FlowShell
      wide
      title="Force close requests"
      description={
        <>
          {company.name} · {role === "admin" ? "All company branches" : branch.name}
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
            Only an admin or manager can force close a shift.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                A shift appears here when its cashier left it open and another cashier was refused on that till because
                of it. Count the cash in that drawer, then close the shift.
              </p>
              <Button variant="outline" className="h-12" disabled={shifts.isFetching} onClick={() => void shifts.refetch()}>
                <RefreshCw />
                Refresh
              </Button>
            </div>
            {shifts.isError ? (
              <p role="alert" className="text-destructive">
                The requests couldn’t be loaded. {errorMessage(shifts.error)}{" "}
                <Button variant="outline" onClick={() => void shifts.refetch()}>
                  Try again
                </Button>
              </p>
            ) : shifts.isPending ? (
              <LoadingState label="Loading force close requests" />
            ) : requests.length === 0 ? (
              <p data-testid="no-force-requests" className="rounded-xl border border-border p-6 text-base">
                No shift is waiting to be force closed.
              </p>
            ) : (
              <ul data-testid="force-requests" className="space-y-3">
                {requests.map((shift) => (
                  <li
                    key={shift.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-xl border border-border bg-card p-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-lg font-bold">{shift.cashierName || "Cashier"}</p>
                      <p className="text-sm text-muted-foreground">
                        Shift open since {format(parseISO(shift.openedAt), "dd MMM yyyy HH:mm")}
                      </p>
                      <p className="text-sm font-medium">
                        {shift.refusedName || "Another cashier"} was refused on this till
                      </p>
                      <p className="text-sm text-muted-foreground tabular-nums">
                        Opening cash {shift.openingCash.toFixed(2)} · {shift.salesCount}{" "}
                        {shift.salesCount === 1 ? "sale" : "sales"} · Expected cash {shift.expectedCash.toFixed(2)}
                      </p>
                    </div>
                    <Button
                      className="h-12 shrink-0 px-5"
                      aria-label={`Force close ${shift.cashierName}'s shift`}
                      onClick={() => setForcing(shift)}
                    >
                      Force close
                    </Button>
                  </li>
                ))}
              </ul>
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
          onClosed={() => void shifts.refetch()}
        />
      ) : null}
    </FlowShell>
  );
}
