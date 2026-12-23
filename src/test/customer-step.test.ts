import { describe, expect, it } from "vitest";

import { customerStep } from "@/pos/catalog";

describe("Continue in Customer Details", () => {
  it("uses the customer who already has the number", () => {
    expect(customerStep("Sara Ahmed", "Someone else")).toBe("use");
  });
  it("saves a new number that has a name", () => {
    expect(customerStep(null, "New Person")).toBe("save");
  });
  it("asks for the name of a new number", () => {
    expect(customerStep(null, "  ")).toBe("ask");
  });
});
