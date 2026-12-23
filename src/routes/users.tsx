import { mayOpen } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, ArrowRightLeft, CircleAlert, KeyRound, RefreshCw, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { CheckList } from "@/components/beanz/check-list";
import { CollectionCodeDialog } from "@/components/beanz/collection-code-dialog";
import { SelectField, TextField } from "@/components/beanz/field";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  errorMessage,
  isApiError,
  posApi,
  type Company,
  type ManagedBranch,
  type NewStaffUser,
  type Session,
  type StaffUser,
  type UserRole,
} from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";
import { mayCollect } from "@/pos/shifts";
import { mayBeMoved, moveProblems, moveTargets, type MoveProblems } from "@/pos/company-admins";
import { passwordError, usernameError } from "@/signup/validation";

export const Route = createFileRoute("/users")({
  head: () => ({
    meta: [
      { title: "Users · BeanzPOS" },
      { name: "description", content: "Manage the users of your company." },
      { property: "og:title", content: "Users · BeanzPOS" },
      { property: "og:description", content: "Manage the users of your company." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: UsersPage,
});

const ROLE_LABEL: Record<UserRole, string> = { admin: "Admin", manager: "Manager", cashier: "Cashier" };
const ROLES: UserRole[] = ["cashier", "manager", "admin"];

function UsersPage() {
  // Same stage as the POS: signed in with a company and branch chosen.
  const allowed = useFlowGuard("/pos");
  const { session, company } = useSession();
  const navigate = useNavigate();
  const isAdmin = mayOpen("users", company);

  useEffect(() => {
    if (allowed && !isAdmin) void navigate({ to: "/pos", replace: true });
  }, [allowed, isAdmin, navigate]);

  if (!allowed || !isAdmin || !session || !company) return <FullScreenLoading />;
  return <UsersScreen session={session} company={company} />;
}

function UsersScreen({ session, company }: { session: Session; company: Company }) {
  const queryClient = useQueryClient();
  const queryKey = ["users", session.user.id, company.id];
  const [adding, setAdding] = useState(false);
  const [passwordUser, setPasswordUser] = useState<StaffUser | null>(null);
  /** The admin or manager whose cash collection code is being set up. */
  const [codeUser, setCodeUser] = useState<StaffUser | null>(null);
  const [moveUser, setMoveUser] = useState<StaffUser | null>(null);

  // An admin who handles several companies may move a user to another of them.
  const companies = useQuery({
    queryKey: ["companies", session.user.id],
    queryFn: () => posApi.listCompanies(session),
    retry: false,
  });
  const targets = moveTargets(companies.data ?? [], company.id);

  const users = useQuery({
    queryKey,
    queryFn: () => posApi.listUsers(session, company),
    retry: false,
    staleTime: 0,
  });

  // Branch names for each user, and the choices when adding one.
  const branches = useQuery({
    queryKey: ["managed-branches", session.user.id, company.id],
    queryFn: () => posApi.listManagedBranches(session, company),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(branches.error);
  const branchList = branches.data ?? [];

  const toggle = useMutation({
    mutationFn: (user: StaffUser) => posApi.setUserActive(session, company, user.id, !user.active),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  useExpireOnSessionError(users.error);
  useExpireOnSessionError(toggle.error);

  let body;
  if (users.isPending) {
    body = <LoadingState label="Loading users…" />;
  } else if (users.isError) {
    body = isApiError(users.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState tone="error" icon={<CircleAlert />} title="Users couldn't be loaded" description={errorMessage(users.error)}>
        <Button className="h-12 px-5" onClick={() => void users.refetch()} disabled={users.isFetching}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else if (users.data.length === 0) {
    body = <MessageState icon={<UsersRound />} title="No users yet" description="Add the first user for this company." />;
  } else {
    body = (
      <>
        {toggle.isError && !isApiError(toggle.error, "session_expired") ? (
          <div role="alert" className="mb-4 flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{errorMessage(toggle.error)}</span>
          </div>
        ) : null}
        <ul aria-label="Users" className="divide-y divide-border">
          {users.data.map((user) => {
            const self = user.id === session.user.id;
            return (
              <li key={user.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_auto]">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {user.displayName}
                    {self ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    @{user.username}
                    <span className="sm:hidden">
                      {" "}
                      · {ROLE_LABEL[user.role]} · {user.active ? "Active" : "Disabled"}
                    </span>
                  </p>
                  {branches.isSuccess ? (
                    <p className="truncate text-sm text-muted-foreground" data-testid={`user-branches-${user.username}`}>
                      {user.role === "admin"
                        ? "All branches"
                        : user.branchIds.length === 0
                          ? "No branch assigned"
                          : branchList
                              .filter((branch) => user.branchIds.includes(branch.id))
                              .map((branch) => branch.name)
                              .join(", ")}
                    </p>
                  ) : null}
                </div>
                <span className="hidden text-sm font-semibold text-foreground sm:block">{ROLE_LABEL[user.role]}</span>
                <span
                  className={cn(
                    "hidden w-fit rounded-full px-2.5 py-1 text-xs font-semibold sm:block",
                    user.active ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {user.active ? "Active" : "Disabled"}
                </span>
                <div className="col-span-2 flex flex-wrap justify-end gap-2 sm:col-span-1">
                  {mayCollect(user.role) && user.active ? (
                    <Button
                      variant="outline"
                      className="h-11 px-4"
                      onClick={() => setCodeUser(user)}
                      aria-label={`Cash collection code for ${user.displayName}`}
                    >
                      <ShieldCheck /> {user.codeReady ? "Code set up" : "Set up code"}
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    className="h-11 px-4"
                    onClick={() => setPasswordUser(user)}
                    aria-label={self ? "Change your password" : `Reset password for ${user.displayName}`}
                  >
                    <KeyRound /> {self ? "Change password" : "Reset password"}
                  </Button>
                  {!self && mayBeMoved(user.role) && targets.length > 0 ? (
                    <Button
                      variant="outline"
                      className="h-11 px-4"
                      onClick={() => setMoveUser(user)}
                      aria-label={`Move ${user.displayName} to another company`}
                    >
                      <ArrowRightLeft /> Move
                    </Button>
                  ) : null}
                  {!self ? (
                    <Button
                      variant="outline"
                      className="h-11 w-24"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate(user)}
                      aria-label={`${user.active ? "Disable" : "Enable"} ${user.displayName}`}
                    >
                      {toggle.isPending && toggle.variables.id === user.id ? <Spinner /> : user.active ? "Disable" : "Enable"}
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </>
    );
  }

  return (
    <FlowShell
      wide
      title="Users"
      description={
        <>
          People who can sign in to <strong className="font-semibold text-foreground">{company.name}</strong>
        </>
      }
      actions={
        <>
          <Button asChild variant="outline" className="h-12 px-4">
            <Link to="/pos">
              <ArrowLeft /> <BackHomeLabel />
            </Link>
          </Button>
          <Dialog open={adding} onOpenChange={setAdding}>
            <DialogTrigger asChild>
              <Button className="h-12 px-5">
                <UserPlus /> Add user
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add user</DialogTitle>
                <DialogDescription>The new user signs in with this username and password.</DialogDescription>
              </DialogHeader>
              <AddUserForm
                session={session}
                company={company}
                branches={branchList.filter((branch) => branch.active)}
                onCreated={() => {
                  setAdding(false);
                  void queryClient.invalidateQueries({ queryKey });
                  void queryClient.invalidateQueries({ queryKey: ["managed-branches", session.user.id, company.id] });
                }}
              />
            </DialogContent>
          </Dialog>
        </>
      }
    >
      {body}
      {codeUser ? (
        <CollectionCodeDialog
          session={session}
          company={company}
          person={{ id: codeUser.id, name: codeUser.displayName, ready: codeUser.codeReady === true }}
          onClose={() => setCodeUser(null)}
          onReady={() => void queryClient.invalidateQueries({ queryKey })}
        />
      ) : null}
      {moveUser ? (
        <MoveUserDialog
          session={session}
          company={company}
          user={moveUser}
          targets={targets}
          onClose={() => setMoveUser(null)}
          onMoved={() => {
            setMoveUser(null);
            void queryClient.invalidateQueries({ queryKey: ["users", session.user.id] });
            void queryClient.invalidateQueries({ queryKey: ["managed-branches", session.user.id] });
          }}
        />
      ) : null}
      {passwordUser ? (
        <PasswordDialog
          session={session}
          company={company}
          user={passwordUser}
          self={passwordUser.id === session.user.id}
          onClose={() => setPasswordUser(null)}
        />
      ) : null}
    </FlowShell>
  );
}

function PasswordDialog({
  session,
  company,
  user,
  self,
  onClose,
}: {
  session: Session;
  company: Company;
  user: StaffUser;
  self: boolean;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"password" | "confirmPassword", string>>>({});
  const change = useMutation({
    mutationFn: (nextPassword: string) => posApi.setUserPassword(session, company, user.id, nextPassword),
    onSuccess: () => {
      toast.success(self ? "Your password has been changed." : `${user.displayName}'s password has been reset.`);
      onClose();
    },
  });
  useExpireOnSessionError(change.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (change.isPending) return;
    const found: Partial<Record<"password" | "confirmPassword", string>> = {};
    const problem = passwordError(password);
    if (problem) found.password = problem;
    else if (confirmPassword !== password) found.confirmPassword = "The passwords don't match.";
    setErrors(found);
    if (Object.keys(found).length === 0) change.mutate(password);
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{self ? "Change your password" : "Reset password"}</DialogTitle>
          <DialogDescription>
            {self
              ? "Use your new password the next time you sign in."
              : `${user.displayName} will use the new password the next time they sign in.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <TextField
            id="change-password"
            label="New password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters."
            value={password}
            error={errors.password}
            disabled={change.isPending}
            onChange={(event) => setPassword(event.target.value)}
          />
          <TextField
            id="confirm-change-password"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            error={errors.confirmPassword}
            disabled={change.isPending}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
          {change.isError && !isApiError(change.error, "session_expired") ? (
            <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{errorMessage(change.error)}</span>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={change.isPending} aria-busy={change.isPending} className="h-12 w-full px-6 sm:w-auto">
              {change.isPending ? <><Spinner /> Saving…</> : self ? "Change password" : "Reset password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveUserDialog({
  session,
  company,
  user,
  targets,
  onClose,
  onMoved,
}: {
  session: Session;
  company: Company;
  user: StaffUser;
  targets: Company[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const [targetId, setTargetId] = useState(targets.length === 1 ? (targets[0]?.id ?? "") : "");
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<MoveProblems>({});
  const target = targets.find((item) => item.id === targetId);

  // The branches of the company the user is going to; the old company's branches are left behind.
  const branches = useQuery({
    queryKey: ["managed-branches", session.user.id, targetId],
    queryFn: () => {
      if (!target) throw new Error("No company chosen");
      return posApi.listManagedBranches(session, target);
    },
    enabled: target !== undefined,
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(branches.error);
  const open = (branches.data ?? []).filter((branch) => branch.active);
  const onlyBranchId = open.length === 1 ? open[0]?.id : undefined;
  useEffect(() => {
    // A company with one branch has nothing to choose, so that branch is ticked already.
    if (onlyBranchId) setBranchIds([onlyBranchId]);
  }, [onlyBranchId]);

  const move = useMutation({
    mutationFn: () => posApi.moveUser(session, company, user.id, targetId, branchIds),
    onSuccess: () => {
      toast.success(`${user.displayName} now belongs to ${target?.name ?? "the other company"}.`);
      onMoved();
    },
  });
  useExpireOnSessionError(move.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (move.isPending) return;
    const found = moveProblems({ currentId: company.id, targetId, branchIds });
    setErrors(found);
    if (Object.keys(found).length === 0) move.mutate();
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {user.displayName}</DialogTitle>
          <DialogDescription>
            {user.displayName} leaves {company.name} and its branches, and signs in to the other company with the same username and password.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <SelectField
            id="move-user-company"
            label="Move to company"
            value={targetId}
            error={errors.company}
            disabled={move.isPending}
            onChange={(event) => {
              setTargetId(event.target.value);
              setBranchIds([]);
            }}
          >
            <option value="">Choose a company</option>
            {targets.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </SelectField>
          {target ? (
            branches.isPending ? (
              <LoadingState label="Loading branches…" />
            ) : branches.isError ? (
              <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(branches.error)}</p>
            ) : (
              <CheckList
                legend={`Branches of ${target.name} this user can open`}
                items={open.map((branch) => ({ id: branch.id, label: branch.name, ...(branch.code ? { detail: branch.code } : {}) }))}
                selected={branchIds}
                disabled={move.isPending}
                error={errors.branches}
                empty="No active branches in that company yet."
                onChange={setBranchIds}
              />
            )
          ) : null}
          {move.isError && !isApiError(move.error, "session_expired") ? (
            <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{errorMessage(move.error)}</span>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={move.isPending} aria-busy={move.isPending} className="h-12 w-full px-6 sm:w-auto">
              {move.isPending ? <><Spinner /> Moving…</> : "Move user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type AddUserErrors = Partial<Record<"displayName" | "username" | "password" | "branches", string>>;

function AddUserForm({
  session,
  company,
  branches,
  onCreated,
}: {
  session: Session;
  company: Company;
  branches: ManagedBranch[];
  onCreated: () => void;
}) {
  const [input, setInput] = useState<NewStaffUser>({ displayName: "", username: "", password: "", role: "cashier" });
  // A company with one branch has nothing to choose, so that branch is ticked already.
  const onlyBranch = branches.length === 1 ? branches[0] : undefined;
  const [branchIds, setBranchIds] = useState<string[]>(onlyBranch ? [onlyBranch.id] : []);
  const [errors, setErrors] = useState<AddUserErrors>({});

  const create = useMutation({
    mutationFn: (user: NewStaffUser) => posApi.createUser(session, company, user),
    onSuccess: onCreated,
  });
  useExpireOnSessionError(create.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending) return;
    const found: AddUserErrors = {};
    if (!input.displayName.trim()) found.displayName = "Enter the user's full name.";
    const username = usernameError(input.username);
    if (username) found.username = username;
    const password = passwordError(input.password);
    if (password) found.password = password;
    if (input.role !== "admin" && branchIds.length === 0) found.branches = "Choose at least one branch.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    create.mutate({
      ...input,
      displayName: input.displayName.trim(),
      username: input.username.trim(),
      branchIds: input.role === "admin" ? [] : branchIds,
    });
  }

  const disabled = create.isPending;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <TextField
        id="new-user-name"
        label="Full name"
        autoComplete="off"
        value={input.displayName}
        error={errors.displayName}
        disabled={disabled}
        onChange={(e) => setInput({ ...input, displayName: e.target.value })}
      />
      <TextField
        id="new-user-username"
        label="Username"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={input.username}
        error={errors.username}
        disabled={disabled}
        onChange={(e) => setInput({ ...input, username: e.target.value })}
      />
      <TextField
        id="new-user-password"
        label="Password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters."
        value={input.password}
        error={errors.password}
        disabled={disabled}
        onChange={(e) => setInput({ ...input, password: e.target.value })}
      />
      <SelectField
        id="new-user-role"
        label="Role"
        value={input.role}
        disabled={disabled}
        onChange={(e) => {
          const role = ROLES.find((r) => r === e.target.value);
          if (role) setInput({ ...input, role });
        }}
      >
        {ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABEL[role]}
          </option>
        ))}
      </SelectField>
      {input.role === "admin" ? (
        <p className="rounded-lg bg-muted px-3.5 py-3 text-sm text-muted-foreground">Admins can open every branch.</p>
      ) : (
        <CheckList
          legend="Branches this user can open"
          items={branches.map((branch) => ({
            id: branch.id,
            label: branch.name,
            ...(branch.code ? { detail: branch.code } : {}),
          }))}
          selected={branchIds}
          disabled={disabled}
          error={errors.branches}
          empty="No active branches yet. Add one on the Branches screen."
          onChange={setBranchIds}
        />
      )}

      {create.isError && !isApiError(create.error, "session_expired") ? (
        <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{errorMessage(create.error)}</span>
        </div>
      ) : null}

      <DialogFooter>
        <Button type="submit" disabled={disabled} aria-busy={disabled} className="h-12 w-full px-6 sm:w-auto">
          {disabled ? (
            <>
              <Spinner /> Adding…
            </>
          ) : (
            "Add user"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
