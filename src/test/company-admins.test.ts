import { describe, expect, it } from "vitest";

import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import { adminCompaniesProblem, mayBeMoved, moveProblems, moveTargets } from "@/pos/company-admins";
import { sideMenu } from "@/pos/dashboard";

describe("moving a user between companies", () => {
  it("moves managers and cashiers, never an admin", () => {
    expect(mayBeMoved("cashier")).toBe(true);
    expect(mayBeMoved("manager")).toBe(true);
    expect(mayBeMoved("admin")).toBe(false);
  });

  it("offers only the admin's other companies", () => {
    const companies = [
      { id: "a", role: "admin" },
      { id: "b", role: "admin" },
      { id: "c", role: "manager" },
    ];
    expect(moveTargets(companies, "a").map((company) => company.id)).toEqual(["b"]);
  });

  it("needs another company and at least one of its branches", () => {
    expect(moveProblems({ currentId: "a", targetId: "", branchIds: [] }).company).toBeDefined();
    expect(moveProblems({ currentId: "a", targetId: "a", branchIds: ["x"] }).company).toBeDefined();
    expect(moveProblems({ currentId: "a", targetId: "b", branchIds: [] }).branches).toBeDefined();
    expect(moveProblems({ currentId: "a", targetId: "b", branchIds: ["x"] })).toEqual({});
  });

  it("takes the user out of the old company and into the new one's branches", async () => {
    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const companies = await demoApi.listCompanies(admin);
    const lasani = companies.find((company) => company.id === "c-lasani")!;
    const peacock = companies.find((company) => company.id === "c-peacock")!;
    const made = await demoApi.createUser(admin, lasani, { displayName: "Moved User", username: "moved.user", password: "secret123", role: "cashier", branchIds: ["b-ls-1"] });

    await expect(demoApi.moveUser(admin, lasani, made.id, peacock.id, ["b-ls-1"])).rejects.toMatchObject({ kind: "forbidden" });
    await demoApi.moveUser(admin, lasani, made.id, peacock.id, ["b-pc-1"]);

    expect((await demoApi.listUsers(admin, lasani)).some((user) => user.id === made.id)).toBe(false);
    const moved = (await demoApi.listUsers(admin, peacock)).find((user) => user.id === made.id);
    expect(moved).toMatchObject({ role: "cashier", branchIds: ["b-pc-1"] });
  });
});

describe("the companies an admin handles", () => {
  it("keeps at least one company", () => {
    expect(adminCompaniesProblem([])).toBe("An admin needs at least one company.");
    expect(adminCompaniesProblem(["a"])).toBeNull();
  });

  it("lets only the system admin choose them, and the admin then sees those companies", async () => {
    const system = await demoApi.login("manager", DEMO_PASSWORD);
    const lasani = (await demoApi.listCompanies(system)).find((company) => company.id === "c-lasani")!;
    const made = await demoApi.createUser(system, lasani, { displayName: "Group Admin", username: "group.admin", password: "secret123", role: "admin" });

    const listed = (await demoApi.listCompanyAdmins(system)).find((admin) => admin.id === made.id);
    expect(listed?.companyIds).toEqual(["c-lasani"]);

    const saved = await demoApi.setAdminCompanies(system, made.id, ["c-lasani", "c-peacock"]);
    expect(saved.companyIds).toEqual(["c-lasani", "c-peacock"]);
    const own = await demoApi.login("group.admin", "secret123");
    expect((await demoApi.listCompanies(own)).map((company) => [company.id, company.role])).toEqual([
      ["c-lasani", "admin"],
      ["c-peacock", "admin"],
    ]);

    await expect(demoApi.setAdminCompanies(system, made.id, [])).rejects.toMatchObject({ kind: "no_company" });
    await expect(demoApi.setAdminCompanies(own, made.id, ["c-lasani"])).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.listCompanyAdmins(own)).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("shows Company Admins in the menu to the system admin only", () => {
    const labels = (systemAdmin: boolean) => sideMenu("admin", systemAdmin, true).flatMap((section) => section.lines.map((line) => line.label));
    expect(labels(true)).toContain("Company Admins");
    expect(labels(false)).not.toContain("Company Admins");
  });
});
