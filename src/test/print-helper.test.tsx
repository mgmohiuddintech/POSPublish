import { selectOf } from "./select-of";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrinterSettings } from "@/components/beanz/printer-settings";
import { buildTemplateJob, detectPrintDevice, listDevicePrinters, printDirect, PrintHelperError, printHelperMessage } from "@/pos/print-helper";
import { copyPrinting } from "@/pos/printing";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const PRINTERS = { printers: [
  { name: "EPSON TM-T20", isDefault: true, isNetwork: false },
  { name: "Kitchen LAN", isDefault: false, isNetwork: true },
] };

function Editor() {
  const [value, setValue] = useState(copyPrinting);
  return <PrinterSettings value={value} company={{ id: "company", name: "Test Cafe", code: "TEST", role: "admin" }} onChange={setValue} />;
}
beforeEach(() => { vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows NT 10.0"); });
afterEach(() => { cleanup(); fetchMock.mockReset(); vi.restoreAllMocks(); });

describe("printer helper", () => {
  it.each([
    ["Mozilla/5.0 (Linux; Android 14)", 5, "android"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", 5, "ios"],
    ["Mozilla/5.0 (iPad; CPU OS 18_0)", 5, "ios"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 5, "ios"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 0, "other"],
    ["Mozilla/5.0 (Windows NT 10.0)", 10, "windows"],
  ])("identifies printer support for %s", (agent, touch, expected) => {
    expect(detectPrintDevice(agent, touch)).toBe(expected);
  });

  it.each(["Android 14", "iPhone", "iPad"])("never requests the Windows helper on %s", async (agent) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    await expect(listDevicePrinters()).rejects.toMatchObject({ problem: "unsupported_device" });
    await expect(printDirect(buildTemplateJob("pos", { ...copyPrinting().pos, printerName: "Saved" }, { name: "Cafe" }))).rejects.toMatchObject({ problem: "unsupported_device" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists the device's local and network printers", async () => {
    fetchMock.mockResolvedValue(json(PRINTERS));
    expect(await listDevicePrinters()).toEqual(PRINTERS.printers);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:17817/printers");
  });

  it("tells a helper that is not running apart from a refused address and a missing printer", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(listDevicePrinters()).rejects.toMatchObject({ problem: "not_running" });
    fetchMock.mockResolvedValueOnce(json({ error: {} }, 403));
    await expect(listDevicePrinters()).rejects.toMatchObject({ problem: "site_not_allowed" });
    fetchMock.mockResolvedValueOnce(json({ error: {} }, 404));
    const job = buildTemplateJob("pos", { ...copyPrinting().pos, printerName: "Gone" }, { name: "Test Cafe" });
    await expect(printDirect(job)).rejects.toMatchObject({ problem: "printer_not_found" });
    expect(printHelperMessage(new PrintHelperError("not_running"))).toContain("not running");
  });

  it("never sends a print without a fixed printer", async () => {
    const job = buildTemplateJob("kitchen", copyPrinting().kitchen, { name: "Test Cafe" });
    await expect(printDirect(job)).rejects.toMatchObject({ problem: "printer_not_found" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows found printers in each dropdown and prints a template straight to its chosen printer", async () => {
    fetchMock.mockResolvedValueOnce(json(PRINTERS));
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Find printers" }));
    await screen.findByText("2 printers found on this device.");
    for (const label of ["POS Printer", "Kitchen Printer", "Delivery Printer"]) {
      const options = Array.from(selectOf(label).options).map((option) => option.value);
      expect(options).toEqual(["", "EPSON TM-T20", "Kitchen LAN"]);
    }
    fireEvent.change(selectOf("Kitchen Printer"), { target: { value: "Kitchen LAN" } });
    fireEvent.click(screen.getByRole("button", { name: "Edit Kitchen Order" }));
    fetchMock.mockResolvedValueOnce(json({ ok: true }));
    fireEvent.click(screen.getByRole("button", { name: "Test print" }));
    await screen.findByText("Sent to Kitchen LAN.");
    const call = fetchMock.mock.calls[1];
    expect(call?.[0]).toBe("http://localhost:17817/print");
    const sent: unknown = JSON.parse(String((call?.[1] as RequestInit).body));
    expect(sent).toMatchObject({ printer: "Kitchen LAN", paperWidth: "80mm", title: "Kitchen Order" });
  });

  it("keeps a saved printer and explains when the helper is not running", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Find printers" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not running");
    await waitFor(() => expect(screen.getByRole("button", { name: "Find printers" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Edit POS Receipt" }));
    expect(screen.getByRole("button", { name: "Test print" })).toBeDisabled();
  });
});
