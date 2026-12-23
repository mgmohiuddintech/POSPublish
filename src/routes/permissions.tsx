import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CircleAlert, RefreshCw, Save, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError, posApi, type Company, type Session, type StaffUser } from "@/integrations/beanz";
import { cn } from "@/lib/utils";
import { roleLabel } from "@/pos/dashboard";
import { GRANTABLE, SCREEN_GROUPS, SCREENS, mayOpen, roleScreens, tickableScreens, tickedScreens, type ScreenKey } from "@/pos/permissions";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/permissions")({
  validateSearch: (search: Record<string, unknown>): { user?: string } => {
    const user = search["user"];
    return typeof user === "string" && user !== "" ? { user } : {};
  },
  head: () => ({
    meta: [
      { title: "Permissions · BeanzPOS" },
      { name: "description", content: "Choose the screens each user of your company may open." },
      { property: "og:title", content: "Permissions · BeanzPOS" },
      { property: "og:description", content: "Choose the screens each user of your company may open." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PermissionsPage,
});

function PermissionsPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company } = useSession();
  const navigate = useNavigate();
  const permitted = mayOpen("permissions", company);

  useEffect(() => {
    if (allowed && !permitted) void navigate({ to: "/pos", replace: true });
  }, [allowed, permitted, navigate]);

  if (!allowed || !permitted || !session || !company) return <FullScreenLoading />;
  return <PermissionsScreen session={session} company={company} />;
}

function PermissionsScreen({ session, company }: { session: Session; company: Company }) {
  const navigate = Route.useNavigate();
  const { user: chosenId } = Route.useSearch();
  const queryKey = ["users", session.user.id, company.id];
  const users = useQuery({ queryKey, queryFn: () => posApi.listUsers(session, company), retry: false, staleTime: 0 });
  useExpireOnSessionError(users.error);

  // Nobody sets their own screens: another admin of the company does.
  const people = (users.data ?? []).filter((user) => user.id !== session.user.id);
  const chosen = people.find((user) => user.id === chosenId) ?? people[0];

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
  } else if (!chosen) {
    body = <MessageState icon={<UsersRound />} title="No other users yet" description="Add a user on the Users screen, then choose their screens here." />;
  } else {
    body = (
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <ul aria-label="Users" className="flex flex-col gap-1">
          {people.map((user) => (
            <li key={user.id}>
              <button
                type="button"
                aria-pressed={user.id === chosen.id}
                onClick={() => void navigate({ to: ".", search: { user: user.id }, replace: true })}
                className={cn(
                  "min-h-14 w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-hidden",
                  user.id === chosen.id ? "bg-accent text-accent-foreground" : "",
                )}
              >
                <span className="block truncate font-semibold">{user.displayName}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  @{user.username} · {roleLabel(user.role)}
                  {user.active ? "" : " · Disabled"}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <UserScreens key={chosen.id} session={session} company={company} user={chosen} queryKey={queryKey} />
      </div>
    );
  }

  return (
    <FlowShell
      wide
      title="Permissions"
      description={<>Choose the screens each user of <strong className="font-semibold text-foreground">{company.name}</strong> may open on the website.</>}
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

function UserScreens({ session, company, user, queryKey }: { session: Session; company: Company; user: StaffUser; queryKey: unknown[] }) {
  const queryClient = useQueryClient();
  const saved = tickedScreens(user);
  const [ticked, setTicked] = useState<ScreenKey[]>(saved);
  const boxes = tickableScreens(user.role);
  const own = roleScreens(user.role);
  const changed = boxes.some((key) => ticked.includes(key) !== saved.includes(key));

  const save = useMutation({
    mutationFn: () => posApi.setUserScreens(session, company, user.id, ticked),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      toast.success(`${user.displayName}'s screens are saved. They apply the next time ${user.displayName} signs in.`);
    },
  });
  useExpireOnSessionError(save.error);

  const toggle = (key: ScreenKey) => setTicked((now) => (now.includes(key) ? now.filter((item) => item !== key) : [...now, key]));

  return (
    <form
      aria-label={`Screens for ${user.displayName}`}
      className="min-w-0 space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div>
        <h2 className="text-lg font-bold">{user.displayName}</h2>
        <p className="text-sm text-muted-foreground">
          {roleLabel(user.role)}. A ticked screen shows in this user's menu. “Extra” marks a screen their role does not have by itself.
        </p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-4">
        {SCREEN_GROUPS.map((group) => {
          const screens = SCREENS.filter((screen) => screen.group === group && boxes.includes(screen.key));
          if (screens.length === 0) return null;
          return (
            <fieldset key={group} className="min-w-0 rounded-xl border border-border p-3">
              <legend className="px-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">{group}</legend>
              {screens.map((screen) => (
                <label key={screen.key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={ticked.includes(screen.key)}
                    onChange={() => toggle(screen.key)}
                  />
                  <span className="min-w-0 flex-1 font-medium">{screen.label}</span>
                  {!own.includes(screen.key) && GRANTABLE.includes(screen.key) ? (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">Extra</span>
                  ) : null}
                </label>
              ))}
            </fieldset>
          );
        })}
      </div>
      {save.isError && !isApiError(save.error, "session_expired") ? (
        <p role="alert" className="text-sm font-medium text-destructive">{errorMessage(save.error)}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-12 px-5" disabled={!changed || save.isPending}>
          {save.isPending ? <Spinner /> : <Save />} Save permissions
        </Button>
        <Button type="button" variant="outline" className="h-12 px-5" disabled={!changed || save.isPending} onClick={() => setTicked(saved)}>
          Undo changes
        </Button>
      </div>
    </form>
  );
}
