import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CircleAlert, RefreshCw, Save, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { CheckList } from "@/components/beanz/check-list";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError, posApi, type CompanyAdmin, type Session, type SystemCompany } from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { adminCompaniesProblem } from "@/pos/company-admins";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/company-admins")({
  validateSearch: (search: Record<string, unknown>): { admin?: string } => {
    const admin = search["admin"];
    return typeof admin === "string" && admin !== "" ? { admin } : {};
  },
  head: () => ({
    meta: [
      { title: "Company Admins · BeanzPOS" },
      { name: "description", content: "Choose the companies each admin handles." },
      { property: "og:title", content: "Company Admins · BeanzPOS" },
      { property: "og:description", content: "Choose the companies each admin handles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CompanyAdminsPage,
});

function CompanyAdminsPage() {
  // The flow still decides where everyone else belongs; this screen only adds the system admin check.
  const inFlow = useFlowGuard("/pos");
  const { session } = useSession();
  const navigate = useNavigate();
  const allowed = session?.user.systemAdmin === true;

  useEffect(() => {
    if (inFlow && !allowed) void navigate({ to: "/pos", replace: true });
  }, [inFlow, allowed, navigate]);

  if (!inFlow || !allowed || !session) return <FullScreenLoading />;
  return <CompanyAdminsScreen session={session} />;
}

function CompanyAdminsScreen({ session }: { session: Session }) {
  const navigate = Route.useNavigate();
  const { admin: chosenId } = Route.useSearch();
  const adminsKey = ["company-admins", session.user.id];
  const admins = useQuery({ queryKey: adminsKey, queryFn: () => posApi.listCompanyAdmins(session), retry: false, staleTime: 0 });
  const companies = useQuery({
    queryKey: ["system-companies", session.user.id],
    queryFn: () => posApi.listSystemCompanies(session),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(admins.error);
  useExpireOnSessionError(companies.error);

  const failed = admins.error ?? companies.error;
  const people = admins.data ?? [];
  const chosen = people.find((admin) => admin.id === chosenId) ?? people[0];

  let body;
  if (admins.isPending || companies.isPending) {
    body = <LoadingState label="Loading admins…" />;
  } else if (failed || !admins.data || !companies.data) {
    body = isApiError(failed, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState tone="error" icon={<CircleAlert />} title="Admins couldn't be loaded" description={errorMessage(failed)}>
        <Button
          className="h-12 px-5"
          disabled={admins.isFetching || companies.isFetching}
          onClick={() => {
            void admins.refetch();
            void companies.refetch();
          }}
        >
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (!chosen) {
    body = (
      <MessageState
        icon={<UsersRound />}
        title="No company admins yet"
        description="An admin appears here once a company signs up, or once a user is added on Users with the Admin role."
      />
    );
  } else {
    body = (
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <ul aria-label="Admins" className="flex flex-col gap-1">
          {people.map((admin) => (
            <li key={admin.id}>
              <button
                type="button"
                aria-pressed={admin.id === chosen.id}
                onClick={() => void navigate({ to: ".", search: { admin: admin.id }, replace: true })}
                className={cn(
                  "min-h-14 w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-hidden",
                  admin.id === chosen.id ? "bg-accent text-accent-foreground" : "",
                )}
              >
                <span className="block truncate font-semibold">{admin.displayName}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  @{admin.username} · {admin.companyIds.length === 1 ? "1 company" : `${admin.companyIds.length} companies`}
                  {admin.active ? "" : " · Disabled"}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <AdminCompanies key={chosen.id} session={session} admin={chosen} companies={companies.data} queryKey={adminsKey} />
      </div>
    );
  }

  return (
    <FlowShell
      wide
      title="Company Admins"
      description="Choose the companies each admin handles. The admin then manages the users of those companies."
      actions={
        <Button asChild variant="outline" className="h-12">
          <Link to="/pos">
            <ArrowLeft />
            <BackHomeLabel />
          </Link>
        </Button>
      }
    >
      {body}
    </FlowShell>
  );
}

function AdminCompanies({
  session,
  admin,
  companies,
  queryKey,
}: {
  session: Session;
  admin: CompanyAdmin;
  companies: SystemCompany[];
  queryKey: unknown[];
}) {
  const queryClient = useQueryClient();
  const [ticked, setTicked] = useState<string[]>(admin.companyIds);
  const changed = companies.some((company) => ticked.includes(company.id) !== admin.companyIds.includes(company.id));
  const problem = adminCompaniesProblem(ticked);

  const save = useMutation({
    mutationFn: () => posApi.setAdminCompanies(session, admin.id, ticked),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      toast.success(`${admin.displayName}'s companies are saved. They apply the next time ${admin.displayName} signs in.`);
    },
  });
  useExpireOnSessionError(save.error);

  return (
    <form
      aria-label={`Companies for ${admin.displayName}`}
      className="min-w-0 space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem && !save.isPending) save.mutate();
      }}
    >
      <div>
        <h2 className="text-lg font-bold">{admin.displayName}</h2>
        <p className="text-sm text-muted-foreground">
          A ticked company is handled by this admin: its users, branches, settings and menu. Unticking takes the company away.
        </p>
      </div>
      <CheckList
        legend="Companies this admin handles"
        items={companies.map((company) => ({
          id: company.id,
          label: company.name,
          detail: company.branches === 1 ? "1 branch" : `${company.branches} branches`,
        }))}
        selected={ticked}
        disabled={save.isPending}
        error={problem ?? undefined}
        empty="No companies yet."
        onChange={setTicked}
      />
      {save.isError && !isApiError(save.error, "session_expired") ? (
        <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(save.error)}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-12 px-5" disabled={!changed || problem !== null || save.isPending}>
          {save.isPending ? <Spinner /> : <Save />} Save companies
        </Button>
        <Button type="button" variant="outline" className="h-12 px-5" disabled={!changed || save.isPending} onClick={() => setTicked(admin.companyIds)}>
          Undo changes
        </Button>
      </div>
    </form>
  );
}
