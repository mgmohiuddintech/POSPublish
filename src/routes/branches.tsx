import { mayOpen } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, Check, CircleAlert, Pencil, Plus, RefreshCw, Smartphone, Store, Trash2, UsersRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { CheckList } from "@/components/beanz/check-list";
import { TextField } from "@/components/beanz/field";
import { ExportExcelButton } from "@/components/beanz/export-excel-button";
import { FlowShell } from "@/components/beanz/flow-shell";
import { branchExportRows, masterExportFilename } from "@/pos/master-export";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  errorMessage,
  isApiError,
  posApi,
  previewMode,
  type BranchInput,
  type Company,
  type ManagedBranch,
  type Session,
  type StaffUser,
} from "@/integrations/beanz";
import { DEMO_BRANCH_LICENSE_KEYS } from "@/integrations/beanz/demo";
import { cn } from "@/lib/utils";
import { branchProblems, type BranchProblems } from "@/pos/branches";
import { DEVICE_STATUS_LABEL, type BranchDevice } from "@/pos/devices";
import { ADS_LINK_MAX } from "@/pos/settings";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/branches")({
  head: () => ({
    meta: [
      { title: "Branches · BeanzPOS" },
      { name: "description", content: "Add branches and choose which users can open each one." },
      { property: "og:title", content: "Branches · BeanzPOS" },
      { property: "og:description", content: "Add branches and choose which users can open each one." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BranchesPage,
});

function BranchesPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company } = useSession();
  const navigate = useNavigate();
  const isAdmin = mayOpen("branches", company);

  useEffect(() => {
    if (allowed && !isAdmin) void navigate({ to: "/pos", replace: true });
  }, [allowed, isAdmin, navigate]);

  if (!allowed || !isAdmin || !session || !company) return <FullScreenLoading />;
  return <BranchesScreen session={session} company={company} />;
}

type Editing = { mode: "add" } | { mode: "edit"; branch: ManagedBranch } | { mode: "users"; branch: ManagedBranch };

function ErrorNote({ error }: { error: unknown }) {
  if (!error || isApiError(error, "session_expired")) return null;
  return (
    <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
      <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{errorMessage(error)}</span>
    </div>
  );
}

function BranchesScreen({ session, company }: { session: Session; company: Company }) {
  const queryClient = useQueryClient();
  const { branch: currentBranch, branchCount, selectBranch } = useSession();
  const branchesKey = ["managed-branches", session.user.id, company.id];
  const usersKey = ["users", session.user.id, company.id];
  const [editing, setEditing] = useState<Editing | null>(null);

  const branches = useQuery({
    queryKey: branchesKey,
    queryFn: () => posApi.listManagedBranches(session, company),
    retry: false,
    staleTime: 0,
  });
  const users = useQuery({
    queryKey: usersKey,
    queryFn: () => posApi.listUsers(session, company),
    retry: false,
    staleTime: 0,
  });
  const devicesKey = ["branch-devices", session.user.id, company.id];
  // A device that asked to sell shows up here by itself while the admin has the screen open.
  const devices = useQuery({
    queryKey: devicesKey,
    queryFn: () => posApi.listBranchDevices(session, company),
    retry: false,
    staleTime: 0,
    refetchInterval: 20_000,
  });
  const decide = useMutation({
    mutationFn: ({ device, decision }: { device: BranchDevice; decision: "approve" | "remove" }) =>
      posApi.decideBranchDevice(session, company, device.id, decision),
    onSuccess: (_result, { device, decision }) => {
      toast.success(decision === "approve" ? `${device.name} can now sell.` : `${device.name} has been removed.`);
    },
    onError: () => toast.error("That device could not be changed. Try again."),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: devicesKey }),
  });
  useExpireOnSessionError(branches.error);
  useExpireOnSessionError(users.error);
  useExpireOnSessionError(devices.error);

  // Keep the open branch's name and the Change Branch choice in step with what was just saved.
  const list = branches.data;
  useEffect(() => {
    if (!list || !currentBranch) return;
    const saved = list.find((item) => item.id === currentBranch.id);
    if (!saved) return;
    const activeCount = list.filter((item) => item.active).length;
    const changed =
      saved.name !== currentBranch.name ||
      saved.code !== currentBranch.code ||
      saved.address !== currentBranch.address ||
      activeCount !== branchCount;
    if (!changed) return;
    selectBranch(
      {
        id: saved.id,
        companyId: saved.companyId,
        name: saved.name,
        ...(saved.code ? { code: saved.code } : {}),
        ...(saved.address ? { address: saved.address } : {}),
      },
      activeCount,
    );
  }, [list, currentBranch, branchCount, selectBranch]);

  function saved() {
    setEditing(null);
    void queryClient.invalidateQueries({ queryKey: branchesKey });
    void queryClient.invalidateQueries({ queryKey: usersKey });
    void queryClient.invalidateQueries({ queryKey: ["branches", session.user.id, company.id] });
  }

  const staff = (users.data ?? []).filter((user) => user.role !== "admin");
  const nameOf = (id: string) => users.data?.find((user) => user.id === id)?.displayName;

  let body;
  if (branches.isPending) {
    body = <LoadingState label="Loading branches…" />;
  } else if (branches.isError) {
    body = isApiError(branches.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState tone="error" icon={<CircleAlert />} title="Branches couldn't be loaded" description={errorMessage(branches.error)}>
        <Button className="h-12 px-5" onClick={() => void branches.refetch()} disabled={branches.isFetching}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (branches.data.length === 0) {
    body = <MessageState icon={<Store />} title="No branches yet" description="Add the first branch for this company." />;
  } else {
    body = (
      <ul aria-label="Branches" className="divide-y divide-border">
        {branches.data.map((branch) => {
          const names = branch.userIds.flatMap((id) => nameOf(id) ?? []);
          const device = devices.data?.find((item) => item.branchId === branch.id);
          return (
            <li key={branch.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                  <span className="truncate">{branch.name}</span>
                  {branch.code ? <span className="text-sm font-normal text-muted-foreground">{branch.code}</span> : null}
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-1 text-xs font-semibold",
                      branch.active ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {branch.active ? "Active" : "Disabled"}
                  </span>
                  {branch.id === currentBranch?.id ? (
                    <span className="text-sm font-normal text-muted-foreground">(open now)</span>
                  ) : null}
                </p>
                {branch.address ? <p className="truncate text-sm text-muted-foreground">{branch.address}</p> : null}
                <p className="mt-1 text-sm text-muted-foreground" data-testid={`branch-users-${branch.name}`}>
                  {names.length > 0
                    ? `Users: ${names.join(", ")}`
                    : branch.userIds.length > 0
                      ? `${branch.userIds.length} users assigned`
                      : "No users assigned yet. Admins can always open it."}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid={`branch-device-${branch.name}`}>
                  <Smartphone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  {devices.isError ? (
                    <span className="text-destructive">The mobile device couldn't be loaded.</span>
                  ) : !device ? (
                    <span className="text-muted-foreground">
                      {devices.isPending ? "Checking the mobile device…" : "No mobile device. A device asks by typing this branch's licence key in the app."}
                    </span>
                  ) : (
                    <>
                      <span className="min-w-0 truncate font-medium text-foreground">{device.name}</span>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-xs font-semibold",
                          device.status === "approved" ? "bg-accent text-accent-foreground" : "bg-primary/10 text-primary",
                        )}
                      >
                        {DEVICE_STATUS_LABEL[device.status]}
                      </span>
                      {device.requestedBy ? <span className="text-muted-foreground">asked by {device.requestedBy}</span> : null}
                      {device.status === "pending" ? (
                        <Button
                          className="h-11 px-4"
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ device, decision: "approve" })}
                          aria-label={`Approve ${device.name} for ${branch.name}`}
                        >
                          <Check /> Approve
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        className="h-11 px-4"
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ device, decision: "remove" })}
                        aria-label={`Remove ${device.name} from ${branch.name}`}
                      >
                        <Trash2 /> Remove
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <Button
                  variant="outline"
                  className="h-11 px-4"
                  onClick={() => setEditing({ mode: "users", branch })}
                  aria-label={`Assign users to ${branch.name}`}
                >
                  <UsersRound /> Assign users
                </Button>
                <Button
                  variant="outline"
                  className="h-11 px-4"
                  onClick={() => setEditing({ mode: "edit", branch })}
                  aria-label={`Edit ${branch.name}`}
                >
                  <Pencil /> Edit
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <FlowShell
      wide
      title="Branches"
      description={
        <>
          Branches of <strong className="font-semibold text-foreground">{company.name}</strong> and who can open them
        </>
      }
      actions={
        <>
          <Button asChild variant="outline" className="h-12 px-4">
            <Link to="/pos">
              <ArrowLeft /> <BackHomeLabel />
            </Link>
          </Button>
          <ExportExcelButton sheet="Branches" filename={masterExportFilename("Branches", company.name)} rows={() => branchExportRows(branches.data ?? [])} disabled={!branches.data?.length} />
          <Button className="h-12 px-5" onClick={() => setEditing({ mode: "add" })}>
            <Plus /> Add branch
          </Button>
        </>
      }
    >
      {body}
      {editing?.mode === "add" ? (
        <BranchDialog session={session} company={company} onClose={() => setEditing(null)} onSaved={saved} />
      ) : null}
      {editing?.mode === "edit" ? (
        <BranchDialog
          session={session}
          company={company}
          branch={editing.branch}
          isCurrent={editing.branch.id === currentBranch?.id}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      ) : null}
      {editing?.mode === "users" ? (
        <BranchUsersDialog
          session={session}
          company={company}
          branch={editing.branch}
          staff={staff}
          usersError={users.error}
          loading={users.isPending}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      ) : null}
    </FlowShell>
  );
}

function BranchDialog({
  session,
  company,
  branch,
  isCurrent = false,
  onClose,
  onSaved,
}: {
  session: Session;
  company: Company;
  branch?: ManagedBranch;
  isCurrent?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [input, setInput] = useState<BranchInput>({
    name: branch?.name ?? "",
    code: branch?.code ?? "",
    address: branch?.address ?? "",
    // Only an existing branch has an ads link; a new one gets it after it is added.
    ...(branch ? { adsUrl: branch.adsUrl ?? "" } : {}),
  });
  const [licenseKey, setLicenseKey] = useState("");
  const [active, setActive] = useState(branch?.active ?? true);
  const [errors, setErrors] = useState<BranchProblems>({});

  const save = useMutation({
    mutationFn: () =>
      branch
        ? posApi.updateBranch(session, company, branch.id, { ...input, active })
        : posApi.createBranch(session, company, input, licenseKey),
    // The form is closed only once the branch is really saved.
    onSuccess: (result) => {
      toast.success(branch ? `${result.name} has been saved.` : `${result.name} has been added.`);
      onSaved();
    },
  });
  useExpireOnSessionError(save.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const found = branchProblems(input, branch ? undefined : licenseKey);
    setErrors(found);
    if (Object.keys(found).length === 0) save.mutate();
  }

  const disabled = save.isPending;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{branch ? "Edit branch" : "Add branch"}</DialogTitle>
          <DialogDescription>
            {branch
              ? "Change the branch details or turn the branch off."
              : "Each new branch needs its own unused licence key."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <TextField
            id="branch-name"
            label="Branch name"
            autoComplete="off"
            value={input.name}
            error={errors.name}
            disabled={disabled}
            onChange={(event) => setInput({ ...input, name: event.target.value })}
          />
          <TextField
            id="branch-code"
            label="Branch code"
            optional
            autoComplete="off"
            value={input.code}
            disabled={disabled}
            onChange={(event) => setInput({ ...input, code: event.target.value })}
          />
          <TextField
            id="branch-address"
            label="Address"
            optional
            autoComplete="off"
            value={input.address}
            disabled={disabled}
            onChange={(event) => setInput({ ...input, address: event.target.value })}
          />
          {branch ? (
            <TextField
              id="branch-ads-link"
              label="Customer display ads link"
              optional
              type="url"
              inputMode="url"
              placeholder="https://"
              autoComplete="off"
              spellCheck={false}
              maxLength={ADS_LINK_MAX}
              hint="This branch's ads page. Its customer display shows it while no order is open. Leave it empty for no ads."
              value={input.adsUrl ?? ""}
              error={errors.adsUrl}
              disabled={disabled}
              onChange={(event) => setInput({ ...input, adsUrl: event.target.value })}
            />
          ) : null}
          {branch ? (
            <label className="flex min-h-13 cursor-pointer items-center gap-3 rounded-lg border border-input px-3.5 py-2.5">
              <input
                type="checkbox"
                className="size-6 shrink-0 accent-primary"
                checked={active}
                disabled={disabled || isCurrent}
                onChange={(event) => setActive(event.target.checked)}
              />
              <span>
                <span className="block font-semibold text-foreground">Branch is active</span>
                <span className="block text-sm text-muted-foreground">
                  {isCurrent
                    ? "You are working in this branch, so it can't be turned off here."
                    : "A disabled branch can't be opened by anyone."}
                </span>
              </span>
            </label>
          ) : (
            <TextField
              id="branch-license-key"
              label="Licence key"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              hint={
                previewMode
                  ? `Sample key: ${DEMO_BRANCH_LICENSE_KEYS[0]} (also 0002 to 0005). Each works once.`
                  : "A key works for one branch only."
              }
              value={licenseKey}
              error={errors.licenseKey}
              disabled={disabled}
              onChange={(event) => setLicenseKey(event.target.value)}
            />
          )}
          <ErrorNote error={save.error} />
          <DialogFooter>
            <Button type="submit" disabled={disabled} aria-busy={disabled} className="h-12 w-full px-6 sm:w-auto">
              {disabled ? <><Spinner /> Saving…</> : branch ? "Save branch" : "Add branch"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BranchUsersDialog({
  session,
  company,
  branch,
  staff,
  usersError,
  loading,
  onClose,
  onSaved,
}: {
  session: Session;
  company: Company;
  branch: ManagedBranch;
  staff: StaffUser[];
  usersError: unknown;
  loading: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState<string[]>(branch.userIds);
  const save = useMutation({
    mutationFn: () => posApi.setBranchUsers(session, company, branch.id, selected),
    onSuccess: () => {
      toast.success(`Users for ${branch.name} have been saved.`);
      onSaved();
    },
  });
  useExpireOnSessionError(save.error);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Users for {branch.name}</DialogTitle>
          <DialogDescription>
            Tick the users who may open this branch. Admins can always open every branch.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!save.isPending && !loading && !usersError) save.mutate();
          }}
        >
          {loading ? (
            <LoadingState label="Loading users…" />
          ) : usersError ? (
            <ErrorNote error={usersError} />
          ) : (
            <CheckList
              legend="Users"
              items={staff.map((user) => ({
                id: user.id,
                label: user.displayName,
                detail: `@${user.username} · ${user.role === "manager" ? "Manager" : "Cashier"}${user.active ? "" : " · Disabled"}`,
              }))}
              selected={selected}
              disabled={save.isPending}
              empty="There are no cashiers or managers yet. Add them on the Users screen."
              onChange={setSelected}
            />
          )}
          <ErrorNote error={save.error} />
          <DialogFooter>
            <Button
              type="submit"
              disabled={save.isPending || loading || Boolean(usersError)}
              aria-busy={save.isPending}
              className="h-12 w-full px-6 sm:w-auto"
            >
              {save.isPending ? <><Spinner /> Saving…</> : "Save users"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
