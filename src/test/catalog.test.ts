import { describe, expect, it } from "vitest";

import {
  orderCustomerFromRow,
  productFromRow,
  promotionFromRow,
  type ProductWithGroup,
} from "@/integrations/beanz/catalog-mapping";
import { DEMO_LICENSE_KEY, demoApi } from "@/integrations/beanz/demo";
import type { CustomerRow, PromotionRow } from "@/integrations/beanz/pos-database";
import type { CatalogRecord, RegistrationInput } from "@/integrations/beanz/types";
import { catalogRecordProblem, itemsUnderGroups, matchesSearch } from "@/pos/catalog";

function registration(username: string): RegistrationInput {
  return {
    owner: { fullName: "Menu Admin", email: "", phone: "" },
    company: { name: `Menu Test ${username}`, businessType: "Coffee shop / Café", phone: "", address: "", city: "", country: "", branchName: "Main Branch" },
    licenseKey: DEMO_LICENSE_KEY,
    admin: { username, password: "secret-pass" },
  };
}

async function setup(username: string) {
  const admin = await demoApi.register(registration(username));
  const [company] = await demoApi.listCompanies(admin);
  if (!company) throw new Error("missing company");
  const [branch] = await demoApi.listBranches(admin, company.id);
  if (!branch) throw new Error("missing branch");
  const cashierUser = await demoApi.createUser(admin, company, {
    displayName: "Menu Cashier",
    username: `${username}.cashier`,
    password: "cashier-pass",
    role: "cashier",
    branchIds: [branch.id],
  });
  const cashier = await demoApi.login(cashierUser.username, "cashier-pass");
  return { admin, cashier, company, branch };
}

const item = (groupId: string, name: string): Extract<CatalogRecord, { kind: "item" }> => ({
  kind: "item",
  id: null,
  name,
  groupId,
  code: "",
  price: 12.5,
  isIncludeVat: true,
  description: "",
  ingredients: [],
  trackStock: true,
  stockUnit: "Piece",
  stockPerUnit: 1,
  sortOrder: 0,
  active: true,
});

describe("menu and data rules", () => {
  it("refuses entries with missing or impossible values", () => {
    expect(catalogRecordProblem({ kind: "group", id: null, name: " ", sortOrder: 0, active: true })).toBe("Enter a name.");
    expect(catalogRecordProblem({ ...item("", "Tea") })).toBe("Choose the group this item belongs to.");
    expect(catalogRecordProblem({ ...item("g", "Tea"), price: -1 } as CatalogRecord)).toMatch(/price/);
    expect(catalogRecordProblem({ ...item("g", "Tea"), stockPerUnit: 0 } as CatalogRecord)).toMatch(/above zero/);
    expect(catalogRecordProblem({ kind: "discount", id: null, name: "Big", type: "percent", value: 120, active: true })).toMatch(/above 100/);
    expect(catalogRecordProblem({ kind: "discount", id: null, name: "Big", type: "amount", value: 120, active: true })).toBeNull();
    expect(
      catalogRecordProblem({ kind: "customer", id: null, name: "Sara", mobile: "", cardNumber: "", discountPercent: 101, membershipLevel: "", loyaltyPoints: 0, prepaidBalance: 0, active: true }),
    ).toMatch(/0 to 100/);
    expect(catalogRecordProblem(item("g", "Tea"))).toBeNull();
  });

  it("maps database rows without widening an offer or inventing stock", () => {
    const row: ProductWithGroup = {
      id: "p1", company_id: "c", group_id: "g1", name: "Tea", name_ar: null, code: null, price: 4.5, image_url: null, description: null,
      is_include_vat: true, ingredients: [], track_stock: true, stock_unit: "Litre", stock_per_unit: 30, sort_order: 0, active: true,
      created_at: "", updated_at: "", group: { name: "Hot Drinks", sort_order: 0 },
    };
    expect(productFromRow(row, undefined, undefined)).toEqual({ id: "p1", name: "Tea", category: "Hot Drinks", price: 4.5, isIncludeVat: true, stock: 0 });
    expect(productFromRow({ ...row, track_stock: false }, 7, undefined)).not.toHaveProperty("stock");

    const offer: PromotionRow = {
      id: "o1", company_id: "c", name: "Tea Week", kind: "percent_off", percent: 10, buy_quantity: null, free_quantity: null,
      percent_off: null, amount: null, min_order: null, scope_type: "category", scope_group_id: "g1", scope_product_id: null,
      active: true, created_at: "", updated_at: "",
    };
    expect(promotionFromRow(offer, () => "Hot Drinks")?.rule).toEqual({ kind: "percent_off", percent: 10, scope: { type: "category", category: "Hot Drinks" } });
    expect(promotionFromRow(offer, () => undefined)).toBeNull();

    const customer: CustomerRow = {
      id: "cu", company_id: "c", name: "Sara", mobile: "0500", card_number: "04AA", discount_percent: 0, membership_level: null,
      loyalty_points: 5, prepaid_balance: 2, active: true, created_at: "", updated_at: "",
    };
    expect(orderCustomerFromRow(customer)).toEqual({ mobile: "0500", name: "Sara", card: { loyaltyPoints: 5, prepaidBalance: 2 } });
  });
});

describe("admin-managed menu and data", () => {
  it("shows a new group and item to cashiers, and hides them when switched off", async () => {
    const { admin, cashier, company, branch } = await setup("menu.items.admin");
    await demoApi.saveCatalogRecord(admin, company, branch, { kind: "group", id: null, name: "Specials", sortOrder: 99, active: true });
    const group = (await demoApi.listCatalog(admin, company, branch)).groups.find((g) => g.name === "Specials");
    if (!group) throw new Error("missing group");
    await demoApi.saveCatalogRecord(admin, company, branch, item(group.id, "Saffron Latte"));

    const seen = (await demoApi.listProducts(cashier, company, branch)).find((p) => p.name === "Saffron Latte");
    expect(seen).toMatchObject({ category: "Specials", price: 12.5, stock: 0 });

    const saved = (await demoApi.listCatalog(admin, company, branch)).items.find((i) => i.name === "Saffron Latte");
    if (!saved) throw new Error("missing item");
    await demoApi.saveCatalogRecord(admin, company, branch, { ...item(group.id, "Saffron Latte"), id: saved.id, price: 14, isIncludeVat: false, active: false });
    expect((await demoApi.listProducts(cashier, company, branch)).some((p) => p.name === "Saffron Latte")).toBe(false);
    expect((await demoApi.listCatalog(admin, company, branch)).items.find((i) => i.id === saved.id)).toMatchObject({ price: 14, isIncludeVat: false, active: false });

    // Switching a group off hides its items too; a duplicate group name is refused.
    await demoApi.saveCatalogRecord(admin, company, branch, { ...item(group.id, "Rose Tea") });
    await demoApi.saveCatalogRecord(admin, company, branch, { kind: "group", id: group.id, name: "Specials", sortOrder: 99, active: false });
    expect((await demoApi.listProducts(cashier, company, branch)).some((p) => p.category === "Specials")).toBe(false);
    await expect(
      demoApi.saveCatalogRecord(admin, company, branch, { kind: "group", id: null, name: "specials", sortOrder: 1, active: true }),
    ).rejects.toMatchObject({ kind: "duplicate" });
  });

  it("offers only active discounts, tables and offers to the cashier", async () => {
    const { admin, cashier, company, branch } = await setup("menu.discounts.admin");
    await demoApi.saveCatalogRecord(admin, company, branch, { kind: "discount", id: null, name: "Neighbours", type: "percent", value: 15, active: true });
    await demoApi.saveCatalogRecord(admin, company, branch, { kind: "discount", id: null, name: "Old Deal", type: "amount", value: 3, active: false });
    const options = await demoApi.listDiscountOptions(cashier, company);
    expect(options.find((o) => o.name === "Neighbours")).toMatchObject({ type: "percent", value: 15 });
    expect(options.some((o) => o.name === "Old Deal")).toBe(false);

    await demoApi.saveCatalogRecord(admin, company, branch, { kind: "table", id: null, name: "Terrace 1", sortOrder: 50, active: true });
    expect((await demoApi.listTables(cashier, company, branch)).some((t) => t.name === "Terrace 1")).toBe(true);

    await demoApi.saveCatalogRecord(admin, company, branch, {
      kind: "offer", id: null, name: "Everything 5%", active: true,
      rule: { kind: "percent_off", percent: 5, scope: { type: "all" } },
    });
    await demoApi.saveCatalogRecord(admin, company, branch, {
      kind: "offer", id: null, name: "Paused Offer", active: false,
      rule: { kind: "amount_off_order", amount: 5, minOrder: 50 },
    });
    const offers = await demoApi.listPromotions(cashier, company);
    expect(offers.some((o) => o.name === "Everything 5%")).toBe(true);
    expect(offers.some((o) => o.name === "Paused Offer")).toBe(false);
  });

  it("finds a customer by their card and keeps a card to one customer", async () => {
    const { admin, cashier, company, branch } = await setup("menu.customers.admin");
    const customer: CatalogRecord = {
      kind: "customer", id: null, name: "Huda Saleh", mobile: "0551112222", cardNumber: "04 de ad be ef 01",
      discountPercent: 12, membershipLevel: "Gold", loyaltyPoints: 40, prepaidBalance: 20, active: true,
    };
    await demoApi.saveCatalogRecord(admin, company, branch, customer);
    expect(await demoApi.findCustomerByCard(cashier, company, "04DEADBEEF01")).toEqual({
      mobile: "0551112222", name: "Huda Saleh", discountPercent: 12,
      card: { membershipLevel: "Gold", loyaltyPoints: 40, prepaidBalance: 20 },
    });
    await expect(
      demoApi.saveCatalogRecord(admin, company, branch, { ...customer, name: "Someone Else" }),
    ).rejects.toMatchObject({ kind: "duplicate" });
    await expect(demoApi.findCustomerByCard(cashier, company, "04FFFFFFFF99")).rejects.toMatchObject({ kind: "unknown_card" });
  });

  it("lets only the company's admin manage it", async () => {
    const { admin, cashier, company, branch } = await setup("menu.guard.admin");
    const other = await setup("menu.guard.other");
    const group: CatalogRecord = { kind: "group", id: null, name: "Sneaky", sortOrder: 0, active: true };
    for (const session of [cashier, other.admin]) {
      await expect(demoApi.listCatalog(session, company, branch)).rejects.toMatchObject({ kind: "forbidden" });
      await expect(demoApi.saveCatalogRecord(session, company, branch, group)).rejects.toMatchObject({ kind: "forbidden" });
    }
    // Another company's group can't be used for this company's item.
    const foreign = (await demoApi.listCatalog(other.admin, other.company, other.branch)).groups[0];
    if (!foreign) throw new Error("missing group");
    await expect(
      demoApi.saveCatalogRecord(admin, company, branch, item(foreign.id, "Borrowed")),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });
});

describe("the Menu screen's items under their groups", () => {
  const groups = [
    { id: "g1", name: "Hot drinks", active: true },
    { id: "g2", name: "Cakes", active: false },
  ];
  const rows = [
    { id: "a", name: "Latte", groupId: "g1" },
    { id: "b", name: "Cheesecake", groupId: "g2" },
    { id: "c", name: "Espresso", groupId: "g1" },
    { id: "d", name: "Old item", groupId: "gone" },
  ];

  it("puts every item under its own group, in the groups' order", () => {
    const sections = itemsUnderGroups(groups, rows);
    expect(sections.map((section) => section.name)).toEqual(["Hot drinks", "Cakes", "No group"]);
    expect(sections[0]?.rows.map((row) => row.name)).toEqual(["Latte", "Espresso"]);
    expect(sections[2]?.rows.map((row) => row.name)).toEqual(["Old item"]);
  });

  it("keeps an empty group unless a search is on", () => {
    const found = rows.filter((row) => matchesSearch("latte", row.name));
    expect(itemsUnderGroups(groups, found).map((section) => section.name)).toEqual(["Hot drinks", "Cakes"]);
    expect(itemsUnderGroups(groups, found, true).map((section) => section.name)).toEqual(["Hot drinks"]);
  });

  it("finds an item by any typed word, in any letter case, in its name, code or group", () => {
    expect(matchesSearch("", "Latte")).toBe(true);
    expect(matchesSearch("  LAT ", "Latte")).toBe(true);
    expect(matchesSearch("hot latte", "Latte", "2.50 · L01", "Hot drinks")).toBe(true);
    expect(matchesSearch("l01", "Latte", "2.50 · L01")).toBe(true);
    expect(matchesSearch("tea", "Latte", "2.50 · L01", undefined)).toBe(false);
  });
});
