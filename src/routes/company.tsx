import { mayOpen } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, CircleAlert, ImagePlus, RefreshCw, Save } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { SelectField, TextField } from "@/components/beanz/field";
import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  errorMessage,
  isApiError,
  posApi,
  type Company,
  type CompanyDetailsInput,
  type Session,
} from "@/integrations/beanz";
import { companyDetailsInput, companyLogoProblem, trimmedCompanyDetails } from "@/pos/company";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";
import { BUSINESS_TYPES } from "@/signup/validation";

export const Route = createFileRoute("/company")({
  head: () => ({
    meta: [
      { title: "Company information · BeanzPOS" },
      {
        name: "description",
        content: "Manage your company's logo, registration, VAT and contact information.",
      },
      { property: "og:title", content: "Company information · BeanzPOS" },
      {
        property: "og:description",
        content: "Manage your company's logo, registration, VAT and contact information.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CompanyPage,
});

function CompanyPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company } = useSession();
  const navigate = useNavigate();
  const isAdmin = mayOpen("companies", company);

  useEffect(() => {
    if (allowed && !isAdmin) void navigate({ to: "/pos", replace: true });
  }, [allowed, isAdmin, navigate]);

  if (!allowed || !isAdmin || !session || !company) return <FullScreenLoading />;
  return <CompanyScreen session={session} company={company} />;
}

function CompanyScreen({ session, company }: { session: Session; company: Company }) {
  const details = useQuery({
    queryKey: ["company-details", session.user.id, company.id],
    queryFn: () => posApi.getCompanyDetails(session, company),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(details.error);

  let body;
  if (details.isPending) {
    body = <LoadingState label="Loading company information…" />;
  } else if (details.isError) {
    body = isApiError(details.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState
        tone="error"
        icon={<CircleAlert />}
        title="Company information couldn't be loaded"
        description={errorMessage(details.error)}
      >
        <Button
          className="h-12 px-5"
          onClick={() => void details.refetch()}
          disabled={details.isFetching}
        >
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else {
    body = <CompanyForm session={session} company={company} saved={details.data} />;
  }

  return (
    <FlowShell
      wide
      title="Company information"
      description={
        <>
          Logo, registration and contact details for{" "}
          <strong className="font-semibold text-foreground">{company.name}</strong>
        </>
      }
      actions={
        <Button asChild variant="outline" className="h-12 px-4">
          <Link to="/pos">
            <ArrowLeft /> <BackHomeLabel />
          </Link>
        </Button>
      }
    >
      {body}
    </FlowShell>
  );
}

function CompanyForm({
  session,
  company,
  saved,
}: {
  session: Session;
  company: Company;
  saved: Company;
}) {
  const queryClient = useQueryClient();
  const { updateCompany } = useSession();
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<CompanyDetailsInput>(() => companyDetailsInput(saved));
  const [errors, setErrors] = useState<Partial<Record<"name" | "businessType", string>>>({});
  const [logoProblem, setLogoProblem] = useState<string | null>(null);
  const queryKey = ["company-details", session.user.id, company.id];

  function applyUpdatedCompany(next: Company) {
    const updated: Company = { ...next, role: company.role ?? "admin" };
    queryClient.setQueryData(queryKey, updated);
    queryClient.setQueryData<Company[]>(["companies", session.user.id], (current) =>
      current?.map((item) => (item.id === updated.id ? updated : item)),
    );
    updateCompany(updated);
  }

  const save = useMutation({
    mutationFn: (input: CompanyDetailsInput) =>
      posApi.updateCompanyDetails(session, company, input),
    onSuccess: (next) => {
      applyUpdatedCompany(next);
      setDraft(companyDetailsInput(next));
    },
  });
  const upload = useMutation({
    mutationFn: (logo: File) => posApi.uploadCompanyLogo(session, company, logo),
    onSuccess: (next) => {
      applyUpdatedCompany(next);
      setLogoProblem(null);
    },
  });
  useExpireOnSessionError(save.error);
  useExpireOnSessionError(upload.error);

  const dirty = JSON.stringify(draft) !== JSON.stringify(companyDetailsInput(saved));
  const busy = save.isPending || upload.isPending;

  function change(key: keyof CompanyDetailsInput, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    save.reset();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const details = trimmedCompanyDetails(draft);
    const found: typeof errors = {};
    if (!details.name) found.name = "Enter the company name.";
    if (!details.businessType) found.businessType = "Choose the type of business.";
    setErrors(found);
    if (Object.keys(found).length === 0) save.mutate(details);
  }

  const text = (key: keyof CompanyDetailsInput) => ({
    value: draft[key],
    disabled: busy,
    onChange: (event: { target: { value: string } }) => change(key, event.target.value),
  });

  return (
    <div className="space-y-8">
      <section
        aria-labelledby="company-logo-heading"
        className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center"
      >
        <div className="flex size-32 items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted">
          {saved.logoUrl ? (
            <img
              data-testid="company-details-logo"
              src={saved.logoUrl}
              alt={`${saved.name} logo`}
              width={128}
              height={128}
              fetchPriority="high"
              className="size-full object-contain"
            />
          ) : (
            <ImagePlus aria-hidden="true" className="size-10 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0">
          <h2 id="company-logo-heading" className="text-lg font-bold text-foreground">
            Company logo
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Shown when selecting this company and on its POS screen. PNG, JPEG or WebP, up to 1 MB.
          </p>
          <input
            ref={fileInput}
            type="file"
            aria-label="Company logo file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              const problem = companyLogoProblem(file);
              setLogoProblem(problem);
              if (!problem) upload.mutate(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="mt-4 h-12 px-5"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            {upload.isPending ? <Spinner /> : <ImagePlus />}
            {upload.isPending ? `Uploading ${upload.variables.name}…` : "Choose new logo"}
          </Button>
          {logoProblem || (upload.isError && !isApiError(upload.error, "session_expired")) ? (
            <p role="alert" className="mt-3 text-sm font-medium text-destructive">
              {logoProblem ?? errorMessage(upload.error)}
            </p>
          ) : null}
          {upload.isSuccess && !upload.isPending ? (
            <p role="status" className="mt-3 text-sm font-medium text-accent-foreground">
              Company logo updated.
            </p>
          ) : null}
        </div>
      </section>

      <form onSubmit={submit} noValidate className="space-y-7 border-t border-border pt-7">
        <section aria-labelledby="legal-details-heading">
          <h2 id="legal-details-heading" className="mb-4 text-lg font-bold text-foreground">
            Registration and VAT
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="company-name"
              label="Company name"
              autoComplete="organization"
              error={errors.name}
              {...text("name")}
            />
            <SelectField
              id="company-business-type"
              label="Type of business"
              error={errors.businessType}
              {...text("businessType")}
            >
              <option value="">Choose…</option>
              {BUSINESS_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </SelectField>
            <TextField
              id="registration-number"
              label="Registration number"
              optional
              autoComplete="off"
              {...text("registrationNumber")}
            />
            <TextField
              id="vat-registration-number"
              label="VAT Registration number"
              optional
              autoComplete="off"
              {...text("vatRegistrationNumber")}
            />
            <div className="sm:col-span-2">
              <TextField
                id="vat-registration-name"
                label="VAT Registration Name"
                optional
                autoComplete="organization"
                {...text("vatRegistrationName")}
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="contact-details-heading">
          <h2 id="contact-details-heading" className="mb-4 text-lg font-bold text-foreground">
            Contact and address
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="company-email"
              label="Company email"
              type="email"
              optional
              autoComplete="email"
              {...text("email")}
            />
            <TextField
              id="company-phone"
              label="Company phone"
              type="tel"
              optional
              autoComplete="tel"
              {...text("phone")}
            />
            <div className="sm:col-span-2">
              <TextField
                id="company-address"
                label="Address"
                optional
                autoComplete="street-address"
                {...text("address")}
              />
            </div>
            <TextField
              id="company-city"
              label="City"
              optional
              autoComplete="address-level2"
              {...text("city")}
            />
            <TextField
              id="company-country"
              label="Country"
              optional
              autoComplete="country-name"
              {...text("country")}
            />
          </div>
        </section>

        {save.isError && !isApiError(save.error, "session_expired") ? (
          <div
            role="alert"
            className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive"
          >
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>The company information wasn't saved. {errorMessage(save.error)}</span>
          </div>
        ) : null}
        {save.isSuccess && !dirty ? (
          <p
            role="status"
            className="rounded-lg bg-accent px-3.5 py-3 text-sm font-medium text-accent-foreground"
          >
            Company information saved.
          </p>
        ) : null}

        <div className="flex justify-end border-t border-border pt-4">
          <Button type="submit" className="h-12 px-6" disabled={!dirty || busy}>
            {save.isPending ? <Spinner /> : <Save />} Save Company Information
          </Button>
        </div>
      </form>
    </div>
  );
}
