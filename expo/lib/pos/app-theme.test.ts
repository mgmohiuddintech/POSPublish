import { describe, expect, test } from "bun:test";

import { groundOf, logoFor, brandColors, channels, contrast, CUSTOM_THEME, DEFAULT_PRIMARY, DEFAULT_SHADE, defaultTheme, hexColor, logoProblem, nameProblem, normalizeTheme, savedColor, themeName } from "./app-theme";

describe("the app's theme", () => {
  test("starts as Black and Orange with the BeanzPOS name and the built-in logo", () => {
    expect(defaultTheme).toMatchObject({ name: "BeanzPOS", logo: null, primaryColor: null, shadeColor: null, loginImage: null });
    expect(themeName(DEFAULT_PRIMARY, DEFAULT_SHADE)).toBe("Black and Orange");
    const colors = brandColors(defaultTheme, "light");
    expect(colors.brandStart).toBe("#111111");
    expect(colors.brandEnd).toBe(DEFAULT_PRIMARY);
    expect(colors.primary).toBe(DEFAULT_PRIMARY);
    expect(colors.onBrand).toBe("#ffffff");
  });

  test("the login box sits on plain white in both looks, with a button that shows on it", () => {
    for (const scheme of ["light", "dark"] as const) {
      const colors = brandColors(defaultTheme, scheme);
      expect(colors.paper).toBe("#ffffff");
      expect(colors.paperButton).toBe(DEFAULT_PRIMARY);
      expect(contrast(colors.onPaper, colors.paper)).toBeGreaterThanOrEqual(7);
    }
    const pale = brandColors({ ...defaultTheme, primaryColor: "#fde68a" }, "light");
    expect(contrast(pale.paperButton, "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(contrast(pale.paperButtonInk, pale.paperButton)).toBeGreaterThanOrEqual(3);
  });

  test("two colours that are no ready-made theme are Custom", () => {
    expect(themeName("#2563eb", "#111111")).toBe(CUSTOM_THEME);
    expect(themeName("#f9560c", "#ec0f3a")).toBe("Red and Orange");
  });

  test("a typed colour code is read however it is written", () => {
    expect(hexColor(" #FF6600 ")).toBe("#ff6600");
    expect(hexColor("f60")).toBe("#ff6600");
    expect(hexColor("orange")).toBeNull();
    expect(hexColor("#12345")).toBeNull();
    expect(channels("#ff6600")).toBe("255 102 0");
  });

  test("the built-in colours are saved as none chosen", () => {
    expect(savedColor(DEFAULT_PRIMARY, DEFAULT_PRIMARY)).toBeNull();
    expect(savedColor("#2563eb", DEFAULT_PRIMARY)).toBe("#2563eb");
  });

  test("the chosen colours are used as they are", () => {
    const colors = brandColors({ ...defaultTheme, primaryColor: "#2563eb", shadeColor: "#0b1f4d" }, "light");
    expect(colors.primary).toBe("#2563eb");
    expect(colors.brandStart).toBe("#0b1f4d");
    expect(colors.brandEnd).toBe("#2563eb");
    expect(colors.primaryForeground).toBe("#ffffff");
  });

  test("a black primary colour still shows as a button in the dark look, and a white one in the light look", () => {
    const dark = brandColors({ ...defaultTheme, primaryColor: "#000000" }, "dark");
    expect(contrast(dark.primary, "#0b1220")).toBeGreaterThanOrEqual(2.2);
    expect(dark.brandEnd).toBe("#000000");
    const light = brandColors({ ...defaultTheme, primaryColor: "#ffffff" }, "light");
    expect(contrast(light.primary, "#ffffff")).toBeGreaterThanOrEqual(2.2);
  });

  test("lettering on a light bar is dark", () => {
    const colors = brandColors({ ...defaultTheme, primaryColor: "#fde047", shadeColor: "#fef9c3" }, "light");
    expect(colors.onBrand).toBe("#0f1b33");
    expect(contrast(colors.brandInk, colors.onBrand)).toBeGreaterThanOrEqual(3);
  });

  test("the system text is required and at most 40 characters", () => {
    expect(nameProblem("  ")).toBe("Enter the system text.");
    expect(nameProblem("x".repeat(41))).toBe("Use up to 40 characters.");
    expect(nameProblem("My Shop POS")).toBeNull();
  });

  test("the light colour logo shows on dark backgrounds and the dark colour logo on light ones", () => {
    const both = { logo: "data:image/png;base64,DARK", logoLight: "data:image/png;base64,LITE" };
    expect(logoFor(both, "dark")).toBe(both.logoLight);
    expect(logoFor(both, "light")).toBe(both.logo);
    expect(groundOf("#111111")).toBe("dark");
    expect(groundOf("#ffffff")).toBe("light");
  });
  test("with only one logo chosen it is used on every background, and with none the built-in B stays", () => {
    expect(logoFor({ logo: "data:image/png;base64,DARK", logoLight: null }, "dark")).toBe("data:image/png;base64,DARK");
    expect(logoFor({ logo: null, logoLight: "data:image/png;base64,LITE" }, "light")).toBe("data:image/png;base64,LITE");
    expect(logoFor({ logo: null, logoLight: null }, "dark")).toBeNull();
    expect(normalizeTheme({ name: "Shop", logoLight: "data:image/png;base64,AAAA" }).logoLight).toBe("data:image/png;base64,AAAA");
    expect(normalizeTheme({ name: "Shop", logoLight: "nope" }).logoLight).toBeNull();
  });
  test("a logo is a small embedded picture", () => {
    expect(logoProblem("data:image/png;base64,AAAA")).toBeNull();
    expect(logoProblem("https://example.com/logo.png")).toBe("Choose a PNG, JPEG or WebP picture.");
    expect(logoProblem(`data:image/png;base64,${"A".repeat(280_000)}`)).toBe("That picture is too large. Choose a smaller one.");
  });

  test("a damaged saved theme falls back to the built-in look", () => {
    expect(normalizeTheme(null)).toEqual(defaultTheme);
    expect(normalizeTheme({ name: " Shop ", logo: "nope", primaryColor: "red", shadeColor: "#ABCDEF" })).toMatchObject({ name: "Shop", logo: null, primaryColor: null, shadeColor: "#abcdef" });
  });
});
