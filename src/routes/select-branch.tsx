import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeftRight, CircleAlert, LogOut, RefreshCw, Store } from "lucide-react";
import { useEffect, useRef } from "react";

import { FlowShell } from "@/components/beanz/flow-shell";
import { SelectionList } from "@/components/beanz/selection-list";
import { FullScreenLoading, LoadingState, MessageState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError, posApi, type Branch } from "@/integrations/beanz";
import { autoSelection } from "@/session/flow";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/select-branch")({
  head: () => ({
    meta: [
      { title: "Select branch · BeanzPOS" },
      { name: "description", content: "Choose the branch to open the point of sale for." },
      { property: "og:title", content: "Select branch · BeanzPOS" },
      { property: "og:description", content: "Choose the branch to open the point of sale for." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SelectBranchPage,
});

function SelectBranchPage() {
  const allowed = useFlowGuard("/select-branch");
  const { session, company, companyCount, selectBranch, changeCompany, signOut } = useSession();
  const companyId = company?.id ?? "";
  const canChangeCompany = (companyCount ?? 0) > 1;

  const branches = useQuery({
    queryKey: ["branches", session?.user.id ?? "", companyId],
    queryFn: () => {
      if (!session || !company) throw new Error("No company selected");
      return posApi.listBranches(session, company.id);
    },
    enabled: allowed && session !== null && company !== null,
    retry: false,
    staleTime: 0,
  });

  // Applies the company and branch on the backend before the POS opens.
  const open = useMutation({
    mutationFn: async (input: { branch: Branch; count: number }) => {
      if (!session || !company) throw new Error("No company selected");
      await posApi.applyContext(session, company, input.branch);
      return input;
    },
    onSuccess: ({ branch, count }) => selectBranch(branch, count),
  });

  useExpireOnSessionError(branches.error);
  useExpireOnSessionError(open.error);

  const list = branches.data;
  const only = list && !branches.isFetching ? autoSelection(list) : null;
  const autoOpened = useRef<string | null>(null);
  const openBranch = open.mutate;

  useEffect(() => {
    if (!allowed || !only || autoOpened.current === only.id) return;
    autoOpened.current = only.id;
    openBranch({ branch: only, count: 1 });
  }, [allowed, only, openBranch]);

  if (!allowed) return <FullScreenLoading />;

  const changeCompanyButton = canChangeCompany ? (
    <Button variant="outline" className="h-12 px-5" onClick={changeCompany}>
      <ArrowLeftRight /> Choose another company
    </Button>
  ) : null;

  let body;
  if (branches.isPending) {
    body = <LoadingState label="Loading branches…" />;
  } else if (branches.isError) {
    body = isApiError(branches.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState
        tone="error"
        icon={<CircleAlert />}
        title="Branches couldn't be loaded"
        description={errorMessage(branches.error)}
      >
        <Button className="h-12 px-5" onClick={() => void branches.refetch()} disabled={branches.isFetching}>
          <RefreshCw /> Try again
        </Button>
        {changeCompanyButton}
      </MessageState>
    );
  } else if (branches.data.length === 0) {
    body = (
      <MessageState
        icon={<Store />}
        title="No branches available"
        description={`${company?.name ?? "This company"} has no branches you can open. Ask your administrator to assign one.`}
      >
        {changeCompanyButton}
        <Button variant={canChangeCompany ? "outline" : "default"} className="h-12 px-5" onClick={signOut}>
          <LogOut /> Sign Out
        </Button>
      </MessageState>
    );
  } else if (only) {
    body =
      open.isError && !isApiError(open.error, "session_expired") ? (
        <MessageState
          tone="error"
          icon={<CircleAlert />}
          title={`${only.name} couldn't be opened`}
          description={errorMessage(open.error)}
        >
          <Button className="h-12 px-5" onClick={() => openBranch({ branch: only, count: 1 })}>
            <RefreshCw /> Try again
          </Button>
          {changeCompanyButton}
        </MessageState>
      ) : (
        <LoadingState label={`Opening ${only.name}…`} />
      );
  } else {
    const all = branches.data;
    body = (
      <>
        {open.isError && !isApiError(open.error, "session_expired") ? (
          <div role="alert" className="mb-4 flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>That branch couldn't be opened. {errorMessage(open.error)}</span>
          </div>
        ) : null}
        <SelectionList
          label="branches"
          searchPlaceholder="Search branches"
          icon={<Store />}
          pendingId={open.isPending ? (open.variables?.branch.id ?? null) : null}
          items={all.map((b) => ({
            id: b.id,
            name: b.name,
            ...(b.code ? { code: b.code } : {}),
            ...(b.address ? { detail: b.address } : {}),
            ...(company?.logoUrl ? { imageUrl: company.logoUrl } : {}),
          }))}
          onSelect={(id) => {
            const branch = all.find((b) => b.id === id);
            if (branch && !open.isPending) openBranch({ branch, count: all.length });
          }}
        />
      </>
    );
  }

  const showChangeLink = canChangeCompany && branches.isSuccess && branches.data.length > 0;

  return (
    <FlowShell
      title="Select a branch"
      description={
        <>
          Branches for <strong className="font-semibold text-foreground">{company?.name}</strong>
        </>
      }
    >
      {body}
      {showChangeLink ? (
        <div className="mt-4 border-t border-border pt-4">
          <Button variant="ghost" className="h-11" onClick={changeCompany} disabled={open.isPending}>
            <ArrowLeftRight /> Change Company
          </Button>
        </div>
      ) : null}
    </FlowShell>
  );
}
