/**
 * Admins of several companies. The system admin chooses the companies an admin handles; that admin
 * then manages the users of each one and may move a manager or cashier from one of their companies
 * to another. These rules are shared by the screens, the sample data and the server.
 */
export const mayBeMoved = (role: string | null | undefined): boolean => role === "manager" || role === "cashier";

/** The other companies this admin handles: the only places a user can be moved to. */
export function moveTargets<T extends { id: string; role?: string | undefined }>(companies: readonly T[], currentId: string): T[] {
  return companies.filter((company) => company.role === "admin" && company.id !== currentId);
}

export type MoveProblems = Partial<Record<"company" | "branches", string>>;

/** A moved user leaves the old company's branches, so the new company's branches are chosen with the move. */
export function moveProblems(move: { currentId: string; targetId: string; branchIds: readonly string[] }): MoveProblems {
  const found: MoveProblems = {};
  if (!move.targetId || move.targetId === move.currentId) found.company = "Choose the company to move this user to.";
  else if (move.branchIds.length === 0) found.branches = "Choose at least one branch.";
  return found;
}

/** An admin always keeps at least one company; otherwise nobody could sign them in or find them again. */
export function adminCompaniesProblem(companyIds: readonly string[]): string | null {
  return companyIds.length === 0 ? "An admin needs at least one company." : null;
}
