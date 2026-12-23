import { useMutation } from "@tanstack/react-query";
import { AlertCircle, CircleCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { TextField } from "@/components/beanz/field";
import { Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, isApiError, posApi, type Company, type Session } from "@/integrations/beanz";
import { codeProblem } from "@/pos/shifts";
import { useExpireOnSessionError } from "@/session/session-provider";

/** The QR code Google Authenticator scans; drawn in the browser, so the key is never sent anywhere else. */
function SetupQr({ link }: { link: string }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void import("qrcode")
      .then(({ toDataURL }) => toDataURL(link, { errorCorrectionLevel: "M", margin: 4, width: 240 }))
      .then((url) => {
        if (current) setImage(url);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [link]);
  return (
    <div className="mx-auto flex size-60 items-center justify-center rounded-lg bg-white">
      {image ? (
        <img src={image} alt="QR code for Google Authenticator" width={240} height={240} className="size-60 rounded-lg" />
      ) : (
        <Spinner />
      )}
    </div>
  );
}

/**
 * Sets up the Google Authenticator code an admin or manager types when they collect a shift's cash. An admin or
 * manager sets up their own; the company's admin sets up anyone's from Users.
 */
export function CollectionCodeDialog({
  session,
  company,
  person,
  onClose,
  onReady,
}: {
  session: Session;
  company: Company;
  /** Whose code this is, and whether one is already set up. */
  person: { id: string; name: string; ready: boolean };
  onClose: () => void;
  onReady: () => void;
}) {
  const self = person.id === session.user.id;
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const start = useMutation({
    mutationFn: () => posApi.startCollectionCode(session, company, person.id),
  });
  const confirm = useMutation({
    mutationFn: (typed: string) => posApi.confirmCollectionCode(session, company, person.id, typed),
    onSuccess: () => {
      toast.success(self ? "Your collection code is set up." : `${person.name}'s collection code is set up.`);
      onReady();
      onClose();
    },
  });
  useExpireOnSessionError(start.error);
  useExpireOnSessionError(confirm.error);
  const setup = start.data;
  const busy = start.isPending || confirm.isPending;
  const failed = [confirm.error, start.error].find((error) => error && !isApiError(error, "session_expired"));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const bad = codeProblem(code);
    if (bad) return setProblem(bad);
    setProblem(null);
    confirm.mutate(code.trim());
  }

  const whose = self ? "your" : `${person.name}'s`;

  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Cash collection code</DialogTitle>
          <DialogDescription>
            {self
              ? "You type this code on the till when a cashier closes a shift and hands you the cash."
              : `${person.name} types this code on the till when a cashier closes a shift and hands them the cash.`}
          </DialogDescription>
        </DialogHeader>

        {setup ? (
          <form onSubmit={submit} noValidate className="space-y-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Open Google Authenticator on {self ? "your" : `${person.name}'s`} own phone.</li>
              <li>Choose Add a code, then Scan a QR code, and scan this.</li>
              <li>Type the 6-digit code it shows.</li>
            </ol>
            <SetupQr link={setup.link} />
            <p className="text-center text-sm text-muted-foreground">
              Can't scan? Type this setup key instead:
              <span data-testid="setup-key" className="mt-1 block font-mono text-base font-semibold tracking-wider text-foreground">
                {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
              </span>
            </p>
            <TextField
              id="collection-code"
              label="Code from the app"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              error={problem ?? undefined}
              disabled={busy}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, ""));
                setProblem(null);
              }}
            />
            {failed ? (
              <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
                <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>{errorMessage(failed)}</span>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={busy} aria-busy={busy} className="h-12 w-full px-6 sm:w-auto">
                {confirm.isPending ? <><Spinner /> Checking…</> : "Confirm code"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-4">
            {person.ready ? (
              <p className="flex gap-2.5 rounded-lg bg-accent px-3.5 py-3 text-sm font-medium text-accent-foreground">
                <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>
                  {self ? "Your" : `${person.name}'s`} code is set up. Setting it up again stops the old code from
                  working.
                </span>
              </p>
            ) : (
              <p className="rounded-lg bg-muted px-3.5 py-3 text-sm text-muted-foreground">
                Have {self ? "your" : `${person.name}'s`} phone ready with Google Authenticator installed. The QR code
                is shown once, so keep it private.
              </p>
            )}
            {failed ? (
              <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive">
                <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>{errorMessage(failed)}</span>
              </div>
            ) : null}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="h-12 px-6" disabled={busy} onClick={onClose}>
                Close
              </Button>
              <Button
                type="button"
                className="h-12 px-6"
                disabled={busy}
                aria-busy={busy}
                aria-label={`${person.ready ? "Set up again" : "Set up"} ${whose} collection code`}
                onClick={() => start.mutate()}
              >
                {start.isPending ? <><Spinner /> Preparing…</> : person.ready ? "Set up again" : "Set up"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
