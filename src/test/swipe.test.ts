import { describe, expect, it } from "vitest";
import { isRemoveSwipe } from "@/pos/swipe";
import { changeQuantity } from "@/pos/order";

describe("swipe-left order removal", () => {
  it("removes the whole item, including multiple quantities, on a deliberate left swipe", () => {
    const lines = [
      { id: "tea", name: "Tea", quantity: 3, unitPrice: 2 },
      { id: "water", name: "Water", quantity: 1, unitPrice: 1 },
    ];
    expect(isRemoveSwipe(-160, 10, 400)).toBe(true);
    expect(changeQuantity(lines, "tea", -3)).toEqual([lines[1]]);
  });
  it("does not remove items for a tap, short swipe, right swipe or vertical scroll", () => {
    expect(isRemoveSwipe(0, 0, 400)).toBe(false);
    expect(isRemoveSwipe(-20, 0, 400)).toBe(false);
    expect(isRemoveSwipe(200, 0, 400)).toBe(false);
    expect(isRemoveSwipe(-160, 200, 400)).toBe(false);
  });
  it("requires at least 40% of the row width on narrow and wide screens", () => {
    expect(isRemoveSwipe(-159, 0, 400)).toBe(false);
    expect(isRemoveSwipe(-160, 0, 400)).toBe(true);
    expect(isRemoveSwipe(-359, 0, 900)).toBe(false);
    expect(isRemoveSwipe(-360, 0, 900)).toBe(true);
    expect(isRemoveSwipe(-200, 0, 0)).toBe(false);
  });
});