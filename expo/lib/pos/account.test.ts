import { describe, expect, it } from "bun:test";

import { passwordChangeProblem, roleLabel } from "./account";

describe("changing your own password", () => {
  it("needs the current password", () => {
    expect(passwordChangeProblem("", "newpass123", "newpass123")).not.toBeNull();
  });
  it("needs a new password of at least 8 characters", () => {
    expect(passwordChangeProblem("oldpass123", "", "")).not.toBeNull();
    expect(passwordChangeProblem("oldpass123", "short12", "short12")).not.toBeNull();
    expect(passwordChangeProblem("oldpass123", "longer12", "longer12")).toBeNull();
  });
  it("refuses the same password again and a repeat that does not match", () => {
    expect(passwordChangeProblem("oldpass123", "oldpass123", "oldpass123")).not.toBeNull();
    expect(passwordChangeProblem("oldpass123", "newpass123", "newpass124")).not.toBeNull();
  });
  it("shows the role with a capital", () => {
    expect(roleLabel("manager")).toBe("Manager");
    expect(roleLabel("")).toBe("—");
  });
});
