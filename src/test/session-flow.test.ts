import { describe, expect, it } from "vitest";

import { describeIntegration, resolveDemoReason } from "@/integrations/beanz/config";
import { demoApi } from "@/integrations/beanz/demo";
import { ApiError, type Branch, type Company, type Session } from "@/integrations/beanz/types";
import { autoSelection, emptySessionState, resolveStage, sessionReducer } from "@/session/flow";

const session: Session = { user: { id: "u", username: "u", displayName: "U" }, credential: null };
const companyA: Company = { id: "a", name: "A" };
const companyB: Company = { id: "b", name: "B" };
const branchA: Branch = { id: "a1", companyId: "a", name: "A1" };

describe("flow: Login -> Company -> Branch -> POS", () => {
  it("resumes at the first missing step", () => {
    expect(resolveStage({ session: null, company: companyA, branch: branchA })).toBe("/login");
    expect(resolveStage({ session, company: null, branch: null })).toBe("/select-company");
    expect(resolveStage({ session, company: companyA, branch: null })).toBe("/select-branch");
    expect(resolveStage({ session, company: companyA, branch: branchA })).toBe("/pos");
  });

  it("selects automatically only when exactly one option exists", () => {
    expect(autoSelection([companyA])).toBe(companyA);
    expect(autoSelection([companyA, companyB])).toBeNull();
    expect(autoSelection([])).toBeNull();
  });

  it("clears the previous branch when the company changes", () => {
    let state = sessionReducer(emptySessionState, { type: "signIn", session });
    state = sessionReducer(state, { type: "selectCompany", company: companyA, count: 2 });
    state = sessionReducer(state, { type: "selectBranch", branch: branchA, count: 2 });
    expect(state.branch).toBe(branchA);

    state = sessionReducer(state, { type: "selectCompany", company: companyB, count: 2 });
    expect(state.company).toBe(companyB);
    expect(state.branch).toBeNull();

    // A branch from another company is never applied.
    state = sessionReducer(state, { type: "selectBranch", branch: branchA, count: 2 });
    expect(state.branch).toBeNull();
  });

  it("clears company and branch when the session expires", () => {
    let state = sessionReducer(emptySessionState, { type: "signIn", session });
    state = sessionReducer(state, { type: "selectCompany", company: companyA, count: 1 });
    state = sessionReducer(state, { type: "selectBranch", branch: branchA, count: 1 });
    state = sessionReducer(state, { type: "reset", notice: "expired" });
    expect(state).toEqual({ ...emptySessionState, notice: "expired" });
  });
});

describe("integration status", () => {
  it("reports an incomplete integration when preview mode is off", () => {
    const status = describeIntegration({ demoMode: false, apiBaseUrl: "", contractReady: false });
    expect(status.ready).toBe(false);
    expect(status.issues).toHaveLength(2);
  });

  it("is ready in preview mode", () => {
    expect(describeIntegration({ demoMode: true, apiBaseUrl: "", contractReady: false }).ready).toBe(true);
  });
});

describe("preview accounts", () => {
  it("rejects a wrong password", async () => {
    await expect(demoApi.login("manager", "nope")).rejects.toMatchObject({
      kind: "invalid_credentials",
    } satisfies Partial<ApiError>);
  });

  it("gives the manager several companies and only that company's branches", async () => {
    const s = await demoApi.login("manager", "demo1234");
    const companies = await demoApi.listCompanies(s);
    expect(companies.length).toBeGreaterThan(1);
    const first = companies[0];
    if (!first) throw new Error("missing company");
    const branches = await demoApi.listBranches(s, first.id);
    expect(branches.length).toBeGreaterThan(1);
    expect(branches.every((b) => b.companyId === first.id)).toBe(true);
  });

  it("gives the cashier exactly one company and one branch", async () => {
    const s = await demoApi.login("cashier", "demo1234");
    const companies = await demoApi.listCompanies(s);
    expect(companies).toHaveLength(1);
    const only = companies[0];
    if (!only) throw new Error("missing company");
    expect(await demoApi.listBranches(s, only.id)).toHaveLength(1);
  });
});

describe("demo fallback", () => {
  it("goes to Demo when the API connection is not configured", () => {
    expect(resolveDemoReason({ demoRequested: false, apiBaseUrl: "", contractReady: false })).toBe("not_configured");
    expect(resolveDemoReason({ demoRequested: false, apiBaseUrl: "https://api.example.com", contractReady: false })).toBe("not_configured");
  });

  it("uses the real connection once it is configured, and preview mode when asked", () => {
    expect(resolveDemoReason({ demoRequested: false, apiBaseUrl: "https://api.example.com", contractReady: true })).toBeNull();
    expect(resolveDemoReason({ demoRequested: true, apiBaseUrl: "https://api.example.com", contractReady: true })).toBe("preview");
  });
});

describe("staff card sign-in", () => {
  it("signs in the user the card belongs to", async () => {
    const session = await demoApi.loginWithCard("04:c1:d2:e3:f4:02");
    expect(session.user.username).toBe("cashier");
  });

  it("refuses a card that belongs to no user, a customer card included", async () => {
    await expect(demoApi.loginWithCard("FFFF0000")).rejects.toMatchObject({ kind: "unknown_staff_card" });
    await expect(demoApi.loginWithCard("04A23B1C5D80")).rejects.toMatchObject({ kind: "unknown_staff_card" });
  });
});
