import { describe, expect, it } from "vitest";

import { codeProblem, mayCollect } from "@/pos/shifts";
import { authenticatorLink, base32, codeAt, fromBase32, matchingStep, stepAt } from "@/pos/totp";

// RFC 6238's test key "12345678901234567890"; its 8-digit SHA-1 codes are 94287082 at 59 s and 07081804 at 1111111109 s.
const SECRET = base32(new TextEncoder().encode("12345678901234567890"));

describe("authenticator codes", () => {
  it("shows the same six digits Google Authenticator does", async () => {
    expect(await codeAt(SECRET, stepAt(59_000))).toBe("287082");
    expect(await codeAt(SECRET, stepAt(1_111_111_109_000))).toBe("081804");
  });

  it("reads a key back from its letters", () => {
    expect(new TextDecoder().decode(fromBase32(SECRET))).toBe("12345678901234567890");
  });

  it("accepts the current code and the ones just before and after, and nothing else", async () => {
    const now = 1_111_111_109_000;
    expect(await matchingStep(SECRET, "081804", now)).toBe(stepAt(now));
    expect(await matchingStep(SECRET, "081804", now + 30_000)).toBe(stepAt(now));
    expect(await matchingStep(SECRET, "081804", now - 30_000)).toBe(stepAt(now));
    expect(await matchingStep(SECRET, "081804", now + 90_000)).toBeNull();
    expect(await matchingStep(SECRET, "081805", now)).toBeNull();
    expect(await matchingStep(SECRET, "81804", now)).toBeNull();
  });

  it("refuses a code that was already used", async () => {
    const now = 1_111_111_109_000;
    expect(await matchingStep(SECRET, "081804", now, stepAt(now))).toBeNull();
    expect(await matchingStep(SECRET, "081804", now, stepAt(now) - 1)).toBe(stepAt(now));
  });

  it("builds the link an authenticator app opens", () => {
    expect(authenticatorLink("ABC", "sara", "Beanz POS")).toBe(
      "otpauth://totp/Beanz%20POS%3Asara?secret=ABC&issuer=Beanz%20POS&algorithm=SHA1&digits=6&period=30",
    );
  });
});

describe("cash collection", () => {
  it("lets admins and managers collect, never a cashier", () => {
    expect(mayCollect("admin")).toBe(true);
    expect(mayCollect("manager")).toBe(true);
    expect(mayCollect("cashier")).toBe(false);
  });

  it("asks for six digits", () => {
    expect(codeProblem("123456")).toBeNull();
    expect(codeProblem(" 123456 ")).toBeNull();
    expect(codeProblem("12345")).not.toBeNull();
    expect(codeProblem("12345a")).not.toBeNull();
    expect(codeProblem("")).not.toBeNull();
  });
});
