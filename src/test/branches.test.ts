import { describe, expect, it } from "vitest";

import { DEMO_BRANCH_LICENSE_KEYS, DEMO_LICENSE_KEY, demoApi } from "@/integrations/beanz/demo";
import type { RegistrationInput } from "@/integrations/beanz/types";
import { branchProblems, canOpenBranch } from "@/pos/branches";

function registration(username: string): RegistrationInput {
  return {
    owner: { fullName: "Branch Admin", email: "", phone: "" },
    company: {
      name: `Branch Test ${username}`,
      businessType: "Coffee shop / Café",
      phone: "",
      address: "",
      city: "",
      country: "",
      branchName: "Main Branch",
    },
    licenseKey: DEMO_LICENSE_KEY,
    admin: { username, password: "secret-pass" },
  };
}

async function setup(username: string) {
  const admin = await demoApi.register(registration(username));
  const [company] = await demoApi.listCompanies(admin);
  if (!company) throw new Error("missing company");
  const [main] = await demoApi.listManagedBranches(admin, company);
  if (!main) throw new Error("missing branch");
  return { admin, company, main };
}

const branchInput = (name: string) => ({ name, code: "", address: "" });

describe("branch rules", () => {
  it("lets admins open every branch and other users only assigned ones", () => {
    expect(canOpenBranch("admin", [], "b1")).toBe(true);
    expect(canOpenBranch("cashier", ["b1"], "b1")).toBe(true);
    expect(canOpenBranch("cashier", ["b1"], "b2")).toBe(false);
    expect(canOpenBranch("manager", [], "b1")).toBe(false);
    expect(canOpenBranch(null, ["b1"], "b1")).toBe(false);
  });

  it("requires a branch name, and a licence key for a new branch", () => {
    expect(branchProblems(branchInput("  "), "KEY")).toHaveProperty("name");
    expect(branchProblems(branchInput("North"), " ")).toHaveProperty("licenseKey");
    expect(branchProblems(branchInput("North"), "KEY")).toEqual({});
    expect(branchProblems(branchInput("North"))).toEqual({});
  });
});

describe("branches and branch access", () => {
  it("needs one unused licence key for each new branch", async () => {
    const { admin, company } = await setup("branch.keys.admin");
    const key = DEMO_BRANCH_LICENSE_KEYS[0];

    await expect(
      demoApi.createBranch(admin, company, branchInput("No Key"), "BEANZ-NOT-ISSUED"),
    ).rejects.toMatchObject({ kind: "invalid_license" });
    // The signup key belongs to the first branch and can't add another.
    await expect(
      demoApi.createBranch(admin, company, branchInput("Signup Key"), DEMO_LICENSE_KEY),
    ).rejects.toMatchObject({ kind: "invalid_license" });

    const north = await demoApi.createBranch(admin, company, branchInput("North Branch"), key);
    expect(north).toMatchObject({ name: "North Branch", active: true, userIds: [] });
    await expect(
      demoApi.createBranch(admin, company, branchInput("Second Use"), key),
    ).rejects.toMatchObject({ kind: "invalid_license" });

    const names = (await demoApi.listManagedBranches(admin, company)).map((b) => b.name);
    expect(names).toEqual(["Main Branch", "North Branch"]);
  });

  it("shows a user only the branches the admin assigned", async () => {
    const { admin, company, main } = await setup("branch.access.admin");
    const south = await demoApi.createBranch(
      admin,
      company,
      branchInput("South Branch"),
      DEMO_BRANCH_LICENSE_KEYS[1],
    );
    const cashier = await demoApi.createUser(admin, company, {
      displayName: "Branch Cashier",
      username: "branch.access.cashier",
      password: "cashier-pass",
      role: "cashier",
      branchIds: [south.id],
    });
    expect(cashier.branchIds).toEqual([south.id]);
    const cashierSession = await demoApi.login("branch.access.cashier", "cashier-pass");

    expect((await demoApi.listBranches(cashierSession, company.id)).map((b) => b.id)).toEqual([
      south.id,
    ]);
    await expect(demoApi.applyContext(cashierSession, company, main)).rejects.toMatchObject({
      kind: "forbidden",
    });
    expect(await demoApi.listProducts(cashierSession, company, main)).toEqual([]);
    // The admin still opens both.
    expect(await demoApi.listBranches(admin, company.id)).toHaveLength(2);

    await demoApi.setBranchUsers(admin, company, main.id, [cashier.id]);
    expect(await demoApi.listBranches(cashierSession, company.id)).toHaveLength(2);

    await demoApi.setBranchUsers(admin, company, south.id, []);
    expect((await demoApi.listBranches(cashierSession, company.id)).map((b) => b.id)).toEqual([
      main.id,
    ]);
    const [, listed] = await demoApi.listUsers(admin, company);
    expect(listed?.branchIds).toEqual([main.id]);
  });

  it("gives a new user no branch until one is assigned", async () => {
    const { admin, company } = await setup("branch.none.admin");
    await demoApi.createUser(admin, company, {
      displayName: "Unassigned",
      username: "branch.none.cashier",
      password: "cashier-pass",
      role: "cashier",
    });
    const session = await demoApi.login("branch.none.cashier", "cashier-pass");
    expect(await demoApi.listBranches(session, company.id)).toEqual([]);
  });

  it("allows only the company's admin to manage branches and assignments", async () => {
    const { admin, company, main } = await setup("branch.guard.admin");
    const other = await setup("branch.guard.other");
    const cashier = await demoApi.createUser(admin, company, {
      displayName: "Guard Cashier",
      username: "branch.guard.cashier",
      password: "cashier-pass",
      role: "cashier",
      branchIds: [main.id],
    });
    const cashierSession = await demoApi.login("branch.guard.cashier", "cashier-pass");

    for (const session of [cashierSession, other.admin]) {
      await expect(demoApi.listManagedBranches(session, company)).rejects.toMatchObject({
        kind: "forbidden",
      });
      await expect(
        demoApi.createBranch(session, company, branchInput("Sneaky"), DEMO_BRANCH_LICENSE_KEYS[2]),
      ).rejects.toMatchObject({ kind: "forbidden" });
      await expect(
        demoApi.setBranchUsers(session, company, main.id, []),
      ).rejects.toMatchObject({ kind: "forbidden" });
    }
    // A refused attempt doesn't use up the key, and another company's branch or user is refused.
    await expect(
      demoApi.setBranchUsers(admin, company, other.main.id, [cashier.id]),
    ).rejects.toMatchObject({ kind: "forbidden" });
    await expect(
      demoApi.createUser(admin, company, {
        displayName: "Wrong Branch",
        username: "branch.guard.wrong",
        password: "cashier-pass",
        role: "cashier",
        branchIds: [other.main.id],
      }),
    ).rejects.toMatchObject({ kind: "forbidden" });
    await demoApi.createBranch(admin, company, branchInput("Third"), DEMO_BRANCH_LICENSE_KEYS[2]);
  });

  it("hides a disabled branch from everyone until it is enabled again", async () => {
    const { admin, company, main } = await setup("branch.disable.admin");
    await demoApi.updateBranch(admin, company, main.id, {
      name: "Main Renamed",
      code: "M1",
      address: "",
      active: false,
    });
    expect(await demoApi.listBranches(admin, company.id)).toEqual([]);
    const [managed] = await demoApi.listManagedBranches(admin, company);
    expect(managed).toMatchObject({ name: "Main Renamed", code: "M1", active: false });
    await demoApi.updateBranch(admin, company, main.id, { name: "Main Renamed", code: "M1", address: "", active: true });
    expect(await demoApi.listBranches(admin, company.id)).toHaveLength(1);
  });

  it("sets a branch's ads link on Branches only; saving the till's settings never changes it", async () => {
    const { admin, company, main } = await setup("branch.ads.admin");
    const details = { name: "Main", code: "", address: "", active: true };
    const link = "https://digitalads.beanzinnovations.com/d/3890908b";
    await expect(
      demoApi.updateBranch(admin, company, main.id, { ...details, adsUrl: "digitalads.beanzinnovations.com" }),
    ).rejects.toMatchObject({ kind: "server" });
    const saved = await demoApi.updateBranch(admin, company, main.id, { ...details, adsUrl: link });
    expect(saved.adsUrl).toBe(link);
    expect((await demoApi.getSettings(admin, company, main)).adsUrl).toBe(link);

    // The till's Settings cannot replace or remove it.
    const settings = await demoApi.getSettings(admin, company, main);
    await demoApi.saveSettings(admin, company, main, { ...settings, adsUrl: "https://other.example.com/d/1", currency: "USD" });
    const { adsUrl: _link, ...without } = settings;
    await demoApi.saveSettings(admin, company, main, without);
    expect((await demoApi.getSettings(admin, company, main)).adsUrl).toBe(link);

    // Saving the branch without the field keeps it; an empty box removes it.
    expect((await demoApi.updateBranch(admin, company, main.id, details)).adsUrl).toBe(link);
    expect((await demoApi.updateBranch(admin, company, main.id, { ...details, adsUrl: "" })).adsUrl).toBeUndefined();
    expect((await demoApi.getSettings(admin, company, main)).adsUrl).toBeUndefined();
  });
});
