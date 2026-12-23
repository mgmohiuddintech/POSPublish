import type { BranchInput, UserRole } from "@/integrations/beanz/types";
import { adsLink } from "@/pos/settings";

export const BRANCH_NAME_MAX = 120;

/** Admins open every branch of their company; everyone else only the branches assigned to them. */
export function canOpenBranch(
  role: UserRole | null | undefined,
  assignedBranchIds: readonly string[],
  branchId: string,
): boolean {
  if (!role) return false;
  return role === "admin" || assignedBranchIds.includes(branchId);
}

export function trimmedBranchInput(input: BranchInput): BranchInput {
  return { name: input.name.trim(), code: input.code.trim(), address: input.address.trim() };
}

export type BranchProblems = Partial<Record<"name" | "licenseKey" | "adsUrl", string>>;

/** What stops a branch from being saved. A new branch also needs its own licence key. */
export function branchProblems(input: BranchInput, licenseKey?: string): BranchProblems {
  const problems: BranchProblems = {};
  const name = input.name.trim();
  if (!name) problems.name = "Enter the branch name.";
  else if (name.length > BRANCH_NAME_MAX) problems.name = "Use a shorter branch name.";
  if (licenseKey !== undefined && !licenseKey.trim()) {
    problems.licenseKey = "Enter the licence key for this branch.";
  }
  // An empty box means no ads; anything typed must be a full secure address.
  if (input.adsUrl?.trim() && !adsLink(input.adsUrl)) {
    problems.adsUrl = "Enter a full web address that starts with https://";
  }
  return problems;
}
