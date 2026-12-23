import { describe, expect, test } from "vitest";

import { defaultLogin, linkAddress, linksProblem, loginImageProblem, LOGIN_IMAGE_MAX_CHARS, normalizeLogin, savedLinks, sideBySide } from "@/pos/login-template";

describe("the sign-in screen template", () => {
  test("starts as a half screen picture with the login box on the right and no footer", () => {
    expect(defaultLogin).toEqual({ layout: "half", side: "right", footer: false, slogan: "", text: "", links: [] });
    expect(normalizeLogin(null)).toEqual(defaultLogin);
    expect(normalizeLogin({ layout: "sideways", side: "middle", footer: "yes" })).toEqual(defaultLogin);
  });

  test("keeps the chosen layout, side and footer", () => {
    const saved = normalizeLogin({ layout: "full", side: "left", footer: true, slogan: "  Fresh every day ", text: "Riyadh", links: [{ label: "Help", url: "example.com/help" }] });
    expect(saved).toEqual({ layout: "full", side: "left", footer: true, slogan: "Fresh every day", text: "Riyadh", links: [{ label: "Help", url: "https://example.com/help" }] });
  });

  test("a link is a web address only", () => {
    expect(linkAddress("example.com")).toBe("https://example.com");
    expect(linkAddress("http://shop.example.com/a?b=1")).toBe("http://shop.example.com/a?b=1");
    expect(linkAddress("javascript:alert(1)")).toBeNull();
    expect(linkAddress("mailto:a@example.com")).toBeNull();
    expect(linkAddress("not a link")).toBeNull();
    expect(linkAddress("localhost")).toBeNull();
    expect(linkAddress("")).toBeNull();
  });

  test("at most three links, and broken ones are dropped", () => {
    const rows = [1, 2, 3, 4].map((n) => ({ label: `Link ${n}`, url: `example.com/${n}` }));
    expect(normalizeLogin({ links: rows }).links).toHaveLength(3);
    expect(savedLinks([{ label: "", url: "" }, { label: "Help", url: "example.com" }])).toEqual([{ label: "Help", url: "https://example.com" }]);
    expect(normalizeLogin({ links: [{ label: "Bad", url: "javascript:x" }] }).links).toEqual([]);
  });

  test("a half-filled link is refused in words, an empty row is not", () => {
    expect(linksProblem([{ label: "", url: "" }])).toBeNull();
    expect(linksProblem([{ label: "", url: "example.com" }])).toBe("Give each link a name.");
    expect(linksProblem([{ label: "Help", url: "nowhere" }])).toBe('Enter a web address for "Help", such as example.com.');
    expect(linksProblem([{ label: "Help", url: "example.com" }])).toBeNull();
  });

  test("the picture must be an embedded picture within the size limit", () => {
    expect(loginImageProblem("data:image/jpeg;base64,AAAA")).toBeNull();
    expect(loginImageProblem("https://example.com/a.jpg")).toBe("Choose a PNG, JPEG or WebP picture.");
    expect(loginImageProblem(`data:image/jpeg;base64,${"A".repeat(LOGIN_IMAGE_MAX_CHARS)}`)).toBe("That picture is too large. Choose a smaller one.");
  });

  test("only a sideways screen shows the two halves side by side", () => {
    expect(sideBySide(1280, 800)).toBe(true);
    expect(sideBySide(874, 402)).toBe(true);
    expect(sideBySide(800, 1280)).toBe(false);
    expect(sideBySide(390, 844)).toBe(false);
    expect(sideBySide(820, 1180)).toBe(false);
  });
});
