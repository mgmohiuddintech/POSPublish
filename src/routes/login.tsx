import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { AlertCircle, Eye, EyeOff, Info, LockKeyhole, Nfc, Settings2, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useBranding } from "@/branding/branding-provider";
import { BrandMark } from "@/components/beanz/brand";
import { FullScreenLoading, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage, integrationStatus, posApi, previewMode } from "@/integrations/beanz";
import { DEMO_PASSWORD, demoPreviewAccounts } from "@/integrations/beanz/demo";
import { CardReadError, cardReadMessage, readCardNumber } from "@/pos/nfc";
import { useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in · BeanzPOS" },
      { name: "description", content: "Sign in to BeanzPOS with your username and password." },
      { property: "og:title", content: "Sign in · BeanzPOS" },
      { property: "og:description", content: "Sign in to BeanzPOS with your username and password." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const allowed = useFlowGuard("/login");
  const brand = useBranding();
  const { signIn, notice } = useSession();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const submitting = useRef(false);

  const login = useMutation({
    mutationFn: (input: { username: string; password: string }) =>
      posApi.login(input.username, input.password),
    onSuccess: (session) => signIn(session),
    onSettled: () => {
      submitting.current = false;
    },
  });

  /** Sign in by tapping a staff card: "waiting" for the tap, then "checking" it with the server. */
  const [cardStep, setCardStep] = useState<"idle" | "waiting" | "checking">("idle");
  const [cardError, setCardError] = useState<string | null>(null);
  const listening = useRef<AbortController | null>(null);
  useEffect(() => () => listening.current?.abort(), []);

  async function signInWithCard() {
    if (cardStep !== "idle") {
      listening.current?.abort();
      return;
    }
    const controller = new AbortController();
    listening.current = controller;
    setFormError(null);
    setCardError(null);
    login.reset();
    setCardStep("waiting");
    try {
      const cardNumber = await readCardNumber(controller.signal);
      setCardStep("checking");
      const session = await posApi.loginWithCard(cardNumber);
      if (!controller.signal.aborted) signIn(session);
    } catch (problem) {
      if (problem instanceof CardReadError) setCardError(cardReadMessage(problem.problem));
      else if (!controller.signal.aborted) setCardError(errorMessage(problem));
    } finally {
      controller.abort();
      if (listening.current === controller) listening.current = null;
      setCardStep("idle");
    }
  }

  if (!allowed) return <FullScreenLoading label="Opening your workspace…" />;

  const blocked = !integrationStatus.ready;
  const error = formError ?? cardError ?? (login.isError ? errorMessage(login.error) : null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || submitting.current) return;
    if (!username.trim() || !password) {
      setFormError("Enter your username and password.");
      return;
    }
    setFormError(null);
    setCardError(null);
    submitting.current = true;
    login.mutate({ username: username.trim(), password });
  }

  return (
    <div className="bg-auth flex min-h-dvh items-center justify-center px-4 py-10">
      <main className="w-full max-w-md md:max-w-4xl">
        <div className="grid overflow-hidden rounded-2xl bg-card shadow-card md:grid-cols-2">
          <div className="flex flex-col justify-center px-6 py-10 sm:px-12 md:py-14">
            <div className="text-center">
              <p className="text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
                Welcome to
              </p>
              <div className="mt-3 flex items-center justify-center gap-2.5">
                <BrandMark className="size-10" />
                <h1 className="text-3xl font-extrabold tracking-tight text-primary">{brand.name}</h1>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                Sign in with your username and password.
              </p>
            </div>

            {notice === "expired" && !error ? (
              <div role="status" className="mt-6 flex gap-2.5 rounded-lg bg-accent px-3.5 py-3 text-sm text-accent-foreground">
                <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>Your session has expired. Sign in again to continue.</span>
              </div>
            ) : null}

            {blocked ? (
              <div role="alert" className="mt-6 rounded-lg border border-warning-border bg-warning px-3.5 py-3 text-sm text-warning-foreground">
                <p className="flex items-center gap-2 font-semibold">
                  <Settings2 aria-hidden="true" className="size-4 shrink-0" />
                  API connection not configured
                </p>
                <p className="mt-1.5">Sign-in is unavailable until this is completed:</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5">
                  {integrationStatus.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} noValidate className="mt-7 space-y-4">
              <div className="relative">
                <Label htmlFor="username" className="sr-only">
                  Username
                </Label>
                <UserRound
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="username"
                  name="username"
                  type="text"
                  placeholder="Username"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={blocked || login.isPending}
                  className="h-12 rounded-full bg-background pr-5 pl-12 text-base md:text-base"
                />
              </div>

              <div className="relative">
                <Label htmlFor="password" className="sr-only">
                  Password
                </Label>
                <LockKeyhole
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={blocked || login.isPending}
                  className="h-12 rounded-full bg-background pr-14 pl-12 text-base md:text-base"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute top-1 right-1 flex size-10 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
                </button>
              </div>

              {error ? (
                <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
                  <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              ) : null}

              <Button
                type="submit"
                disabled={blocked || login.isPending}
                aria-busy={login.isPending}
                className="bg-brand-gradient shadow-brand h-12 w-full rounded-full text-sm font-bold tracking-[0.15em] uppercase hover:brightness-95"
              >
                {login.isPending ? (
                  <>
                    <Spinner /> Signing in…
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={blocked || login.isPending}
                onClick={() => void signInWithCard()}
                className="h-12 w-full rounded-full text-sm font-semibold"
              >
                {cardStep === "idle" ? <Nfc /> : <Spinner />}
                {cardStep === "idle" ? "Sign in with Card" : "Cancel Card Sign-in"}
              </Button>
              {cardStep !== "idle" ? (
                <p role="status" className="text-center text-sm font-medium text-foreground">
                  {cardStep === "waiting"
                    ? "Hold your staff card against the back of this device…"
                    : "Signing in…"}
                </p>
              ) : null}
            </form>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              New to {brand.name}?{" "}
              <Link to="/signup" className="rounded font-semibold text-primary underline-offset-4 hover:underline">
                Create an account
              </Link>
            </p>
          </div>

          <div
            aria-hidden="true"
            className="bg-brand-gradient relative hidden min-h-[30rem] flex-col items-center justify-center overflow-hidden p-10 text-center text-primary-foreground md:flex"
          >
            <div className="absolute -top-24 -right-24 size-72 rounded-full bg-primary-foreground/10" />
            <div className="absolute -bottom-32 -left-20 size-96 rounded-full bg-primary-foreground/10" />
            <div className="absolute right-10 bottom-16 size-28 rounded-full bg-primary-foreground/10" />
            <BrandMark className="relative size-20 brightness-0 invert" />
            <p className="relative mt-5 text-4xl font-extrabold tracking-tight">{brand.name}</p>
            <p className="relative mt-2 text-sm font-medium tracking-[0.2em] uppercase opacity-90">
              Point of sale
            </p>
          </div>
        </div>

        {previewMode ? (
          <section aria-label="Preview mode" className="mx-auto mt-4 max-w-md rounded-xl border border-dashed border-border bg-card/90 px-4 py-3.5 text-sm">
            <p className="font-semibold text-foreground">Preview mode: sample data only</p>
            <p className="mt-0.5 text-muted-foreground">
              Password for both accounts: <code className="font-mono font-semibold text-foreground">{DEMO_PASSWORD}</code>
            </p>
            <ul className="mt-2 space-y-1 text-muted-foreground">
              {demoPreviewAccounts.map((account) => (
                <li key={account.username}>
                  <code className="font-mono font-semibold text-foreground">{account.username}</code>: {account.note}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </div>
  );
}
