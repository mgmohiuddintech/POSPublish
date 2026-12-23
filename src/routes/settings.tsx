import { mayOpen } from "@/pos/permissions";
import { BackHomeLabel } from "@/components/beanz/back-home-label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, CircleAlert, CircleCheck, RefreshCw, Save } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { FlowShell } from "@/components/beanz/flow-shell";
import { PrinterSettings } from "@/components/beanz/printer-settings";
import { FullScreenLoading, LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  errorMessage,
  isApiError,
  posApi,
  type Branch,
  type Company,
  type ConfigurablePaymentMethod,
  type CurrencyCode,
  type AdsRun,
  type AdsSide,
  type AdsSize,
  type DisplayLayout,
  type BranchAppearance,
  type KeyboardMode,
  type MenuView,
  type Session,
  type SystemSettings,
} from "@/integrations/beanz";
import { BRANCH_PAYMENT_METHODS } from "@/pos/checkout";
import { ADS_RUNS, ADS_SIDES, ADS_SIZES, ADS_WAITS, APPEARANCES, CARDS_PER_ROW_OPTIONS, CURRENCIES, DISPLAY_LAYOUTS, KEYBOARD_MODES, MENU_VIEWS, parseTaxPercent } from "@/pos/settings";
import { copyPrinting } from "@/pos/printing";
import { useExpireOnSessionError, useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "System Settings · BeanzPOS" },
      { name: "description", content: "Manage stock, payment methods, tax, cashier screen, currency, printers and printout templates for each branch." },
      { property: "og:title", content: "System Settings · BeanzPOS" },
      { property: "og:description", content: "Manage stock, payment methods, tax, cashier screen, currency, printers and printout templates for each branch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  // Same stage as the POS: signed in with a company and branch chosen.
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  const navigate = useNavigate();
  const isAdmin = mayOpen("settings", company);

  useEffect(() => {
    if (allowed && !isAdmin) void navigate({ to: "/pos", replace: true });
  }, [allowed, isAdmin, navigate]);

  if (!allowed || !isAdmin || !session || !company || !branch) return <FullScreenLoading />;
  // Keyed by branch: another branch's unsaved choices never carry over.
  return <SettingsScreen key={branch.id} session={session} company={company} branch={branch} />;
}

function SettingsScreen({ session, company, branch }: { session: Session; company: Company; branch: Branch }) {
  const settings = useQuery({
    queryKey: ["settings", session.user.id, company.id, branch.id],
    queryFn: () => posApi.getSettings(session, company, branch),
    retry: false,
    staleTime: 0,
  });
  useExpireOnSessionError(settings.error);

  let body;
  if (settings.isPending) {
    body = <LoadingState label="Loading settings…" />;
  } else if (settings.isError) {
    body = isApiError(settings.error, "session_expired") ? (
      <LoadingState label="Signing you out…" />
    ) : (
      <MessageState
        tone="error"
        icon={<CircleAlert />}
        title="Settings couldn't be loaded"
        description={errorMessage(settings.error)}
      >
        <Button className="h-12 px-5" onClick={() => void settings.refetch()} disabled={settings.isFetching}>
          <RefreshCw /> Try again
        </Button>
      </MessageState>
    );
  } else {
    body = <SettingsForm session={session} company={company} branch={branch} saved={settings.data} />;
  }

  return (
    <FlowShell
      wide
      title="System Settings"
      description={
        <>
          Settings for <strong className="font-semibold text-foreground" data-testid="settings-branch">{branch.name}</strong> ·{" "}
          {company.name}. Each branch keeps its own settings; use Change Branch on POS to set another branch.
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

function SettingsForm({
  session,
  company,
  branch,
  saved,
}: {
  session: Session;
  company: Company;
  branch: Branch;
  saved: SystemSettings;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(saved);
  const [justSaved, setJustSaved] = useState(false);
  // Typed text of the tax rate; the draft only takes it once it is a valid rate.
  const [taxText, setTaxText] = useState(String(saved.taxPercent));
  const taxInvalid = parseTaxPercent(taxText) === null;

  const save = useMutation({
    mutationFn: (next: SystemSettings) => posApi.saveSettings(session, company, branch, next),
    onSuccess: (next) => {
      queryClient.setQueryData(["settings", session.user.id, company.id, branch.id], next);
      setDraft(next);
      setTaxText(String(next.taxPercent));
      setJustSaved(true);
    },
  });
  useExpireOnSessionError(save.error);

  function change(patch: Partial<SystemSettings>) {
    setDraft((current) => ({ ...current, ...patch }));
    setJustSaved(false);
    save.reset();
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending && !taxInvalid) save.mutate(draft);
      }}
      className="space-y-7"
    >
      <Section title="Stock">
        <label className={OPTION} htmlFor="sell-negative-stock">
          <Checkbox
            id="sell-negative-stock"
            className="mt-0.5 size-5"
            checked={draft.sellNegativeStock}
            onCheckedChange={(checked) => change({ sellNegativeStock: checked === true })}
          />
          <span className="min-w-0">
            <span className="block font-semibold text-foreground">Sale negative stock</span>
            <span className="block text-sm text-muted-foreground">
              Items can still be sold when their stock is zero. The stock then shows below zero.
            </span>
          </span>
        </label>
      </Section>

      <Section title="Cashier screen view" labelId="menu-view-label">
        <RadioGroup
          aria-labelledby="menu-view-label"
          value={draft.menuView}
          onValueChange={(value) => change({ menuView: value as MenuView })}
          className="grid gap-3 sm:grid-cols-2"
        >
          {MENU_VIEWS.map((view) => (
            <label key={view.value} className={OPTION} htmlFor={`menu-view-${view.value}`}>
              <RadioGroupItem id={`menu-view-${view.value}`} value={view.value} className="mt-0.5 size-5" />
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">{view.label}</span>
                <span className="block text-sm text-muted-foreground">{view.hint}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </Section>

      <Section title="Items or groups in a row on the cashier screen" labelId="cards-per-row-label">
        <RadioGroup
          aria-labelledby="cards-per-row-label"
          value={String(draft.cardsPerRow)}
          onValueChange={(value) => change({ cardsPerRow: Number(value) })}
          className="grid grid-cols-3 gap-3 sm:grid-cols-5"
        >
          {CARDS_PER_ROW_OPTIONS.map((count) => (
            <label key={count} className={OPTION} htmlFor={`cards-per-row-${count}`}>
              <RadioGroupItem id={`cards-per-row-${count}`} value={String(count)} className="mt-0.5 size-5" />
              <span className="font-semibold text-foreground">{count}</span>
            </label>
          ))}
        </RadioGroup>
        <p className="mt-2 text-sm text-muted-foreground">Phones always show 2 in a row.</p>
      </Section>

      <Section title="Customer display columns" labelId="display-layout-label">
        <RadioGroup
          aria-labelledby="display-layout-label"
          value={draft.displayLayout}
          onValueChange={(value) => change({ displayLayout: value as DisplayLayout })}
          className="grid gap-3"
        >
          {DISPLAY_LAYOUTS.map((layout) => (
            <label key={layout.value} className={OPTION} htmlFor={`display-layout-${layout.value}`}>
              <RadioGroupItem id={`display-layout-${layout.value}`} value={layout.value} className="mt-0.5 size-5" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-foreground">{layout.label}</span>
                <span className="mt-1 flex justify-between gap-3 text-sm text-muted-foreground">
                  {layout.columns.map((column) => (
                    <span key={column}>{column}</span>
                  ))}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </Section>

      <Section title="Customer display ads" labelId="ads-size-label">
        <p className="mb-3 text-sm text-muted-foreground">
          {draft.adsUrl
            ? "How this branch's ads share the customer display with the order."
            : "This branch has no ads link yet. Its company admin adds one under Branches; these choices apply once it is there."}
        </p>
        <RadioGroup
          aria-labelledby="ads-size-label"
          value={draft.adsSize ?? "full"}
          onValueChange={(value) => change({ adsSize: value as AdsSize })}
          className="grid gap-3 sm:grid-cols-2"
        >
          {ADS_SIZES.map((size) => (
            <label key={size.value} className={OPTION} htmlFor={`ads-size-${size.value}`}>
              <RadioGroupItem id={`ads-size-${size.value}`} value={size.value} className="mt-0.5 size-5" />
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">{size.label}</span>
                <span className="block text-sm text-muted-foreground">{size.hint}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
        <RadioGroup
          aria-label="When the ads run"
          value={draft.adsRun ?? "idle"}
          onValueChange={(value) => change({ adsRun: value as AdsRun })}
          className="mt-3 grid gap-3 sm:grid-cols-2"
        >
          {ADS_RUNS.map((run) => (
            <label key={run.value} className={OPTION} htmlFor={`ads-run-${run.value}`}>
              <RadioGroupItem id={`ads-run-${run.value}`} value={run.value} className="mt-0.5 size-5" />
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">{run.label}</span>
                <span className="block text-sm text-muted-foreground">{run.hint}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
        {/* The side matters only when the ads and the order share the display. */}
        {draft.adsSize === "half" || draft.adsRun === "always" ? (
        <>
        <RadioGroup
          aria-label="Side of the ads on a shared display"
          value={draft.adsSide ?? "left"}
          onValueChange={(value) => change({ adsSide: value as AdsSide })}
          className="mt-3 grid gap-3 sm:grid-cols-2"
        >
          {ADS_SIDES.map((side) => (
            <label key={side.value} className={OPTION} htmlFor={`ads-side-${side.value}`}>
              <RadioGroupItem id={`ads-side-${side.value}`} value={side.value} className="mt-0.5 size-5" />
              <span className="block font-semibold text-foreground">{side.label}</span>
            </label>
          ))}
        </RadioGroup>
        <p className="mt-2 text-sm text-muted-foreground">The side is used whenever the ads and the order share the display.</p>
        </>
        ) : null}
        <h3 id="ads-wait-label" className="mt-5 mb-2 font-semibold text-foreground">Wait before the ads come back</h3>
        <RadioGroup
          aria-labelledby="ads-wait-label"
          value={String(draft.adsWaitSeconds ?? 0)}
          onValueChange={(value) => change({ adsWaitSeconds: Number(value) })}
          className="grid grid-cols-3 gap-3 sm:grid-cols-6"
        >
          {ADS_WAITS.map((seconds) => (
            <label key={seconds} className={OPTION} htmlFor={`ads-wait-${seconds}`}>
              <RadioGroupItem id={`ads-wait-${seconds}`} value={String(seconds)} className="mt-0.5 size-5" />
              <span className="font-semibold text-foreground">{seconds === 0 ? "None" : `${seconds} s`}</span>
            </label>
          ))}
        </RadioGroup>
        <p className="mt-2 text-sm text-muted-foreground">After an order ends, the display waits this long before the ads return.</p>
        <label className={`${OPTION} mt-3`} htmlFor="ads-off">
          <Checkbox id="ads-off" className="mt-0.5 size-5" checked={draft.adsOff === true}
            onCheckedChange={(checked) => change({ adsOff: checked === true })} />
          <span><span className="block font-semibold">Turn ads off</span>
            <span className="block text-sm text-muted-foreground">The customer display shows no ads at this branch. Its ads link is kept.</span></span>
        </label>
        <label className={`${OPTION} mt-3`} htmlFor="thank-you">
          <Checkbox id="thank-you" className="mt-0.5 size-5" checked={draft.thankYou === true}
            onCheckedChange={(checked) => change({ thankYou: checked === true })} />
          <span><span className="block font-semibold">Thank-you message after a sale</span>
            <span className="block text-sm text-muted-foreground">The customer display shows “Thank you” with the total for a few seconds after each sale.</span></span>
        </label>
      </Section>

      <Section title="Appearance" labelId="appearance-label">
        <RadioGroup
          aria-labelledby="appearance-label"
          value={draft.appearance ?? "system"}
          onValueChange={(value) => change({ appearance: value as BranchAppearance })}
          className="grid gap-3 sm:grid-cols-3"
        >
          {APPEARANCES.map((mode) => (
            <label key={mode.value} className={OPTION} htmlFor={`appearance-${mode.value}`}>
              <RadioGroupItem id={`appearance-${mode.value}`} value={mode.value} className="mt-0.5 size-5" />
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">{mode.label}</span>
                <span className="block text-sm text-muted-foreground">{mode.hint}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </Section>

      <Section title="Typing" labelId="keyboard-label">
        <RadioGroup
          aria-labelledby="keyboard-label"
          value={draft.keyboard}
          onValueChange={(value) => change({ keyboard: value as KeyboardMode })}
          className="grid gap-3 sm:grid-cols-2"
        >
          {KEYBOARD_MODES.map((mode) => (
            <label key={mode.value} className={OPTION} htmlFor={`keyboard-${mode.value}`}>
              <RadioGroupItem id={`keyboard-${mode.value}`} value={mode.value} className="mt-0.5 size-5" />
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">{mode.label}</span>
                <span className="block text-sm text-muted-foreground">{mode.hint}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </Section>

      <Section title="Currency" labelId="currency-label">
        <RadioGroup
          aria-labelledby="currency-label"
          value={draft.currency}
          onValueChange={(value) => change({ currency: value as CurrencyCode })}
          className="grid gap-3 sm:grid-cols-3"
        >
          {CURRENCIES.map((currency) => (
            <label key={currency.code} className={OPTION} htmlFor={`currency-${currency.code}`}>
              <RadioGroupItem id={`currency-${currency.code}`} value={currency.code} className="mt-0.5 size-5" />
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">{currency.code}</span>
                <span className="block text-sm text-muted-foreground">{currency.label}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </Section>

      <Section title="Tax">
        <div className="max-w-sm">
          <label htmlFor="tax-percent" className="mb-1.5 block font-semibold text-foreground">
            Tax %
          </label>
          <Input
            id="tax-percent"
            inputMode="decimal"
            className="h-12 text-base"
            value={taxText}
            aria-invalid={taxInvalid}
            aria-describedby="tax-percent-hint"
            onChange={(event) => {
              setTaxText(event.target.value);
              const percent = parseTaxPercent(event.target.value);
              if (percent !== null) change({ taxPercent: percent });
              else {
                setJustSaved(false);
                save.reset();
              }
            }}
          />
          <p id="tax-percent-hint" className={`mt-1.5 text-sm ${taxInvalid ? "font-medium text-destructive" : "text-muted-foreground"}`}>
            {taxInvalid
              ? "Enter a number from 0 to 100."
              : `${draft.taxIncludedInPrices === false
                ? "For older items without their own choice, tax is added after all offers and discounts. Net Total = Total − Discount + Tax."
                : "For older items without their own choice, prices already contain the tax. Net Total = Total − Discount, and the Tax line shows the tax inside it."} Each item's Include VAT choice in Menu overrides this. Enter 0 for no tax.`}
          </p>
        </div>
        <RadioGroup
          aria-label="Tax in prices"
          value={draft.taxIncludedInPrices === false ? "on-top" : "included"}
          onValueChange={(value) => change({ taxIncludedInPrices: value === "included" })}
          className="mt-4 grid gap-3 sm:grid-cols-2"
        >
          <label className={OPTION} htmlFor="tax-included">
            <RadioGroupItem id="tax-included" value="included" className="mt-0.5" />
            <span><span className="block font-semibold">Prices include the tax</span>
              <span className="block text-sm text-muted-foreground">The prices you enter already contain the tax. Net Total = Total − Discount, and the Tax line shows the tax inside it.</span></span>
          </label>
          <label className={OPTION} htmlFor="tax-on-top">
            <RadioGroupItem id="tax-on-top" value="on-top" className="mt-0.5" />
            <span><span className="block font-semibold">Add the tax on top</span>
              <span className="block text-sm text-muted-foreground">The prices you enter are before tax. Net Total = Total − Discount + Tax.</span></span>
          </label>
        </RadioGroup>
      </Section>

      <Section title="Checkout printing">
        <RadioGroup aria-label="Checkout printing" value={draft.checkoutPrintMode ?? "slip"}
          onValueChange={(value) => change({ checkoutPrintMode: value === "direct" ? "direct" : "slip" })}
          className="grid gap-3 sm:grid-cols-2">
          <label className={OPTION} htmlFor="checkout-print-direct">
            <RadioGroupItem id="checkout-print-direct" value="direct" className="mt-0.5" />
            <span><span className="block font-semibold">Print direct — no popup</span>
              <span className="block text-sm text-muted-foreground">Send the saved receipt to the assigned POS printer. No slip or browser print window.</span></span>
          </label>
          <label className={OPTION} htmlFor="checkout-print-slip">
            <RadioGroupItem id="checkout-print-slip" value="slip" className="mt-0.5" />
            <span><span className="block font-semibold">Show print slip</span>
              <span className="block text-sm text-muted-foreground">Show Sale complete with the receipt and change, as now. The POS template’s Print preview option still applies.</span></span>
          </label>
        </RadioGroup>
      </Section>

      <Section title="Payment methods">
        <label className={`${OPTION} mb-3`} htmlFor="cash-note-buttons">
          <Checkbox id="cash-note-buttons" className="mt-0.5 size-5" checked={draft.cashNoteButtons === true}
            onCheckedChange={(checked) => change({ cashNoteButtons: checked === true })} />
          <span><span className="block font-semibold">Amount given — tap note values</span>
            <span className="block text-sm text-muted-foreground">Each tap adds a note’s value to Amount given. You can still type the amount, choose Exact and see change.</span></span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {BRANCH_PAYMENT_METHODS.map((method) => {
            const checked = draft.enabledPaymentMethods.includes(method.value);
            return (
              <label key={method.value} className={OPTION} htmlFor={`payment-method-${method.value}`}>
                <Checkbox
                  id={`payment-method-${method.value}`}
                  className="mt-0.5 size-5"
                  checked={checked}
                  onCheckedChange={(next) => {
                    const selected: ConfigurablePaymentMethod[] = next === true
                      ? [...draft.enabledPaymentMethods, method.value]
                      : draft.enabledPaymentMethods.filter((value) => value !== method.value);
                    change({
                      enabledPaymentMethods: BRANCH_PAYMENT_METHODS
                        .map((item) => item.value)
                        .filter((value) => selected.includes(value)),
                    });
                  }}
                />
                <span className="min-w-0">
                  <span className="block font-semibold text-foreground">{method.label}</span>
                  <span className="block text-sm text-muted-foreground">{checked ? "Enabled at Checkout" : "Disabled at Checkout"}</span>
                </span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          These choices are for this branch only. Delivery platforms are enabled separately in Menu → Platforms.
        </p>
      </Section>

      <PrinterSettings company={company} value={draft.printing ?? copyPrinting()} onChange={(printing) => change({ printing })} />

      {save.isError && !isApiError(save.error, "session_expired") ? (
        <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>The settings weren't saved. {errorMessage(save.error)}</span>
        </div>
      ) : null}
      {justSaved && !dirty ? (
        <div role="status" className="flex gap-2.5 rounded-lg bg-accent px-3.5 py-3 text-sm font-medium text-accent-foreground">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>Settings saved.</span>
        </div>
      ) : null}

      <div className="flex justify-end border-t border-border pt-4">
        <Button type="submit" className="h-12 px-6" disabled={!dirty || taxInvalid || save.isPending}>
          {save.isPending ? <Spinner /> : <Save />} Save Settings
        </Button>
      </div>
    </form>
  );
}

const OPTION =
  "flex cursor-pointer gap-3 rounded-xl border border-border bg-background p-4 transition-colors hover:bg-accent/60 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent";

function Section({
  title,
  labelId,
  children,
}: {
  title: string;
  labelId?: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 id={labelId} className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}
