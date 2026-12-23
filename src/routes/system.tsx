import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, KeyRound, MonitorOff, Palette, ShieldAlert, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { brandingQueryKey, useBranding } from "@/branding/branding-provider";
import { logoFromFile } from "@/branding/logo-file";
import { SelectField, TextField } from "@/components/beanz/field";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, isApiError, posApi, type Session, type SystemCompany } from "@/integrations/beanz";
import {
  BRAND_COLORS,
  MASTER_DATA_LABELS,
  SYSTEM_NAME_MAX,
  brandingProblems,
  dangerConfirmed,
  webSaleOn,
  type BrandingProblems,
  type SystemBrandingInput,
  type ThemeMode,
} from "@/pos/branding";
import { resolveStage } from "@/session/flow";
import { useExpireOnSessionError, useSession } from "@/session/session-provider";
import { passwordError } from "@/signup/validation";

export const Route = createFileRoute("/system")({
  head: () => ({
    meta: [
      { title: "Danger Zone · BeanzPOS" },
      { name: "description", content: "System admin tools: system name, logo and colours, master data and invoice numbers." },
      { property: "og:title", content: "Danger Zone · BeanzPOS" },
      { property: "og:description", content: "System admin tools: system name, logo and colours, master data and invoice numbers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SystemPage,
});

const CARD = "rounded-2xl border border-border bg-card p-4 shadow-card sm:p-6";

function SystemPage() {
  const { session, company, branch } = useSession();
  const navigate = useNavigate();
  // The flow still decides where everyone else belongs; this screen only adds the system admin check.
  const stage = resolveStage({ session, company, branch });
  const allowed = session?.user.systemAdmin === true;
  useEffect(() => {
    if (!allowed) void navigate({ to: stage, replace: true });
  }, [allowed, stage, navigate]);
  if (!session || !allowed) return <FullScreenLoading />;

  return (
    <FlowShell
      bare
      wide
      title="Danger Zone"
      description="For the system admin only. Changes here apply to the whole system."
      actions={
        <Button asChild variant="outline" className="h-12 px-4">
          <Link to={stage === "/login" ? "/select-company" : stage}>
            <ArrowLeft /> Back
          </Link>
        </Button>
      }
    >
      <div className="space-y-6">
        <WebSaleSection session={session} />
        <LookSection session={session} />
        <DangerSection session={session} />
        <PasswordSection session={session} />
      </div>
    </FlowShell>
  );
}

function WebSaleSection({ session }: { session: Session }) {
  const { branding } = useBranding();
  const queryClient = useQueryClient();
  const enabled = webSaleOn(branding);
  const save = useMutation({
    mutationFn: (next: boolean) => posApi.saveWebSale(session, next),
    onSuccess: (saved) => {
      queryClient.setQueryData(brandingQueryKey, saved);
      toast.success(webSaleOn(saved) ? "Web Sale is enabled." : "Web Sale is disabled.");
    },
  });
  useExpireOnSessionError(save.error);

  return (
    <section aria-labelledby="web-sale-heading" className={CARD}>
      <h2 id="web-sale-heading" className="flex items-center gap-2 text-lg font-bold text-foreground">
        <MonitorOff aria-hidden="true" className="size-5" /> Web Sale
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Disabled means nobody sells on the website: after sign-in every user, manager and admin of every company
        sees a dashboard with the screens their role may open, instead of the selling screen. The mobile app keeps
        selling.
      </p>
      <div role="group" aria-label="Web Sale" className="mt-5 flex flex-wrap gap-2">
        {([true, false] as const).map((option) => (
          <Button
            key={String(option)}
            type="button"
            variant={enabled === option ? "default" : "outline"}
            aria-pressed={enabled === option}
            className="h-12 min-w-28 px-4"
            disabled={save.isPending}
            onClick={() => {
              if (enabled !== option) save.mutate(option);
            }}
          >
            {option ? "Enabled" : "Disabled"}
          </Button>
        ))}
      </div>
      {save.isError && !isApiError(save.error, "session_expired") ? (
        <p role="alert" className="mt-4 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
          Web Sale wasn't changed. {errorMessage(save.error)}
        </p>
      ) : null}
    </section>
  );
}

function LookSection({ session }: { session: Session }) {
  const { branding, logoUrl, builtInLogo } = useBranding();
  const queryClient = useQueryClient();
  const [name, setName] = useState(branding.name);
  const [theme, setTheme] = useState<ThemeMode>(branding.theme);
  const [color, setColor] = useState<string | null>(branding.primaryColor ?? null);
  /** undefined keeps the saved logo, null returns to the built-in one, text is a newly chosen one. */
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [problems, setProblems] = useState<BrandingProblems>({});
  const [logoProblem, setLogoProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // The saved look can arrive after this screen opens; show it until something is edited.
  const loaded = useRef(branding);
  useEffect(() => {
    if (loaded.current === branding) return;
    loaded.current = branding;
    setName(branding.name);
    setTheme(branding.theme);
    setColor(branding.primaryColor ?? null);
    setLogo(undefined);
  }, [branding]);

  const save = useMutation({
    mutationFn: (input: SystemBrandingInput) => posApi.saveBranding(session, input),
    onSuccess: (saved) => {
      queryClient.setQueryData(brandingQueryKey, saved);
      toast.success("The system look has been saved.");
    },
  });
  useExpireOnSessionError(save.error);

  async function chooseLogo(file: File | undefined) {
    if (!file) return;
    try {
      setLogo(await logoFromFile(file));
      setLogoProblem(null);
    } catch (problem) {
      setLogoProblem(problem instanceof Error ? problem.message : "That image couldn't be read.");
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const input: SystemBrandingInput = {
      name,
      theme,
      primaryColor: color,
      ...(logo === undefined ? {} : { logo }),
    };
    const found = brandingProblems(input);
    setProblems(found);
    if (Object.keys(found).length === 0) save.mutate(input);
  }

  const shownLogo = logo === undefined ? logoUrl : (logo ?? null);
  const usingBuiltIn = logo === null || (logo === undefined && builtInLogo);

  return (
    <section aria-labelledby="look-heading" className={CARD}>
      <h2 id="look-heading" className="flex items-center gap-2 text-lg font-bold text-foreground">
        <Palette aria-hidden="true" className="size-5" /> System name and look
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Shown to every company and user, including on the sign-in screen.
      </p>
      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-6">
        <TextField
          id="system-name"
          label="System name"
          maxLength={SYSTEM_NAME_MAX}
          value={name}
          error={problems.name}
          disabled={save.isPending}
          onChange={(event) => setName(event.target.value)}
        />

        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">System logo</p>
          <div className="flex flex-wrap items-center gap-4">
            {shownLogo ? (
              <img
                data-testid="system-logo-preview"
                src={shownLogo}
                alt="Current system logo"
                width={64}
                height={64}
                className="size-16 rounded-xl border border-border bg-white object-contain p-1"
              />
            ) : (
              <span className="flex size-16 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
                Built-in
              </span>
            )}
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label="System logo file"
              className="sr-only"
              onChange={(event) => {
                void chooseLogo(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <Button type="button" variant="outline" className="h-12 px-4" disabled={save.isPending} onClick={() => fileInput.current?.click()}>
              Choose logo
            </Button>
            {!usingBuiltIn ? (
              <Button type="button" variant="ghost" className="h-12 px-4" disabled={save.isPending} onClick={() => setLogo(null)}>
                Use built-in logo
              </Button>
            ) : null}
          </div>
          {(problems.logo ?? logoProblem) ? (
            <p role="alert" className="text-sm font-medium text-destructive">{problems.logo ?? logoProblem}</p>
          ) : (
            <p className="text-sm text-muted-foreground">PNG, JPEG or WebP. A square picture looks best.</p>
          )}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">Theme</legend>
          <div className="flex flex-wrap gap-2">
            {(["light", "dark"] as const).map((mode) => (
              <Button
                key={mode}
                type="button"
                variant={theme === mode ? "default" : "outline"}
                aria-pressed={theme === mode}
                className="h-12 min-w-28 px-4"
                disabled={save.isPending}
                onClick={() => setTheme(mode)}
              >
                {mode === "light" ? "Light" : "Dark"}
              </Button>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">Main colour</legend>
          <div className="flex flex-wrap items-center gap-2">
            {BRAND_COLORS.map((option) => {
              const selected = color === option.value;
              return (
                <button
                  key={option.name}
                  type="button"
                  aria-label={option.name}
                  aria-pressed={selected}
                  title={option.name}
                  disabled={save.isPending}
                  onClick={() => setColor(option.value)}
                  className="flex size-12 items-center justify-center rounded-full border-2 border-border text-white aria-pressed:border-foreground"
                  style={{ backgroundColor: option.value ?? "oklch(0.585 0.235 24)" }}
                >
                  {selected ? <Check aria-hidden="true" className="size-5" /> : null}
                </button>
              );
            })}
            <label className="ml-2 flex h-12 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground">
              Other colour
              <input
                type="color"
                aria-label="Other colour"
                value={color ?? "#e11d2e"}
                disabled={save.isPending}
                onChange={(event) => setColor(event.target.value.toLowerCase())}
                className="size-8 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </label>
          </div>
          {problems.primaryColor ? (
            <p role="alert" className="text-sm font-medium text-destructive">{problems.primaryColor}</p>
          ) : null}
        </fieldset>

        {save.isError && !isApiError(save.error, "session_expired") ? (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
            The look wasn't saved. {errorMessage(save.error)}
          </p>
        ) : null}
        <Button type="submit" className="h-12 px-6" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save look"}
        </Button>
      </form>
    </section>
  );
}

type DangerAction = "master" | "invoices";

function DangerSection({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const companies = useQuery({
    queryKey: ["system-companies", session.user.id],
    queryFn: () => posApi.listSystemCompanies(session),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(companies.error);
  const [companyId, setCompanyId] = useState("");
  const [deleteSales, setDeleteSales] = useState(false);
  const [action, setAction] = useState<DangerAction | null>(null);
  const company = companies.data?.find((item) => item.id === companyId) ?? null;

  useEffect(() => setDeleteSales(false), [companyId]);

  return (
    <section aria-labelledby="danger-heading" className={`${CARD} border-destructive/50`}>
      <h2 id="danger-heading" className="flex items-center gap-2 text-lg font-bold text-destructive">
        <ShieldAlert aria-hidden="true" className="size-5" /> Delete data and reset numbers
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        These actions cannot be undone. Choose the company first; each action asks you to type its name.
      </p>

      <div className="mt-5 space-y-5">
        {companies.isError && !isApiError(companies.error, "session_expired") ? (
          <div role="alert" className="space-y-3 rounded-lg bg-destructive/10 p-4 text-sm font-medium text-destructive">
            <p>Companies couldn't be loaded. {errorMessage(companies.error)}</p>
            <Button variant="outline" className="h-11" onClick={() => void companies.refetch()}>Try again</Button>
          </div>
        ) : !companies.data ? (
          <LoadingState label="Loading companies…" />
        ) : (
          <>
            <SelectField id="danger-company" label="Company" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
              <option value="">Choose a company</option>
              {companies.data.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}{item.code ? ` (${item.code})` : ""} — {item.branches} branches, {item.items} items, {item.sales} sales
                </option>
              ))}
            </SelectField>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
                <h3 className="font-bold text-foreground">Delete master data</h3>
                <p className="text-sm text-muted-foreground">
                  Deletes the company's groups, items with their photos and stock, stock history, discounts, offers,
                  tables, customers and held orders. Users, branches, settings, payment platforms and saved sales stay.
                </p>
                <Button
                  variant="destructive"
                  className="mt-auto h-12"
                  disabled={!company}
                  onClick={() => setAction("master")}
                >
                  <Trash2 /> Delete master data
                </Button>
              </div>

              <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
                <h3 className="font-bold text-foreground">Reset invoice numbers</h3>
                <p className="text-sm text-muted-foreground">
                  The next sale in every branch of the company starts again at INV-000001. Invoice numbers must stay
                  unique, so a company with saved sales can be reset only together with deleting those sales.
                </p>
                {company && company.sales > 0 ? (
                  <label className="flex items-start gap-3 rounded-lg bg-destructive/10 p-3 text-sm font-medium text-foreground">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-5 shrink-0 accent-[var(--destructive)]"
                      checked={deleteSales}
                      onChange={(event) => setDeleteSales(event.target.checked)}
                    />
                    <span>
                      Also delete this company's {company.sales} saved sales, with their items, payments and returns
                    </span>
                  </label>
                ) : null}
                <Button
                  variant="destructive"
                  className="mt-auto h-12"
                  disabled={!company || (company.sales > 0 && !deleteSales)}
                  onClick={() => setAction("invoices")}
                >
                  <TriangleAlert /> Reset invoice numbers
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      {company && action ? (
        <ConfirmDialog
          session={session}
          company={company}
          action={action}
          deleteSales={deleteSales}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            setDeleteSales(false);
            // Menus, stock, held orders and reports of the company are no longer what any screen has loaded.
            void queryClient.invalidateQueries();
          }}
        />
      ) : null}
    </section>
  );
}

function ConfirmDialog({
  session,
  company,
  action,
  deleteSales,
  onClose,
  onDone,
}: {
  session: Session;
  company: SystemCompany;
  action: DangerAction;
  deleteSales: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [typed, setTyped] = useState("");
  const confirmed = dangerConfirmed(typed, company.name);
  const run = useMutation({
    mutationFn: async (): Promise<string> => {
      if (action === "master") {
        const deleted = await posApi.deleteMasterData(session, company.id, typed);
        const parts = Object.entries(MASTER_DATA_LABELS).flatMap(([key, label]) =>
          (deleted[key] ?? 0) > 0 ? [`${deleted[key]} ${label.toLowerCase()}`] : [],
        );
        return parts.length > 0
          ? `Deleted from ${company.name}: ${parts.join(", ")}.`
          : `${company.name} had no master data to delete.`;
      }
      const result = await posApi.resetInvoiceNumbers(session, company.id, typed, deleteSales);
      return result.sales > 0
        ? `${company.name}: ${result.sales} sales deleted; invoice numbers start again at INV-000001.`
        : `${company.name}: invoice numbers start again at INV-000001.`;
    },
    onSuccess: (message) => {
      toast.success(message);
      onDone();
    },
  });
  useExpireOnSessionError(run.error);
  const title = action === "master" ? "Delete master data" : "Reset invoice numbers";

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !run.isPending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}?</DialogTitle>
          <DialogDescription>
            {action === "master"
              ? `Everything on the menu of ${company.name}, its stock, tables, customers and held orders will be deleted for good.`
              : deleteSales
                ? `All ${company.sales} saved sales of ${company.name} will be deleted for good, and invoice numbers start again at INV-000001.`
                : `Invoice numbers of ${company.name} start again at INV-000001.`}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmed && !run.isPending) run.mutate();
          }}
        >
          <TextField
            id="danger-confirm"
            label={`Type the company name to confirm: ${company.name}`}
            autoComplete="off"
            value={typed}
            disabled={run.isPending}
            onChange={(event) => setTyped(event.target.value)}
          />
          {run.isError && !isApiError(run.error, "session_expired") ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
              Nothing was changed. {errorMessage(run.error)}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-12 px-5" disabled={run.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" className="h-12 px-5" disabled={!confirmed || run.isPending}>
              {run.isPending ? "Working…" : title}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PasswordSection({ session }: { session: Session }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"password" | "confirmPassword", string>>>({});
  const change = useMutation({
    mutationFn: (next: string) => posApi.changeOwnPassword(session, next),
    onSuccess: () => {
      setPassword("");
      setConfirmPassword("");
      toast.success("Your password has been changed.");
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
    <section aria-labelledby="password-heading" className={CARD}>
      <h2 id="password-heading" className="flex items-center gap-2 text-lg font-bold text-foreground">
        <KeyRound aria-hidden="true" className="size-5" /> System admin password
      </h2>
      <form onSubmit={handleSubmit} noValidate className="mt-5 grid gap-4 md:grid-cols-2">
        <TextField
          id="system-password"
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
          id="system-password-confirm"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          error={errors.confirmPassword}
          disabled={change.isPending}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
        {change.isError && !isApiError(change.error, "session_expired") ? (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive md:col-span-2">
            The password wasn't changed. {errorMessage(change.error)}
          </p>
        ) : null}
        <div className="md:col-span-2">
          <Button type="submit" className="h-12 px-6" disabled={change.isPending}>
            {change.isPending ? "Saving…" : "Change password"}
          </Button>
        </div>
      </form>
    </section>
  );
}
