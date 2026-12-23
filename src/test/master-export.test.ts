import { describe, expect, it } from "vitest";
import type { Catalog } from "@/integrations/beanz/types";
import { branchExportRows, masterExportFilename, masterExportRows, masterWorkbook } from "@/pos/master-export";

const catalog: Catalog = {
  groups: [{ id: "g1", name: "Hot Coffee", nameAr: "قهوة", sortOrder: 1, active: true }],
  items: [
    { id: "i1", name: "Latte", groupId: "g1", code: "LAT", price: 14.5, isIncludeVat: true, description: "", ingredients: ["Milk", "Espresso"], trackStock: true, stockUnit: "Piece", stockPerUnit: 1, sortOrder: 2, active: true, stock: 7 },
    { id: "i2", name: "Tea / L", groupId: "g1", code: "TEA-L", price: 9, isIncludeVat: false, description: "", ingredients: [], trackStock: false, stockUnit: "Piece", stockPerUnit: 1, sortOrder: 3, active: false, variantItem: "Tea", variantName: "L" },
  ],
  discounts: [{ id: "d1", name: "Staff", type: "percent", value: 10, active: true }],
  offers: [],
  tables: [],
  customers: [{ id: "c1", name: "Alex", mobile: "0551234567", cardNumber: "", discountPercent: 5, membershipLevel: "", loyaltyPoints: 0, prepaidBalance: 0, active: true }],
  platforms: [],
};

describe("Master data export", () => {
  it("lists every item with its group, price and stock, switched-off ones included", () => {
    const rows = masterExportRows("item", catalog);
    expect(rows).toHaveLength(3);
    expect(rows[1]?.slice(0, 9)).toEqual(["Latte", "", "", "LAT", "Hot Coffee", 14.5, "Yes", "Yes", 7]);
    expect(rows[2]?.slice(0, 9)).toEqual(["Tea", "", "L", "TEA-L", "Hot Coffee", 9, "No", "No", ""]);
    expect(rows[2]?.at(-1)).toBe("No");
  });
  it("counts the items of each group and keeps a customer's mobile as text", () => {
    expect(masterExportRows("group", catalog)[1]).toEqual(["Hot Coffee", "قهوة", 2, 1, "Yes"]);
    expect(masterExportRows("customer", catalog)[1]?.[1]).toBe("0551234567");
  });
  it("lists branches with their assigned users", () => {
    expect(branchExportRows([{ id: "b", companyId: "c", name: "Rawdah", code: "RWD", active: true, userIds: ["u1", "u2"] }])[1]).toEqual(["Rawdah", "RWD", "", 2, "Yes"]);
  });
  it("names the file after the list, the company and the day", () => {
    expect(masterExportFilename("Items", "Lasani Café & Co", new Date(2026, 11, 23))).toBe("items-lasani-caf-co-2026-12-23.xlsx");
  });
  it("makes a real Excel file", async () => {
    const blob = await masterWorkbook("Items", masterExportRows("item", catalog));
    expect(blob.size).toBeGreaterThan(1000);
    expect(blob.type).toContain("spreadsheetml");
  });
});
