import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { SelectField, TextField } from "@/components/beanz/field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, posApi, type Company, type NewCompanyInput, type Session } from "@/integrations/beanz";
import { useExpireOnSessionError } from "@/session/session-provider";
import {
  BUSINESS_TYPES,
  emptyNewCompany,
  newCompanyProblems,
  type NewCompanyProblems,
} from "@/signup/validation";

/** System admin only: a new company with its first branch. More branches are added on Branches. */
export function AddCompanyDialog({
  session,
  onClose,
  onAdded,
}: {
  session: Session;
  onClose: () => void;
  onAdded: (company: Company) => void;
}) {
  const [input, setInput] = useState<NewCompanyInput>(emptyNewCompany);
  const [errors, setErrors] = useState<NewCompanyProblems>({});

  const add = useMutation({
    mutationFn: () => posApi.addCompany(session, input),
    // The form is closed only once the company is really saved.
    onSuccess: onAdded,
  });
  useExpireOnSessionError(add.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (add.isPending) return;
    const found = newCompanyProblems(input);
    setErrors(found);
    if (Object.keys(found).length === 0) add.mutate();
  }

  const disabled = add.isPending;
  const field = (key: keyof NewCompanyInput) => ({
    value: input[key],
    error: errors[key],
    disabled,
    onChange: (event: { target: { value: string } }) => setInput({ ...input, [key]: event.target.value }),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !disabled) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add company</DialogTitle>
          <DialogDescription>
            A new company needs its own unused licence key. Its first branch is created with it, and you
            become its admin.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="new-company-name" label="Company name" autoComplete="off" {...field("name")} />
            <SelectField id="new-company-type" label="Type of business" {...field("businessType")}>
              <option value="">Choose…</option>
              {BUSINESS_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </SelectField>
            <TextField
              id="new-company-branch"
              label="First branch name"
              autoComplete="off"
              hint="Add more branches later under Branches."
              {...field("branchName")}
            />
            <TextField id="new-company-phone" label="Company phone" type="tel" optional autoComplete="off" {...field("phone")} />
            <div className="sm:col-span-2">
              <TextField id="new-company-address" label="Address" optional autoComplete="off" {...field("address")} />
            </div>
            <TextField id="new-company-city" label="City" optional autoComplete="off" {...field("city")} />
            <TextField id="new-company-country" label="Country" optional autoComplete="off" {...field("country")} />
            <div className="sm:col-span-2">
              <TextField
                id="new-company-key"
                label="Licence key"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                placeholder="XXXXX-XXXX-XXXX-XXXX"
                className="font-mono tracking-wider uppercase"
                {...field("licenseKey")}
              />
            </div>
          </div>
          {add.isError ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errorMessage(add.error)}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-12 px-5" onClick={onClose} disabled={disabled}>
              Cancel
            </Button>
            <Button type="submit" className="h-12 px-5" disabled={disabled}>
              {disabled ? "Adding…" : "Add company"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
