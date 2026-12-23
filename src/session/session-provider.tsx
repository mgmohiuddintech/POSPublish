import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";

import { brandingQueryKey } from "@/branding/branding-provider";
import { isApiError, posApi, type Branch, type Company, type Session } from "@/integrations/beanz";

import {
  emptySessionState,
  resolveStage,
  sessionReducer,
  type FlowPath,
  type SessionState,
} from "./flow";

interface SessionContextValue extends SessionState {
  signIn: (session: Session) => void;
  selectCompany: (company: Company, count: number) => void;
  updateCompany: (company: Company) => void;
  selectBranch: (branch: Branch, count: number) => void;
  changeCompany: () => void;
  changeBranch: () => void;
  signOut: () => void;
  expireSession: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Drops everything loaded for the user who is leaving. The system's own name, look and Web Sale switch stay. */
function forgetUserData(queryClient: QueryClient) {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== brandingQueryKey[0] });
  queryClient.getMutationCache().clear();
}

/** Session and active company/branch, kept in memory only (nothing is written to storage). */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(sessionReducer, emptySessionState);
  const queryClient = useQueryClient();
  const current = state.session;

  const signIn = useCallback(
    (session: Session) => {
      // Web Sale may have been switched since this page was opened; ask again at every sign-in.
      void queryClient.invalidateQueries({ queryKey: brandingQueryKey });
      dispatch({ type: "signIn", session });
    },
    [queryClient],
  );
  const selectCompany = useCallback(
    (company: Company, count: number) => dispatch({ type: "selectCompany", company, count }),
    [],
  );
  const updateCompany = useCallback(
    (company: Company) => dispatch({ type: "updateCompany", company }),
    [],
  );
  const selectBranch = useCallback(
    (branch: Branch, count: number) => dispatch({ type: "selectBranch", branch, count }),
    [],
  );
  const changeCompany = useCallback(() => dispatch({ type: "changeCompany" }), []);
  const changeBranch = useCallback(() => dispatch({ type: "changeBranch" }), []);

  const signOut = useCallback(() => {
    void (async () => {
      await queryClient.cancelQueries();
      forgetUserData(queryClient);
      if (current) await posApi.logout(current).catch(() => undefined);
      dispatch({ type: "reset", notice: null });
    })();
  }, [current, queryClient]);

  const expireSession = useCallback(() => {
    if (current) void posApi.logout(current).catch(() => undefined);
    forgetUserData(queryClient);
    dispatch({ type: "reset", notice: "expired" });
  }, [current, queryClient]);

  const value = useMemo<SessionContextValue>(
    () => ({
      ...state,
      signIn,
      selectCompany,
      updateCompany,
      selectBranch,
      changeCompany,
      changeBranch,
      signOut,
      expireSession,
    }),
    [
      state,
      signIn,
      selectCompany,
      updateCompany,
      selectBranch,
      changeCompany,
      changeBranch,
      signOut,
      expireSession,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}

/**
 * Keeps a screen in step with the flow: when the user belongs on another screen
 * (signed out, or company/branch missing) it sends them there. Returns true when
 * this screen may render.
 */
export function useFlowGuard(path: FlowPath): boolean {
  const { session, company, branch } = useSession();
  const navigate = useNavigate();
  const stage = resolveStage({ session, company, branch });

  useEffect(() => {
    if (stage !== path) void navigate({ to: stage, replace: true });
  }, [stage, path, navigate]);

  return stage === path;
}

/** Ends the session when a request reports that it is no longer valid. */
export function useExpireOnSessionError(error: unknown) {
  const { expireSession } = useSession();
  useEffect(() => {
    if (isApiError(error, "session_expired")) expireSession();
  }, [error, expireSession]);
}
