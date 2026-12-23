import { describe, expect, it } from "vitest";

import { choiceLabel, fromPrice, hasChoices, menuTiles, sharedItemName, tileMatches, variantFullName, variantLabel, variantProblem, variantsProblem } from "@/pos/variants";

const item = (id: string, name: string, price: number, variantItem?: string, variantName?: string, category = "TEA HOT") => ({
  id,
  name,
  category,
  price,
  ...(variantItem ? { variantItem } : {}),
  ...(variantName ? { variantName } : {}),
});

describe("items with variants", () => {
  const menu = [
    item("1", "English Tea L", 7, "English Tea", "L"),
    item("2", "Hibiscus M", 5),
    item("3", "English Tea M", 5, "english tea ", "M"),
    item("4", "English Tea Can", 9, "English Tea", "Can", "MERCHANDISE"),
  ];

  it("shows the choices of one item in one group as one button, where the first of them stood", () => {
    const tiles = menuTiles(menu);
    expect(tiles.map((tile) => tile.name)).toEqual(["English Tea", "Hibiscus M", "English Tea Can"]);
    expect(tiles[0]?.choices.map((choice) => choice.id)).toEqual(["1", "3"]);
  });

  it("asks which choice only when there is more than one", () => {
    const [tea, hibiscus, can] = menuTiles(menu);
    expect(tea && hasChoices(tea)).toBe(true);
    expect(hibiscus && hasChoices(hibiscus)).toBe(false);
    // A shared item with a single choice in its group is shown as that item itself.
    expect(can && hasChoices(can)).toBe(false);
    expect(can?.key).toBe("4");
  });

  it("shows the lowest price and each choice by its variant name", () => {
    const [tea] = menuTiles(menu);
    expect(tea && fromPrice(tea)).toBe(5);
    expect(tea?.choices.map(choiceLabel)).toEqual(["L", "M"]);
    expect(choiceLabel(item("2", "Hibiscus M", 5))).toBe("Hibiscus M");
  });

  it("takes an item named like the shared item as one more choice", () => {
    const [tea, other] = menuTiles([item("1", "Karak Tea", 4), item("2", "Karak Tea Big", 10, "Karak Tea", "Big"), item("3", "Karak Tea", 4, undefined, undefined, "WATER")]);
    expect(tea?.choices.map(choiceLabel)).toEqual(["Karak Tea", "Big"]);
    expect(other?.choices).toHaveLength(1);
  });

  it("finds a button by its own name or by a choice's name", () => {
    const [tea, hibiscus] = menuTiles(menu);
    expect(tea && tileMatches(tea, "english")).toBe(true);
    expect(tea && tileMatches(tea, "tea m")).toBe(true);
    expect(hibiscus && tileMatches(hibiscus, "english")).toBe(false);
  });

  it("needs both variant fields or neither", () => {
    expect(variantProblem("", "")).toBeNull();
    expect(variantProblem("English Tea", "L")).toBeNull();
    expect(variantProblem("English Tea", " ")).toBe("Enter the variant's name, such as L or Hot.");
    expect(variantProblem("", "L")).toBe("Enter the item this is a variant of, such as English Tea.");
  });
});

describe("an item's list of variants", () => {
  const regular = { name: "Regular", price: 5, stock: null };

  it("needs at least one variant", () => {
    expect(variantsProblem([])).toBe("An item needs at least one variant.");
    expect(variantsProblem([regular])).toBeNull();
  });

  it("needs a name, a price from 0 and a whole stock number for each", () => {
    expect(variantsProblem([regular, { name: " ", price: 7, stock: null }])).toBe("Enter a name for every variant, such as Regular or Large.");
    expect(variantsProblem([regular, { name: "Large", price: Number.NaN, stock: null }])).toBe("Enter the price of Large as a number from 0.");
    expect(variantsProblem([regular, { name: "Large", price: 7, stock: 2.5 }])).toContain("Enter the stock of Large as a whole number from 0");
    expect(variantsProblem([regular, { name: "Large", price: 7, stock: 12 }])).toBeNull();
  });

  it("refuses two variants with one name", () => {
    expect(variantsProblem([regular, { name: "regular", price: 7, stock: null }])).toBe("Two variants are called regular. Give each its own name.");
  });

  it("names a lone Regular by the item and every other variant by item and variant", () => {
    expect(variantFullName("English Tea", "Regular", 1)).toBe("English Tea");
    expect(variantFullName("English Tea", "Regular", 2)).toBe("English Tea Regular");
    expect(variantFullName("English Tea", "Large", 2)).toBe("English Tea Large");
    expect(variantLabel({})).toBe("Regular");
    expect(sharedItemName({ name: "Hibiscus M" })).toBe("Hibiscus M");
    expect(sharedItemName({ name: "English Tea L", variantItem: "English Tea" })).toBe("English Tea");
  });
});
