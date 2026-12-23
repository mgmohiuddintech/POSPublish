import type { Branch, Company, Session } from "@/integrations/beanz";

export interface SessionState {
  session: Session | null;
  company: Company | null;
  branch: Branch | null;
  /** How many companies / branches the user could choose from, once known. */
  companyCount: number | null;
  branchCount: number | null;
  notice: "expired" | null;
}

export const emptySessionState: SessionState = {
  session: null,
  company: null,
  branch: null,
  companyCount: null,
  branchCount: null,
  notice: null,
};

export type FlowPath = "/login" | "/select-company" | "/select-branch" | "/pos";

/** The screen a user belongs on: Login -> Company -> Branch -> POS. */
export function resolveStage(
  state: Pick<SessionState, "session" | "company" | "branch">,
): FlowPath {
  if (!state.session) return "/login";
  if (!state.company) return "/select-company";
  if (!state.branch) return "/select-branch";
  return "/pos";
}

/** Exactly one option is chosen automatically; none or several are left to the user. */
export function autoSelection<T>(items: readonly T[]): T | null {
  const [only] = items;
  return items.length === 1 && only !== undefined ? only : null;
}

export type SessionAction =
  | { type: "signIn"; session: Session }
  | { type: "selectCompany"; company: Company; count: number }
  | { type: "updateCompany"; company: Company }
  | { type: "selectBranch"; branch: Branch; count: number }
  | { type: "changeCompany" }
  | { type: "changeBranch" }
  | { type: "reset"; notice: "expired" | null };

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case "signIn":
      return { ...emptySessionState, session: action.session };
    case "selectCompany":
      if (!state.session) return state;
      // A new company always clears the previous branch.
      return {
        ...state,
        company: action.company,
        companyCount: action.count,
        branch: null,
        branchCount: null,
      };
    case "updateCompany":
      if (!state.session || state.company?.id !== action.company.id) return state;
      // Editing company details never clears the branch or the current order.
      return { ...state, company: action.company };
    case "selectBranch":
      if (!state.session || state.company?.id !== action.branch.companyId) return state;
      return { ...state, branch: action.branch, branchCount: action.count };
    case "changeCompany":
      return { ...state, company: null, branch: null, branchCount: null };
    case "changeBranch":
      return { ...state, branch: null };
    case "reset":
      return { ...emptySessionState, notice: action.notice };
  }
}
