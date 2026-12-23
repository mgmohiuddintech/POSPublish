import { selectOf } from "./select-of";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrinterSettings } from "@/components/beanz/printer-settings";
import { discoverNativePrinters, NativePrintError, nativePrintMessage, printNativeBlocks, printNativeTemplate } from "@/pos/native-printing";
import { copyPrinting } from "@/pos/printing";

interface Message { requestId: string; type: string; payload: Record<string, unknown> }
const KITCHEN = { id: "tcp:192.168.1.60:9100", name: "Kitchen", connection: "network", address: "192.168.1.60", source: "mdns" };
const sent: Message[] = [];
let assignments: Record<string, unknown>;
let printFailure: string | null;
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function payloadFor(message: Message): unknown {
  if (message.type === "printers.discover") return { printers: [KITCHEN], unsupported: [{ name: "HP LaserJet", address: "192.168.1.20", reason: "ipp_only" }] };
  if (message.type === "printers.assignments.set") {
    const printer = message.payload["printer"] as { id: string; name: string } | null;
    assignments[String(message.payload["template"])] = printer ? { printerId: printer.id, printerName: printer.name, paperWidth: message.payload["paperWidth"] } : null;
  }
  if (message.type.startsWith("printers.assignments")) return { assignments };
  return { delivery: "sent", paperConfirmed: false };
}

function installApp(platform = "android") {
  window.BeanzNative = { bridgeVersion: 1, platform };
  window.ReactNativeWebView = {
    postMessage(raw: string) {
      const message = JSON.parse(raw) as Message;
      sent.push(message);
      const failed = message.type === "printers.print" && printFailure;
      const detail = failed
        ? { version: 1, requestId: message.requestId, ok: false, error: { code: printFailure, message: "x", retryable: false } }
        : { version: 1, requestId: message.requestId, ok: true, payload: payloadFor(message) };
      queueMicrotask(() => window.dispatchEvent(new CustomEvent("beanz-native-response", { detail })));
    },
  };
}

function Editor() {
  const [value, setValue] = useState(copyPrinting);
  return <PrinterSettings value={value} company={{ id: "company", name: "Test Cafe", code: "TEST", role: "admin" }} onChange={setValue} />;
}

beforeEach(() => {
  sent.length = 0;
  assignments = { pos_receipt: null, kitchen_order: null, delivery_note: null };
  printFailure = null;
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14; wv)");
});
afterEach(() => { cleanup(); delete window.BeanzNative; delete window.ReactNativeWebView; fetchMock.mockReset(); vi.restoreAllMocks(); });

describe("printing through a BeanzPOS mobile app", () => {
  it("finds network printers, fixes one to a template and prints straight to it", async () => {
    installApp();
    render(<Editor />);
    await waitFor(() => expect(selectOf("Kitchen Printer")).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Find printers" }));
    await screen.findByText("1 printer found on this network.");
    expect(screen.getByText(/HP LaserJet \(192\.168\.1\.20\)/)).toBeInTheDocument();
    fireEvent.change(selectOf("Kitchen Printer"), { target: { value: KITCHEN.id } });
    await waitFor(() => expect(selectOf("Kitchen Printer")).toHaveValue(KITCHEN.id));
    expect(sent.find((item) => item.type === "printers.assignments.set")?.payload).toEqual({ template: "kitchen_order", printer: { id: KITCHEN.id, name: "Kitchen" }, paperWidth: 80 });
    fireEvent.click(screen.getByRole("button", { name: "Edit Kitchen Order" }));
    expect(screen.queryByRole("button", { name: /Print with/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Test print" }));
    await screen.findByText("Sent to Kitchen.");
    const print = sent.find((item) => item.type === "printers.print");
    expect(print?.payload).toMatchObject({ template: "kitchen_order", printerId: KITCHEN.id, paperWidth: 80 });
    expect((print?.payload["content"] as { blocks: unknown[] }).blocks.length).toBeGreaterThan(5);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("finds, assigns and directly test prints through the same bridge in an iPad app", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)");
    installApp("ios");
    render(<Editor />);
    await screen.findByText(/BeanzPOS iPhone \/ iPad app:/);
    await waitFor(() => expect(selectOf("POS Printer")).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Find printers" }));
    await screen.findByText("1 printer found on this network.");
    fireEvent.change(selectOf("POS Printer"), { target: { value: KITCHEN.id } });
    await waitFor(() => expect(selectOf("POS Printer")).toHaveValue(KITCHEN.id));
    fireEvent.click(screen.getByRole("button", { name: "Edit POS Receipt" }));
    fireEvent.click(screen.getByRole("button", { name: "Test print" }));
    await screen.findByText("Sent to Kitchen.");
    expect(sent.find((item) => item.type === "printers.print")?.payload).toMatchObject({ template: "pos_receipt", printerId: KITCHEN.id, paperWidth: 80 });
    expect(screen.queryByRole("button", { name: /Print with/ })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prints an enabled VAT QR natively without image support and feeds it into view", async () => {
    installApp();
    const profile = { ...copyPrinting().pos, showLogo: false, printQrCode: true, qrCodePlace: "bottom" as const };
    const company = { name: "Test Cafe", vatRegistrationName: "Registered Test Seller", vatRegistrationNumber: "300000000000003" };
    await printNativeTemplate("pos", profile, company, KITCHEN.id);
    const print = sent.find((item) => item.type === "printers.print");
    const blocks = (print?.payload["content"] as { blocks: Array<{ type: string; data?: string }> }).blocks;
    expect(blocks.at(-2)).toMatchObject({ type: "qr", size: 6, align: "center" });
    expect(blocks.at(-2)?.data).not.toMatch(/^data:image/);
    expect(blocks.at(-1)).toEqual({ type: "feed", lines: 2 });
    expect(sent.map((item) => item.type)).toEqual(["printers.print"]);
  });

  it("refuses to silently omit a logo when the app has no image support", async () => {
    installApp("ios");
    await expect(printNativeTemplate("pos", copyPrinting().pos, { name: "Cafe", logoUrl: "https://example.com/logo.png" }, KITCHEN.id)).rejects.toMatchObject({ code: "logo_unsupported" });
    expect(sent.map((item) => item.type)).toEqual(["bridge.info"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the embedded logo before text to an image-capable app", async () => {
    installApp("ios");
    window.BeanzNative = { bridgeVersion: 1, platform: "ios", capabilities: { imageBlocks: true } };
    fetchMock.mockResolvedValue({ ok: true, blob: async () => new Blob(["logo"], { type: "image/png" }) });
    await printNativeTemplate("pos", copyPrinting().pos, { name: "Cafe", logoUrl: "https://example.com/logo.png" }, KITCHEN.id);
    const print = sent.find((item) => item.type === "printers.print");
    expect((print?.payload["content"] as { blocks: unknown[] }).blocks[0]).toEqual({ type: "image", data: "data:image/png;base64,bG9nbw==", align: "center", width: 192 });
    expect(sent.filter((item) => item.type === "printers.print")).toHaveLength(1);
  });

  it("does not send a job if an enabled logo fails to load", async () => {
    installApp();
    window.BeanzNative = { bridgeVersion: 1, capabilities: { imageBlocks: true } };
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await expect(printNativeTemplate("pos", copyPrinting().pos, { name: "Cafe", logoUrl: "https://example.com/logo.png" }, KITCHEN.id)).rejects.toThrow("logo could not be loaded");
    expect(sent).toHaveLength(0);
  });

  it("accepts image support advertised by bridge.info without a capability flag", async () => {
    installApp();
    const original = window.ReactNativeWebView!.postMessage;
    window.ReactNativeWebView!.postMessage = (raw: string) => {
      const message = JSON.parse(raw) as Message;
      if (message.type !== "bridge.info") return original(raw);
      sent.push(message);
      const payload = { blockTypes: ["text", "image", "logo"] };
      queueMicrotask(() => window.dispatchEvent(new CustomEvent("beanz-native-response", { detail: { version: 1, requestId: message.requestId, ok: true, payload } })));
    };
    fetchMock.mockResolvedValue({ ok: true, blob: async () => new Blob(["logo"], { type: "image/webp" }) });
    await printNativeTemplate("pos", copyPrinting().pos, { name: "Cafe", logoUrl: "https://example.com/logo.webp" }, KITCHEN.id);
    expect(sent.map((item) => item.type)).toEqual(["bridge.info", "printers.print"]);
    expect((sent[1]?.payload["content"] as { blocks: unknown[] }).blocks[0]).toEqual({ type: "image", data: "data:image/webp;base64,bG9nbw==", align: "center", width: 192 });
  });

  it("enforces block, image and request limits before printing", async () => {
    installApp();
    window.BeanzNative = { bridgeVersion: 1, capabilities: { imageBlocks: true } };
    const profile = { ...copyPrinting().pos, showLogo: false };
    const image = { type: "image" as const, data: "bG9nbw==", align: "center" as const, width: 192 };
    await expect(printNativeBlocks("pos", profile, KITCHEN.id, Array(301).fill({ type: "divider" as const }))).rejects.toThrow("300 content blocks");
    await expect(printNativeBlocks("pos", profile, KITCHEN.id, Array(6).fill(image))).rejects.toThrow("at most five images");
    await expect(printNativeBlocks("pos", profile, KITCHEN.id, [{ ...image, data: "A".repeat(1_400_000) }])).rejects.toThrow("1 MB or smaller");
    const pair = [{ ...image, data: "A".repeat(1_200_000) }, { ...image, data: "A".repeat(1_200_000) }];
    await expect(printNativeBlocks("pos", profile, KITCHEN.id, pair)).rejects.toThrow("2 MB or smaller");
    expect(sent.filter((item) => item.type === "printers.print")).toHaveLength(0);
  });

  it("is not used in an ordinary browser", async () => {
    await expect(discoverNativePrinters()).rejects.toMatchObject({ code: "not_in_app" });
    render(<Editor />);
    expect(screen.queryByRole("button", { name: "Find printers" })).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it("refuses A4 without sending, and never resends an uncertain print", async () => {
    installApp();
    await expect(printNativeTemplate("delivery", copyPrinting().delivery, { name: "Cafe" }, KITCHEN.id)).rejects.toMatchObject({ code: "unsupported_paper_width" });
    expect(sent).toHaveLength(0);
    printFailure = "job_uncertain";
    await expect(printNativeTemplate("pos", copyPrinting().pos, { name: "Cafe" }, KITCHEN.id)).rejects.toMatchObject({ code: "job_uncertain" });
    expect(sent).toHaveLength(1);
    expect(nativePrintMessage(new NativePrintError("job_uncertain"))).toContain("check the printer");
    expect(nativePrintMessage(new NativePrintError("image_unavailable"))).toContain("could not download an image");
    printFailure = null;
    await printNativeTemplate("pos", copyPrinting().pos, { name: "Cafe" }, KITCHEN.id);
    expect(sent[1]?.requestId).not.toBe(sent[0]?.requestId);
  });

  it("lists a terminal's built-in printer and always prints to it at 80mm", async () => {
    installApp();
    const original = window.ReactNativeWebView!.postMessage;
    window.ReactNativeWebView!.postMessage = (raw: string) => {
      const message = JSON.parse(raw) as Message;
      if (message.type !== "printers.discover") return original(raw);
      sent.push(message);
      const payload = { printers: [{ id: "bt:00:11:22:33:44:55", name: "Built-in printer (InnerPrinter)", connection: "bluetooth", builtIn: true, port: null, paperWidth: 80, source: "builtin" }], builtIn: { state: "bluetooth_off" } };
      queueMicrotask(() => window.dispatchEvent(new CustomEvent("beanz-native-response", { detail: { version: 1, requestId: message.requestId, ok: true, payload } })));
    };
    const found = await discoverNativePrinters();
    expect(found.printers).toEqual([{ id: "bt:00:11:22:33:44:55", name: "Built-in printer (InnerPrinter)", source: "builtin", builtIn: true }]);
    expect(found.builtInProblem).toBe("bluetooth_off");
    await printNativeTemplate("pos", { ...copyPrinting().pos, paperWidth: "58mm", showLogo: false }, { name: "Test Cafe" }, "bt:00:11:22:33:44:55");
    expect(sent.at(-1)).toMatchObject({ type: "printers.print", payload: { printerId: "bt:00:11:22:33:44:55", paperWidth: 80 } });
    expect(nativePrintMessage(new NativePrintError("bluetooth_off"))).toContain("Bluetooth is turned off");
  });
});
