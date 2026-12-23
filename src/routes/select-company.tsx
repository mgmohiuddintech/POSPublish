import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Building2, CircleAlert, Plus, RefreshCw, LogOut, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AddCompanyDialog } from "@/components/beanz/add-company-dialog";

import { FlowShell } from "@/components/beanz/flow-shell";
import { SelectionList } from "@/components/beanz/selection-list";
import { FullScreenLoading, LoadingState, MessageState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError, posApi } from "@/integrations/beanz";
import { autoSelection } from "@/session/flow";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/select-company")({
  head: () => ({
    meta: [
      { title: "Select company · BeanzPOS" },
      { name: "description", content: "Choose the company to work in." },
      { property: "og:title", content: "Select company · BeanzPOS" },
      { property: "og:description", content: "Choose the company to work in." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SelectCompanyPage,
});

function SelectCompanyPage() {
  const allowed = useFlowGuard("/select-company");
  const { session, selectCompany, signOut } = useSession();

  const companies = useQuery({
    queryKey: ["companies", session?.user.id ?? ""],
    queryFn: () => {
      if (!session) throw new Error("Not signed in");
      return posApi.listCompanies(session);
    },
    enabled: allowed && session !== null,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(companies.error);

  const [adding, setAdding] = useState(false);
  const systemAdmin = session?.user.systemAdmin === true;
  const addButton = (
    <Button className="h-12 px-4" onClick={() => setAdding(true)}>
      <Plus /> Add company
    </Button>
  );

  const list = companies.data;
  const only = list && !companies.isFetching ? autoSelection(list) : null;

  useEffect(() => {
    if (allowed && only) selectCompany(only, 1);
  }, [allowed, only, selectCompany]);

  if (!allowed) return <FullScreenLoading />;

  let body;
  if (companies.isPending || only) {
    body = <LoadingState label={only ? `Opening ${only.name}…` : "Loading your companies…"} />;
  } else if (companies.isError) {
    body = isApiError(companies.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState
        tone="error"
        icon={<CircleAlert />}
        title="Companies couldn't be loaded"
        description={errorMessage(companies.error)}
      >
        <Button className="h-12 px-5" onClick={() => void companies.refetch()} disabled={companies.isFetching}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (companies.data.length === 0 && session?.user.systemAdmin) {
    body = (
      <MessageState
        icon={<ShieldAlert />}
        title="System admin"
        description="This account isn't assigned to a company. Add a company, or open the Danger Zone to manage the whole system."
      >
        {addButton}
        <Button asChild variant="outline" className="h-12 px-5">
          <Link to="/system">
            <ShieldAlert /> Open Danger Zone
          </Link>
        </Button>
      </MessageState>
    );
  } else if (companies.data.length === 0) {
    body = (
      <MessageState
        icon={<Building2 />}
        title="No company access assigned"
        description="Your account isn't assigned to any company yet. Ask your administrator to give you access, then sign in again."
      >
        <Button className="h-12 px-5" onClick={signOut}>
          <LogOut /> Sign Out
        </Button>
      </MessageState>
    );
  } else {
    const all = companies.data;
    body = (
      <SelectionList
        label="companies"
        searchPlaceholder="Search companies"
        icon={<Building2 />}
        pendingId={null}
        items={all.map((c) => ({
          id: c.id,
          name: c.name,
          ...(c.code ? { code: c.code } : {}),
          ...(c.logoUrl ? { imageUrl: c.logoUrl } : {}),
        }))}
        onSelect={(id) => {
          const company = all.find((c) => c.id === id);
          if (company) selectCompany(company, all.length);
        }}
      />
    );
  }

  return (
    <FlowShell
      title="Select a company"
      description="Choose the company you're working in."
      {...(systemAdmin && (list?.length ?? 0) > 0
        ? {
            actions: (
              <>
                {addButton}
                <Button asChild variant="outline" className="h-12 px-4 text-destructive">
                  <Link to="/system">
                    <ShieldAlert /> Danger Zone
                  </Link>
                </Button>
              </>
            ),
          }
        : {})}
    >
      {body}
      {adding && session ? (
        <AddCompanyDialog
          session={session}
          onClose={() => setAdding(false)}
          onAdded={(company) => {
            setAdding(false);
            toast.success(`${company.name} has been added. Add its other branches under Branches.`);
            void companies.refetch();
            // Opens the new company straight away; its first branch is the only one, so it opens too.
            selectCompany(company, (list?.length ?? 0) + 1);
          }}
        />
      ) : null}
    </FlowShell>
  );
}
