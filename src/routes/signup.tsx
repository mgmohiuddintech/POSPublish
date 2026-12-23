import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, ArrowRight, BadgeCheck, Check, Settings2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { Brand } from "@/components/beanz/brand";
import { SelectField, TextField } from "@/components/beanz/field";
import { FullScreenLoading, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { errorMessage, integrationStatus, posApi, previewMode, type LicenseInfo } from "@/integrations/beanz";
import { DEMO_LICENSE_KEY } from "@/integrations/beanz/demo";
import { cn } from "@/lib/utils";
import { useFlowGuard, useSession } from "@/session/session-provider";
import {
  BUSINESS_TYPES,
  SIGNUP_STEPS,
  emptySignupForm,
  toRegistration,
  validateSignupStep,
  type SignupErrors,
  type SignupForm,
} from "@/signup/validation";

export const Route = createFileRoute("/signup")({
  head: () => ({
    meta: [
      { title: "Create an account · BeanzPOS" },
      { name: "description", content: "Set up your company, license and admin user on BeanzPOS." },
      { property: "og:title", content: "Create an account · BeanzPOS" },
      { property: "og:description", content: "Set up your company, license and admin user on BeanzPOS." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignupPage,
});

const STEP_INTRO = [
  "Tell us who is setting up the account.",
  "Tell us about the business this account is for.",
  "Enter the license key you received for BeanzPOS.",
  "Create the admin user. The admin signs in with this username and can add cashiers and other users.",
] as const;

function SignupPage() {
  // Signed-out screen: once the new admin is signed in, the guard moves them on.
  const allowed = useFlowGuard("/login");
  const { signIn } = useSession();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<SignupForm>(emptySignupForm);
  const [errors, setErrors] = useState<SignupErrors>({});
  const [license, setLicense] = useState<LicenseInfo | null>(null);
  const submitting = useRef(false);

  const verify = useMutation({
    mutationFn: (key: string) => posApi.verifyLicense(key),
    onSuccess: (info) => {
      setLicense(info);
      setStep(3);
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  const register = useMutation({
    mutationFn: () => posApi.register(toRegistration(form)),
    onSuccess: (session) => signIn(session),
    onSettled: () => {
      submitting.current = false;
    },
  });

  if (!allowed) return <FullScreenLoading label="Opening your workspace…" />;

  const blocked = !integrationStatus.ready;
  const busy = verify.isPending || register.isPending;
  const failure = step === 2 && verify.isError ? verify.error : step === 3 && register.isError ? register.error : null;

  function set<K extends keyof SignupForm>(key: K, value: SignupForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    if (key === "licenseKey") {
      setLicense(null);
      verify.reset();
    }
    if (key === "username") register.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || submitting.current) return;
    const found = validateSignupStep(step, form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    if (step === 2) {
      submitting.current = true;
      verify.mutate(form.licenseKey);
    } else if (step === 3) {
      submitting.current = true;
      register.mutate();
    } else {
      setStep(step + 1);
    }
  }

  const text = (key: keyof SignupForm) => ({
    value: form[key],
    error: errors[key],
    disabled: blocked || busy,
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
  });

  return (
    <div className="bg-auth flex min-h-dvh items-center justify-center px-4 py-10">
      <main className="w-full max-w-2xl">
        <div className="rounded-2xl bg-card p-6 shadow-card sm:p-10">
          <Brand />
          <h1 className="mt-6 text-2xl font-bold tracking-tight text-foreground">Create your account</h1>

          <ol aria-label="Signup steps" className="mt-6 grid grid-cols-4 gap-2">
            {SIGNUP_STEPS.map((name, index) => (
              <li key={name} aria-current={index === step ? "step" : undefined} className="min-w-0">
                <span
                  className={cn("block h-1.5 rounded-full", index <= step ? "bg-brand-gradient" : "bg-muted")}
                />
                <span className="mt-2 flex items-center gap-1.5 text-xs font-semibold sm:text-sm">
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full text-xs",
                      index < step
                        ? "bg-primary text-primary-foreground"
                        : index === step
                          ? "bg-accent text-accent-foreground"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {index < step ? <Check aria-hidden="true" className="size-3.5" /> : index + 1}
                  </span>
                  <span className={cn("hidden truncate sm:block", index > step && "text-muted-foreground")}>
                    {name}
                  </span>
                </span>
              </li>
            ))}
          </ol>

          <h2 className="mt-8 text-lg font-bold text-foreground">
            Step {step + 1} of {SIGNUP_STEPS.length}: {SIGNUP_STEPS[step]}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{STEP_INTRO[step]}</p>

          {blocked ? (
            <div role="alert" className="mt-5 rounded-lg border border-warning-border bg-warning px-3.5 py-3 text-sm text-warning-foreground">
              <p className="flex items-center gap-2 font-semibold">
                <Settings2 aria-hidden="true" className="size-4 shrink-0" />
                API connection not configured
              </p>
              <p className="mt-1.5">Signup is unavailable until this is completed:</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {integrationStatus.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="mt-6">
            <div className="grid gap-4 sm:grid-cols-2">
              {step === 0 ? (
                <>
                  <TextField id="fullName" label="Full name" autoComplete="name" autoFocus className="sm:col-span-2" {...text("fullName")} />
                  <TextField id="email" label="Email" type="email" autoComplete="email" {...text("email")} />
                  <TextField id="phone" label="Mobile number" type="tel" autoComplete="tel" optional {...text("phone")} />
                </>
              ) : null}

              {step === 1 ? (
                <>
                  <TextField id="companyName" label="Company name" autoComplete="organization" autoFocus {...text("companyName")} />
                  <SelectField id="businessType" label="Type of business" {...text("businessType")}>
                    <option value="">Choose…</option>
                    {BUSINESS_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </SelectField>
                  <TextField id="companyPhone" label="Company phone" type="tel" optional {...text("companyPhone")} />
                  <TextField
                    id="branchName"
                    label="First branch name"
                    hint="You can add more branches later."
                    {...text("branchName")}
                  />
                  <div className="sm:col-span-2">
                    <TextField id="address" label="Address" autoComplete="street-address" optional {...text("address")} />
                  </div>
                  <TextField id="city" label="City" autoComplete="address-level2" optional {...text("city")} />
                  <TextField id="country" label="Country" autoComplete="country-name" optional {...text("country")} />
                </>
              ) : null}

              {step === 2 ? (
                <div className="sm:col-span-2">
                  <TextField
                    id="licenseKey"
                    label="License key"
                    autoFocus
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="XXXXX-XXXX-XXXX-XXXX"
                    className="font-mono tracking-wider uppercase"
                    {...text("licenseKey")}
                  />
                </div>
              ) : null}

              {step === 3 ? (
                <>
                  {license ? (
                    <p className="flex items-center gap-2 rounded-lg bg-accent px-3.5 py-3 text-sm font-medium text-accent-foreground sm:col-span-2">
                      <BadgeCheck aria-hidden="true" className="size-4 shrink-0" />
                      License verified: {license.plan}
                    </p>
                  ) : null}
                  <div className="sm:col-span-2">
                    <TextField
                      id="username"
                      label="Admin username"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoFocus
                      {...text("username")}
                    />
                  </div>
                  <TextField
                    id="password"
                    label="Password"
                    type="password"
                    autoComplete="new-password"
                    hint="At least 8 characters."
                    {...text("password")}
                  />
                  <TextField
                    id="confirmPassword"
                    label="Confirm password"
                    type="password"
                    autoComplete="new-password"
                    {...text("confirmPassword")}
                  />
                </>
              ) : null}
            </div>

            {failure ? (
              <div role="alert" className="mt-4 flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
                <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>{errorMessage(failure)}</span>
              </div>
            ) : null}

            <div className="mt-8 flex items-center justify-between gap-3">
              {step > 0 ? (
                <Button type="button" variant="outline" className="h-12 px-5" disabled={busy} onClick={() => setStep(step - 1)}>
                  <ArrowLeft /> Back
                </Button>
              ) : (
                <span />
              )}
              <Button
                type="submit"
                disabled={blocked || busy}
                aria-busy={busy}
                className="bg-brand-gradient shadow-brand h-12 rounded-full px-7 text-sm font-bold tracking-wide hover:brightness-95"
              >
                {busy ? (
                  <>
                    <Spinner /> {step === 2 ? "Checking key…" : "Creating account…"}
                  </>
                ) : step === 3 ? (
                  "Create account"
                ) : (
                  <>
                    Continue <ArrowRight />
                  </>
                )}
              </Button>
            </div>
          </form>

          <p className="mt-8 border-t border-border pt-5 text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link to="/login" className="rounded font-semibold text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </div>

        {previewMode ? (
          <section aria-label="Preview mode" className="mx-auto mt-4 max-w-md rounded-xl border border-dashed border-border bg-card/90 px-4 py-3.5 text-sm">
            <p className="font-semibold text-foreground">Preview mode: sample data only</p>
            <p className="mt-0.5 text-muted-foreground">
              Sample license key: <code className="font-mono font-semibold text-foreground">{DEMO_LICENSE_KEY}</code>
            </p>
            <p className="mt-1 text-muted-foreground">
              Accounts created here are kept only until the page is reloaded.
            </p>
          </section>
        ) : null}
      </main>
    </div>
  );
}
