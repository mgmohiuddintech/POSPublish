import { describe, expect, it } from "vitest";

import { DEMO_LICENSE_KEY, demoApi } from "@/integrations/beanz/demo";
import type { RegistrationInput } from "@/integrations/beanz/types";
import { emptySignupForm, validateSignupStep } from "@/signup/validation";

function registration(username: string, licenseKey = DEMO_LICENSE_KEY): RegistrationInput {
  return {
    owner: { fullName: "Ayesha Khan", email: "ayesha@example.com", phone: "" },
    company: {
      name: "Khan Coffee House",
      businessType: "Coffee shop / Café",
      phone: "",
      address: "",
      city: "",
      country: "",
      branchName: "Main Branch",
    },
    licenseKey,
    admin: { username, password: "secret-pass" },
  };
}

describe("signup", () => {
  it("requires each step's fields before continuing", () => {
    expect(Object.keys(validateSignupStep(0, emptySignupForm))).toEqual(["fullName", "email"]);
    expect(Object.keys(validateSignupStep(1, emptySignupForm))).toEqual(["companyName", "businessType"]);
    expect(Object.keys(validateSignupStep(2, emptySignupForm))).toEqual(["licenseKey"]);
    expect(
      validateSignupStep(3, { ...emptySignupForm, username: "owner", password: "longenough", confirmPassword: "different" }),
    ).toEqual({ confirmPassword: "The passwords don't match." });
    expect(validateSignupStep(3, { ...emptySignupForm, username: "owner", password: "short", confirmPassword: "short" }))
      .toHaveProperty("password");
  });

  it("rejects an unknown license key", async () => {
    await expect(demoApi.verifyLicense("WRONG-KEY")).rejects.toMatchObject({ kind: "invalid_license" });
    await expect(demoApi.register(registration("nolicense", "WRONG-KEY"))).rejects.toMatchObject({
      kind: "invalid_license",
    });
  });

  it("creates the company with one branch and makes the new user its admin", async () => {
    const session = await demoApi.register(registration("ayesha"));
    const companies = await demoApi.listCompanies(session);
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ name: "Khan Coffee House", role: "admin" });
    const company = companies[0];
    if (!company) throw new Error("missing company");
    expect(await demoApi.listBranches(session, company.id)).toHaveLength(1);
    await expect(demoApi.register(registration("ayesha"))).rejects.toMatchObject({ kind: "username_taken" });
  });
});

describe("users", () => {
  it("lets an admin add a cashier who can sign in but cannot manage users", async () => {
    const admin = await demoApi.register(registration("owner2"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");

    const created = await demoApi.createUser(admin, company, {
      displayName: "Bilal Ahmed",
      username: "bilal",
      password: "cashier-pass",
      role: "cashier",
    });
    expect(created).toMatchObject({ username: "bilal", role: "cashier", active: true });
    expect(await demoApi.listUsers(admin, company)).toHaveLength(2);

    const cashier = await demoApi.login("bilal", "cashier-pass");
    const [cashierCompany] = await demoApi.listCompanies(cashier);
    expect(cashierCompany).toMatchObject({ id: company.id, role: "cashier" });
    await expect(demoApi.listUsers(cashier, company)).rejects.toMatchObject({ kind: "forbidden" });
    await expect(
      demoApi.createUser(cashier, company, { displayName: "X", username: "xuser", password: "password1", role: "admin" }),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("never lists the system admin with a company's users, or lets a company admin change it", async () => {
    const systemAdmin = await demoApi.login("manager", "demo1234");
    expect(systemAdmin.user.systemAdmin).toBe(true);
    const company = (await demoApi.listCompanies(systemAdmin)).find((c) => c.id === "c-lasani");
    if (!company) throw new Error("missing company");

    const own = await demoApi.listUsers(systemAdmin, company);
    expect(own.some((user) => user.id === systemAdmin.user.id)).toBe(false);

    await demoApi.createUser(systemAdmin, company, {
      displayName: "Company Admin",
      username: "hidden.check.admin",
      password: "admin-pass-1",
      role: "admin",
    });
    const companyAdmin = await demoApi.login("hidden.check.admin", "admin-pass-1");
    const listed = await demoApi.listUsers(companyAdmin, company);
    expect(listed.some((user) => user.username === "hidden.check.admin")).toBe(true);
    expect(listed.some((user) => user.id === systemAdmin.user.id)).toBe(false);

    await expect(
      demoApi.setUserPassword(companyAdmin, company, systemAdmin.user.id, "taken-over-1"),
    ).rejects.toMatchObject({ kind: "forbidden" });
    await expect(
      demoApi.setUserActive(companyAdmin, company, systemAdmin.user.id, false),
    ).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.login("manager", "demo1234")).resolves.toMatchObject({
      user: { id: systemAdmin.user.id },
    });
  });

  it("lets an admin reset a staff password and rejects the old password", async () => {
    const admin = await demoApi.register(registration("password.admin"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");
    const user = await demoApi.createUser(admin, company, {
      displayName: "Password Cashier",
      username: "password.cashier",
      password: "old-cashier-pass",
      role: "cashier",
    });

    await demoApi.setUserPassword(admin, company, user.id, "new-cashier-pass");

    await expect(demoApi.login("password.cashier", "old-cashier-pass")).rejects.toMatchObject({
      kind: "invalid_credentials",
    });
    await expect(demoApi.login("password.cashier", "new-cashier-pass")).resolves.toMatchObject({
      user: { username: "password.cashier" },
    });
  });

  it("lets an admin change their own password", async () => {
    const admin = await demoApi.register(registration("self.password"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");

    await demoApi.setUserPassword(admin, company, admin.user.id, "new-admin-pass");

    await expect(demoApi.login("self.password", "secret-pass")).rejects.toMatchObject({
      kind: "invalid_credentials",
    });
    await expect(demoApi.login("self.password", "new-admin-pass")).resolves.toMatchObject({
      user: { id: admin.user.id },
    });
  });

  it("does not let a cashier reset passwords or an admin reset a user outside their company", async () => {
    const admin = await demoApi.register(registration("scope.admin"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");
    const user = await demoApi.createUser(admin, company, {
      displayName: "Scope Cashier",
      username: "scope.cashier",
      password: "cashier-pass",
      role: "cashier",
    });
    const cashier = await demoApi.login("scope.cashier", "cashier-pass");
    await expect(demoApi.setUserPassword(cashier, company, admin.user.id, "not-allowed-pass")).rejects.toMatchObject({
      kind: "forbidden",
    });

    const otherAdmin = await demoApi.register(registration("other.admin"));
    const [otherCompany] = await demoApi.listCompanies(otherAdmin);
    if (!otherCompany) throw new Error("missing other company");
    await expect(demoApi.setUserPassword(otherAdmin, otherCompany, user.id, "not-allowed-pass")).rejects.toMatchObject({
      kind: "forbidden",
    });
  });

  it("stops a disabled user from signing in, and an admin from disabling themselves", async () => {
    const admin = await demoApi.register(registration("owner3"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");
    const user = await demoApi.createUser(admin, company, {
      displayName: "Sara",
      username: "sara",
      password: "cashier-pass",
      role: "cashier",
    });
    await demoApi.setUserActive(admin, company, user.id, false);
    await expect(demoApi.login("sara", "cashier-pass")).rejects.toMatchObject({ kind: "invalid_credentials" });
    await expect(demoApi.setUserActive(admin, company, admin.user.id, false)).rejects.toMatchObject({
      kind: "forbidden",
    });
  });
});
