import { describe, expect, it } from "vitest";

import { sideMenu } from "@/pos/dashboard";
import { mayManageCatalog, mayOpen, screenChoice, tickableScreens, tickedScreens } from "@/pos/permissions";

describe("screen permissions per user", () => {
  it("gives each role its own screens when nothing is ticked differently", () => {
    expect(mayOpen("users", { role: "admin" })).toBe(true);
    expect(mayOpen("stock", { role: "cashier" })).toBe(false);
    expect(mayOpen("shiftClose", { role: "manager" })).toBe(true);
    expect(mayOpen("reportSales", { role: "cashier" })).toBe(true);
  });

  it("takes an unticked screen away from one user", () => {
    const access = { role: "cashier", hiddenScreens: ["reportSales"] };
    expect(mayOpen("reportSales", access)).toBe(false);
    expect(mayOpen("reportItems", access)).toBe(true);
    expect(mayOpen("users", { role: "admin", hiddenScreens: ["users"] })).toBe(false);
  });

  it("gives a cashier Stock Control or Items when the admin ticks them", () => {
    const access = { role: "cashier", extraScreens: ["stock", "items"] };
    expect(mayOpen("stock", access)).toBe(true);
    expect(mayManageCatalog("item", access)).toBe(true);
    expect(mayManageCatalog("group", access)).toBe(false);
    expect(mayManageCatalog("customer", access)).toBe(false);
    expect(sideMenu(access, false, true).flatMap((section) => section.lines.map((line) => line.label))).toEqual(
      expect.arrayContaining(["Items", "Stock Control"]),
    );
  });

  it("never gives Users, Permissions, Settings, Companies, Branches or Shift Close beyond the role", () => {
    const forged = { role: "cashier", extraScreens: ["users", "permissions", "settings", "companies", "branches", "shiftClose"] };
    for (const screen of ["users", "permissions", "settings", "companies", "branches", "shiftClose"] as const) {
      expect(mayOpen(screen, forged)).toBe(false);
    }
    expect(tickableScreens("cashier")).not.toContain("users");
    expect(screenChoice("cashier", ["users", "stock", "reportSales"])).toEqual({
      hidden: ["salesReturn", "reportShifts", "reportItems", "reportTop", "reportReturns", "reportCustomers", "reportStock"],
      extra: ["stock"],
    });
  });

  it("keeps Permissions with the admin and off the list of boxes", () => {
    expect(mayOpen("permissions", { role: "admin", hiddenScreens: ["permissions"] })).toBe(true);
    expect(tickableScreens("admin")).not.toContain("permissions");
    expect(tickedScreens({ role: "manager", hiddenScreens: ["shiftClose"], extraScreens: ["offers"] })).toEqual([
      "offers", "reportSales", "reportShifts", "reportItems", "reportTop", "reportReturns", "reportCustomers", "reportStock",
    ]);
  });
});
