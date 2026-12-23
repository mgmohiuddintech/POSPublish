import { describe, expect, it } from "vitest";

import { createScrollLink, scrollOffset, scrollShare } from "@/pos/order-scroll";

describe("the customer display follows the cashier's order list", () => {
  it("turns the cashier's position into a share of the list and back for a screen of another size", () => {
    expect(scrollShare(0, 1000, 400)).toBe(0);
    expect(scrollShare(300, 1000, 400)).toBe(0.5);
    expect(scrollShare(600, 1000, 400)).toBe(1);
    expect(scrollOffset(0.5, 2000, 800)).toBe(600);
    expect(scrollOffset(0, 2000, 800)).toBe(0);
  });

  it("shows the newest items when the list fits or the position is out of range", () => {
    expect(scrollShare(0, 300, 400)).toBe(1);
    expect(scrollShare(900, 1000, 400)).toBe(1);
    expect(scrollShare(-20, 1000, 400)).toBe(0);
    expect(scrollOffset(1, 300, 400)).toBe(0);
    expect(scrollOffset(4, 2000, 800)).toBe(1200);
  });

  it("passes each position to the display until it stops listening", () => {
    const link = createScrollLink();
    const seen: number[] = [];
    const stop = link.listen((share) => seen.push(share));
    link.send(0.25);
    stop();
    link.send(0.75);
    expect(seen).toEqual([0.25]);
  });
});
