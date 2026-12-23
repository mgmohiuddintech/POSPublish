import { selectOf } from "./select-of";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrinterSettings } from "@/components/beanz/printer-settings";
import { copyPrinting } from "@/pos/printing";

const print = vi.hoisted(() => vi.fn());
vi.mock("@/pos/printers", () => ({ printTemplatePreview: print }));

function Editor() {
  const [value, setValue] = useState(copyPrinting);
  return <PrinterSettings value={value} company={{ id: "company", name: "Test Cafe", code: "TEST", role: "admin" }} onChange={setValue} />;
}
beforeEach(() => { vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows NT 10.0"); });
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.restoreAllMocks(); });

describe("Windows print dialog", () => {
  it.each(["Android 14", "iPhone", "iPad"])("uses browser printing without changing saved assignments on %s", async (agent) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    print.mockResolvedValue(undefined);
    const value = copyPrinting();
    value.pos.printerName = "Saved Windows Printer";
    const change = vi.fn();
    render(<PrinterSettings value={value} company={{ id: "company", name: "Cafe", code: "TEST", role: "admin" }} onChange={change} />);
    expect(selectOf("POS Printer")).toHaveValue("Saved Windows Printer");
    expect(selectOf("POS Printer")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Edit POS Receipt" }));
    fireEvent.click(screen.getByRole("button", { name: "Print with browser window" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(print.mock.calls[0]?.[1]).toBe("80mm");
    expect(change).not.toHaveBeenCalled();
  });

  it.each([
    ["POS Receipt", "80mm"],
    ["Kitchen Order", "80mm"],
    ["Delivery Note", "A4"],
  ])("prints only the selected %s preview with its paper size", async (template, width) => {
    print.mockResolvedValue(undefined);
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: `Edit ${template}` }));
    fireEvent.click(screen.getByRole("button", { name: "Print with Windows window" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const call = print.mock.calls[0];
    if (!call) throw new Error("Missing print call");
    expect(call[0]).toBe(screen.getByLabelText(`${template} preview`));
    expect(call[1]).toBe(width);
  });

  it("preserves template edits if the print window fails", async () => {
    print.mockRejectedValue(new Error("Printing unavailable"));
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Edit POS Receipt" }));
    fireEvent.change(screen.getByLabelText("Heading"), { target: { value: "My Receipt" } });
    fireEvent.click(screen.getByRole("button", { name: "Print with Windows window" }));
    await screen.findByTestId("print-window-error");
    expect(screen.getByLabelText("Heading")).toHaveValue("My Receipt");
    expect(screen.getByRole("button", { name: "Print with Windows window" })).toBeEnabled();
  });
});