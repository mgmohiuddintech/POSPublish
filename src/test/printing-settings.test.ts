import { describe, expect, it } from "vitest";
import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import { normalizeSettings, DEFAULT_SETTINGS } from "@/pos/settings";
import { copyPrinting, printerWebUrl } from "@/pos/printing";

describe("printer and printout settings", () => {
  it("keeps direct and web choices with independent saved addresses", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0];
    if (!company) throw new Error("Sample company is required");
    const branch = (await demoApi.listBranches(session, company.id))[0];
    if (!branch) throw new Error("Sample branch is required");
    const printing = copyPrinting();
    printing.pos.mode = "direct";
    printing.pos.printPreview = true;
    printing.kitchen.printPreview = false;
    printing.pos.printerName = "Front till";
    printing.kitchen.mode = "web";
    printing.kitchen.printerAddress = "192.168.1.100";
    printing.delivery.mode = "web";
    printing.delivery.printerAddress = "https://printer.example";
    await demoApi.saveSettings(session, company, branch, { ...DEFAULT_SETTINGS, printing });
    const saved = (await demoApi.getSettings(session, company, branch)).printing;
    expect(saved?.pos.mode).toBe("direct");
    expect(saved?.pos.printPreview).toBe(true);
    expect(saved?.kitchen.printPreview).toBe(false);
    expect(saved?.pos.printerName).toBe("Front till");
    expect(saved?.kitchen.mode).toBe("web");
    expect(saved?.kitchen.printerAddress).toBe("192.168.1.100");
    expect(saved?.delivery.printerAddress).toBe("https://printer.example");
  });

  it("opens IP and HTTPS printer pages but rejects unsafe addresses", () => {
    expect(printerWebUrl("192.168.1.100")).toBe("http://192.168.1.100/");
    expect(printerWebUrl("https://printer.example")).toBe("https://printer.example/");
    expect(printerWebUrl("javascript://alert(1)")).toBeNull();
    expect(printerWebUrl("https://user:password@printer.example")).toBeNull();
    expect(printerWebUrl("bad address")).toBeNull();
    expect(printerWebUrl("")).toBeNull();
  });
  it("saves independent POS, Kitchen and Delivery printer assignments", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0];
    if (!company) throw new Error("Sample company is required");
    const [branch, other] = await demoApi.listBranches(session, company.id);
    if (!branch || !other) throw new Error("Two sample branches are required");
    const beforeOther = await demoApi.getSettings(session, company, other);
    const printing = copyPrinting();
    printing.pos.printerName = "Front till";
    printing.kitchen.printerName = "Hot kitchen";
    printing.delivery.printerName = "Dispatch";
    await demoApi.saveSettings(session, company, branch, { ...DEFAULT_SETTINGS, printing });
    printing.pos.printerName = "Changed draft";
    const saved = await demoApi.getSettings(session, company, branch);
    expect(saved.printing?.pos.printerName).toBe("Front till");
    expect(saved.printing?.kitchen.printerName).toBe("Hot kitchen");
    expect(saved.printing?.delivery.printerName).toBe("Dispatch");
    expect(await demoApi.getSettings(session, company, other)).toEqual(beforeOther);
  });

  it("keeps separate POS Receipt, Kitchen Order and Delivery Note templates", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0];
    if (!company) throw new Error("Sample company is required");
    const branch = (await demoApi.listBranches(session, company.id))[0];
    if (!branch) throw new Error("Sample branch is required");
    const printing = copyPrinting();
    printing.pos.heading = "POS Receipt";
    printing.pos.footer = "Thank you";
    printing.kitchen.heading = "Kitchen Order";
    printing.kitchen.showLogo = false;
    printing.delivery.heading = "Delivery Note";
    printing.delivery.paperWidth = "A4";
    await demoApi.saveSettings(session, company, branch, { ...DEFAULT_SETTINGS, printing });
    const saved = await demoApi.getSettings(session, company, branch);
    expect(saved.printing).toEqual(printing);
    if (!saved.printing) throw new Error("Missing print settings");
    saved.printing.pos.footer = "Changed returned object";
    expect((await demoApi.getSettings(session, company, branch)).printing?.pos.footer).toBe("Thank you");
  });
});
describe("print template QR options", () => {
  it("keeps QR printing off by default and uses bottom placement for older settings", () => {
    const printing = normalizeSettings({ printing: { pos: { printQrCode: "yes", qrCodePlace: "middle" } } }).printing;
    expect(printing?.pos.printQrCode).toBe(false);
    expect(printing?.pos.qrCodePlace).toBe("bottom");
  });
  it("saves separate QR switches and positions per template and branch", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0]!;
    const [branch, other] = await demoApi.listBranches(session, company.id);
    if (!branch || !other) throw new Error("Two branches required");
    const otherBefore = await demoApi.getSettings(session, company, other);
    const printing = copyPrinting();
    printing.pos.printQrCode = true;
    printing.pos.qrCodePlace = "top";
    printing.kitchen.printQrCode = false;
    printing.kitchen.qrCodePlace = "bottom";
    printing.delivery.printQrCode = true;
    printing.delivery.qrCodePlace = "bottom";
    await demoApi.saveSettings(session, company, branch, { ...DEFAULT_SETTINGS, printing });
    expect((await demoApi.getSettings(session, company, branch)).printing).toEqual(printing);
    expect(await demoApi.getSettings(session, company, other)).toEqual(otherBefore);
  });
});

describe("customer display ads link", () => {
  it("keeps only a full https address, per branch settings", async () => {
    const { adsLink, normalizeSettings } = await import("@/pos/settings");
    expect(adsLink(" https://digitalads.beanzinnovations.com/d/3890908b ")).toBe(
      "https://digitalads.beanzinnovations.com/d/3890908b",
    );
    expect(adsLink("http://digitalads.beanzinnovations.com/d/3890908b")).toBe("");
    expect(adsLink("javascript:alert(1)")).toBe("");
    expect(adsLink("digitalads.beanzinnovations.com")).toBe("");
    expect(normalizeSettings({ adsUrl: "https://ads.example.com/d/1" }).adsUrl).toBe(
      "https://ads.example.com/d/1",
    );
    // A branch that saved none, or something that is not a link, has no ads.
    expect(normalizeSettings({}).adsUrl).toBeUndefined();
    expect(normalizeSettings({ adsUrl: "not a link" }).adsUrl).toBeUndefined();
  });
});

describe("customer display ads options", () => {
  it("places the ads by size and run, always leaving an open order visible", async () => {
    const { adsPlacement } = await import("@/pos/settings");
    // Nothing chosen: full screen, only while idle.
    expect(adsPlacement(undefined, false)).toBe("full");
    expect(adsPlacement(undefined, true)).toBe("hidden");
    // Half screen, run when idle.
    expect(adsPlacement({ adsSize: "half", adsRun: "idle" }, false)).toBe("half");
    expect(adsPlacement({ adsSize: "half", adsRun: "idle" }, true)).toBe("hidden");
    // Full screen, run always: the ads move to half while an order is open.
    expect(adsPlacement({ adsSize: "full", adsRun: "always" }, false)).toBe("full");
    expect(adsPlacement({ adsSize: "full", adsRun: "always" }, true)).toBe("half");
    expect(adsPlacement({ adsSize: "half", adsRun: "always" }, true)).toBe("half");
  });

  it("keeps only the offered choices when settings are saved", async () => {
    const { normalizeSettings } = await import("@/pos/settings");
    const saved = normalizeSettings({ adsSize: "half", adsRun: "always", adsSide: "right", adsOff: true, adsWaitSeconds: 10, thankYou: true });
    expect(saved).toMatchObject({ adsSize: "half", adsRun: "always", adsSide: "right", adsOff: true, adsWaitSeconds: 10, thankYou: true });
    const usual = normalizeSettings({ adsSize: "huge", adsRun: "never", adsSide: "top", adsOff: "yes", adsWaitSeconds: 7, thankYou: 1 });
    for (const key of ["adsSize", "adsRun", "adsSide", "adsOff", "adsWaitSeconds", "thankYou"] as const) expect(usual[key]).toBeUndefined();
  });

  it("shows the thank-you at least five seconds and the pause as long as the wait", async () => {
    const { afterOrderSeconds } = await import("@/pos/settings");
    expect(afterOrderSeconds("thanks", 0)).toBe(5);
    expect(afterOrderSeconds("thanks", 30)).toBe(30);
    expect(afterOrderSeconds("rest", 10)).toBe(10);
    expect(afterOrderSeconds("rest", 0)).toBe(0);
  });
});

describe("branch appearance", () => {
  it("keeps only light or dark, and a branch without a choice follows the system's theme", async () => {
    const { normalizeSettings, shownTheme } = await import("@/pos/settings");
    expect(normalizeSettings({ appearance: "dark" }).appearance).toBe("dark");
    expect(normalizeSettings({ appearance: "light" }).appearance).toBe("light");
    expect(normalizeSettings({ appearance: "system" }).appearance).toBeUndefined();
    expect(normalizeSettings({ appearance: "blue" }).appearance).toBeUndefined();
    expect(shownTheme("light", "dark")).toBe("dark");
    expect(shownTheme("dark", "light")).toBe("light");
    expect(shownTheme("dark", "system")).toBe("dark");
    expect(shownTheme("light", undefined)).toBe("light");
  });
});

describe("Kitchen and Delivery print switches", () => {
  it("keeps Kitchen and Delivery on until they are switched off, and never switches the POS receipt off", async () => {
    const { printoutOn } = await import("@/pos/printing");
    const usual = normalizeSettings({ printing: {} }).printing;
    expect(printoutOn("kitchen", usual)).toBe(true);
    expect(printoutOn("delivery", usual)).toBe(true);
    expect(printoutOn("kitchen", undefined)).toBe(true);

    const saved = normalizeSettings({ printing: { pos: { enabled: false }, kitchen: { enabled: false }, delivery: { enabled: true } } }).printing;
    expect(printoutOn("pos", saved)).toBe(true);
    expect(saved?.pos.enabled).toBeUndefined();
    expect(printoutOn("kitchen", saved)).toBe(false);
    expect(printoutOn("delivery", saved)).toBe(true);
  });

  it("tells the app which printouts are on", async () => {
    const { phoneSettings } = await import("@/integrations/beanz/phone-api.server");
    const sent = phoneSettings(normalizeSettings({ printing: { delivery: { enabled: false } } })).printing;
    expect([sent.pos.enabled, sent.kitchen.enabled, sent.delivery.enabled]).toEqual([true, true, false]);
  });
});
