import { describe, expect, it } from "vitest";

import {
  demoApi,
  linkExternalPreviewBranches,
  linkExternalPreviewCompanies,
} from "@/integrations/beanz/demo";
import { normalizeAuthUsername, usernameAuthEmail } from "@/integrations/beanz/supabase-browser";
import type { Branch, Company, Session } from "@/integrations/beanz/types";

describe("Supabase username credentials", () => {
  it("uses one normalized synthetic email without asking the user for an email login", () => {
    expect(normalizeAuthUsername("  Syed.Wayez ")).toBe("syed.wayez");
    expect(usernameAuthEmail("  Syed.Wayez ")).toBe("syed.wayez@beanzpos.local");
  });
});

describe("real accounts with explicitly configured sample POS data", () => {
  const session: Session = {
    user: { id: "supabase-test-user", username: "owner.test", displayName: "Test Owner" },
    credential: null,
  };
  const company: Company = {
    id: "10000000-1000-4000-8000-000000000099",
    name: "Peacock Test Company",
    code: "PCK",
    role: "admin",
  };
  const branch: Branch = {
    id: "20000000-1000-4000-8000-000000000099",
    companyId: company.id,
    name: "Test Branch",
  };

  it("keeps Supabase roles and company scope while using the restaurant sample menu", async () => {
    linkExternalPreviewCompanies(session, [company]);
    linkExternalPreviewBranches(session, company, [branch]);

    const products = await demoApi.listProducts(session, company, branch);
    expect(products.some((product) => product.id === "r-water")).toBe(true);
    expect(products.some((product) => product.id === "p-espresso")).toBe(false);
    expect(await demoApi.listUsers(session, company)).toEqual([
      {
        id: session.user.id,
        username: session.user.username,
        displayName: session.user.displayName,
        role: "admin",
        active: true,
        branchIds: [],
        codeReady: false,
        hiddenScreens: [],
        extraScreens: [],
      },
    ]);
  });

  it("never turns the linked sample-data account into a demo password login", async () => {
    await expect(demoApi.login(session.user.username, "")).rejects.toMatchObject({
      kind: "invalid_credentials",
    });
  });
});
