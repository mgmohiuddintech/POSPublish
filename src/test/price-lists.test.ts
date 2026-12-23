import { describe, expect, it } from "vitest";

import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import { sideMenu } from "@/pos/dashboard";
import { mayOpen } from "@/pos/permissions";
import { branchPrice, priceListNameProblem, priceProblem, typedPrice, withBranchPrices } from "@/pos/price-lists";

describe("the price a branch charges", () => {
  it("takes the Primary Price List's price, and the Default price when the item is not in it", () => {
    expect(branchPrice(10, 12.5)).toBe(12.5);
    expect(branchPrice(10, 0)).toBe(0);
    expect(branchPrice(10, undefined)).toBe(10);
    expect(branchPrice(10, null)).toBe(10);
    const menu = [
      { id: "a", price: 10 },
      { id: "b", price: 4 },
    ];
    expect(withBranchPrices(menu, new Map([["a", 12]]))).toEqual([
      { id: "a", price: 12 },
      { id: "b", price: 4 },
    ]);
  });

  it("checks a list's name and a typed price", () => {
    const lists = [{ id: "d", name: "Default Price List" }, { id: "r", name: "Riyadh Price List" }];
    expect(priceListNameProblem("  ", lists)).not.toBeNull();
    expect(priceListNameProblem("riyadh price list", lists)).toBe("A price list with that name already exists.");
    expect(priceListNameProblem("Riyadh Price List", lists, "r")).toBeNull();
    expect(priceListNameProblem("Jeddah Price List", lists)).toBeNull();
    expect(priceProblem(-1)).not.toBeNull();
    expect(typedPrice("12.345")).toBe(12.35);
    expect(typedPrice("abc")).toBeNull();
    expect(typedPrice("-2")).toBeNull();
  });

  it("gives Price Lists to the admin only", () => {
    expect(mayOpen("priceLists", { role: "admin" })).toBe(true);
    expect(mayOpen("priceLists", { role: "manager", extraScreens: ["priceLists"] })).toBe(false);
    expect(mayOpen("priceLists", { role: "cashier" })).toBe(false);
    const labels = (role: string) => sideMenu(role, false, true).flatMap((section) => section.lines.map((line) => line.label));
    expect(labels("admin")).toContain("Price Lists");
    expect(labels("cashier")).not.toContain("Price Lists");
  });
});

describe("price lists in the preview", () => {
  it("keeps the Default list, and sells a branch from its Primary list with the Default price as the fallback", async () => {
    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const lasani = (await demoApi.listCompanies(admin)).find((company) => company.id === "c-lasani")!;
    const [first, second] = await demoApi.listBranches(admin, lasani.id);
    const before = await demoApi.listProducts(admin, lasani, first!);
    const [itemA, itemB] = before;

    const start = await demoApi.listPriceLists(admin, lasani);
    const fallback = start.lists.find((list) => list.isDefault)!;
    expect(fallback.name).toBe("Default Price List");
    expect(fallback.items).toBeGreaterThanOrEqual(before.length);
    await expect(demoApi.deletePriceList(admin, lasani, fallback.id)).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.removePriceListItem(admin, lasani, fallback.id, itemA!.id)).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.setBranchPriceList(admin, lasani, first!.id, fallback.id)).rejects.toMatchObject({ kind: "forbidden" });

    const riyadh = await demoApi.savePriceList(admin, lasani, { name: "Riyadh Price List" });
    await expect(demoApi.savePriceList(admin, lasani, { name: "riyadh price list" })).rejects.toMatchObject({ kind: "duplicate" });
    expect(await demoApi.addPriceListItems(admin, lasani, riyadh.id, { kind: "item", productId: itemA!.id })).toBe(1);
    expect(await demoApi.addPriceListItems(admin, lasani, riyadh.id, { kind: "item", productId: itemA!.id })).toBe(0);
    await demoApi.setPriceListPrice(admin, lasani, riyadh.id, itemA!.id, itemA!.price + 5);
    await expect(demoApi.setPriceListPrice(admin, lasani, riyadh.id, itemB!.id, 1)).rejects.toMatchObject({ kind: "forbidden" });

    await demoApi.setBranchPriceList(admin, lasani, first!.id, riyadh.id);
    const priced = await demoApi.listProducts(admin, lasani, first!);
    expect(priced.find((item) => item.id === itemA!.id)?.price).toBe(itemA!.price + 5);
    expect(priced.find((item) => item.id === itemB!.id)?.price).toBe(itemB!.price);
    // Another branch of the same company still sells at the Default price.
    const other = await demoApi.listProducts(admin, lasani, second!);
    expect(other.find((item) => item.id === itemA!.id)?.price).toBe(itemA!.price);

    // "Choose all" keeps the price already set and adds the rest at the Default price.
    const added = await demoApi.addPriceListItems(admin, lasani, riyadh.id, { kind: "all" });
    expect(added).toBeGreaterThan(0);
    const page = await demoApi.listPriceListItems(admin, lasani, riyadh.id, { search: itemA!.name });
    expect(page.items.find((item) => item.productId === itemA!.id)).toMatchObject({ defaultPrice: itemA!.price, price: itemA!.price + 5 });

    await demoApi.deletePriceList(admin, lasani, riyadh.id);
    const after = await demoApi.listProducts(admin, lasani, first!);
    expect(after.find((item) => item.id === itemA!.id)?.price).toBe(itemA!.price);
    expect((await demoApi.listPriceLists(admin, lasani)).branches.every((branch) => branch.priceListId === null)).toBe(true);

    const cashier = await demoApi.login("cashier", DEMO_PASSWORD);
    const peacock = (await demoApi.listCompanies(cashier)).find((company) => company.id === "c-peacock")!;
    await expect(demoApi.listPriceLists(cashier, peacock)).rejects.toMatchObject({ kind: "forbidden" });
  }, 30_000);
});
