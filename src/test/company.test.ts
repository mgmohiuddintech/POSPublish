import { describe, expect, it } from "vitest";

import { DEMO_LICENSE_KEY, demoApi } from "@/integrations/beanz/demo";
import type { CompanyDetailsInput, RegistrationInput } from "@/integrations/beanz/types";
import { companyDetailsInput, companyLogoProblem } from "@/pos/company";
import { emptySessionState, sessionReducer } from "@/session/flow";

function registration(username: string): RegistrationInput {
  return {
    owner: { fullName: "Company Admin", email: "admin@example.com", phone: "" },
    company: {
      name: "Admin Test Cafe",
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

function completeDetails(companyName = "Admin Test Cafe"): CompanyDetailsInput {
  return {
    name: companyName,
    businessType: "Coffee shop / Café",
    registrationNumber: "CR-1012345678",
    vatRegistrationNumber: "301234567890003",
    vatRegistrationName: "Admin Test Cafe Company",
    email: "accounts@example.com",
    phone: "+966500000000",
    address: "King Fahd Road",
    city: "Riyadh",
    country: "Saudi Arabia",
  };
}

describe("company administration", () => {
  it("lets only a company admin read and update its registration and VAT details", async () => {
    const admin = await demoApi.register(registration("company.details.admin"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");
    const cashier = await demoApi.createUser(admin, company, {
      displayName: "Company Cashier",
      username: "company.details.cashier",
      password: "cashier-pass",
      role: "cashier",
    });
    const cashierSession = await demoApi.login(cashier.username, "cashier-pass");

    const updated = await demoApi.updateCompanyDetails(admin, company, completeDetails());
    expect(updated).toMatchObject(completeDetails());
    expect(await demoApi.getCompanyDetails(admin, company)).toMatchObject(completeDetails());
    await expect(demoApi.getCompanyDetails(cashierSession, company)).rejects.toMatchObject({
      kind: "forbidden",
    });
    await expect(
      demoApi.updateCompanyDetails(cashierSession, company, completeDetails("Changed by cashier")),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("does not let another company's admin change the company or upload its logo", async () => {
    const admin = await demoApi.register(registration("first.company.admin"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");
    const otherAdmin = await demoApi.register(registration("second.company.admin"));
    const logo = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });

    await expect(demoApi.getCompanyDetails(otherAdmin, company)).rejects.toMatchObject({
      kind: "forbidden",
    });
    await expect(
      demoApi.updateCompanyDetails(otherAdmin, company, completeDetails()),
    ).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.uploadCompanyLogo(otherAdmin, company, logo)).rejects.toMatchObject({
      kind: "forbidden",
    });
  });

  it("updates the company logo and preserves the selected branch when company data changes", async () => {
    const admin = await demoApi.register(registration("company.logo.admin"));
    const [company] = await demoApi.listCompanies(admin);
    if (!company) throw new Error("missing company");
    const [branch] = await demoApi.listBranches(admin, company.id);
    if (!branch) throw new Error("missing branch");
    const logo = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });
    const updated = await demoApi.uploadCompanyLogo(admin, company, logo);
    expect(updated.logoUrl).toBeTruthy();
    expect((await demoApi.listCompanies(admin))[0]?.logoUrl).toBe(updated.logoUrl);

    let state = sessionReducer(emptySessionState, { type: "signIn", session: admin });
    state = sessionReducer(state, { type: "selectCompany", company, count: 1 });
    state = sessionReducer(state, { type: "selectBranch", branch, count: 1 });
    state = sessionReducer(state, { type: "updateCompany", company: updated });
    expect(state.company).toEqual(updated);
    expect(state.branch).toEqual(branch);
  });

  it("accepts common logo images up to 1 MB and rejects unsupported or larger files", () => {
    expect(companyLogoProblem({ type: "image/png", size: 1_000_000 })).toBeNull();
    expect(companyLogoProblem({ type: "image/jpeg", size: 200 })).toBeNull();
    expect(companyLogoProblem({ type: "image/webp", size: 200 })).toBeNull();
    expect(companyLogoProblem({ type: "image/svg+xml", size: 200 })).toMatch("PNG, JPEG or WebP");
    expect(companyLogoProblem({ type: "image/png", size: 0 })).toMatch("empty");
    expect(companyLogoProblem({ type: "image/png", size: 1_000_001 })).toMatch("1 MB");
  });

  it("turns missing company fields into blank editable inputs", () => {
    expect(companyDetailsInput({ id: "company", name: "Cafe" })).toEqual({
      name: "Cafe",
      businessType: "",
      registrationNumber: "",
      vatRegistrationNumber: "",
      vatRegistrationName: "",
      email: "",
      phone: "",
      address: "",
      city: "",
      country: "",
    });
  });
});
