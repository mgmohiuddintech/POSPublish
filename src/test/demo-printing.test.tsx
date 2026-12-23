import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoOrderPrint } from "@/components/beanz/demo-order-print";
import type { OrderDraft } from "@/integrations/beanz/types";
import { canPrintDemoOrder, demoNativeBlocks, demoOrderLines } from "@/pos/demo-printing";
import { getNativeAssignments, NativePrintError, nativePrintingAvailable, printNativeBlocks } from "@/pos/native-printing";
import { DEFAULT_PRINTING } from "@/pos/printing";
import { printTemplatePreview } from "@/pos/printers";
import { DEFAULT_SETTINGS } from "@/pos/settings";

vi.mock("@/pos/native-printing", async (original) => ({
  ...await original<typeof import("@/pos/native-printing")>(),
  nativePrintingAvailable: vi.fn(() => true),
  getNativeAssignments: vi.fn(),
  printNativeBlocks: vi.fn(),
}));

vi.mock("@/pos/printers", () => ({ printTemplatePreview: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const company = { id: "c1", name: "Lasani Cafe" };
const branch = { id: "b1", companyId: "c1", name: "Malaz Branch" };
const order: OrderDraft = {
  customer: { name: "Sara", mobile: "0501234567", takeaway: true },
  lines: [{ id: "latte", name: "Latte", quantity: 2, unitPrice: 10 }],
  discount: { id: "family", name: "Family and Friends", type: "percent", value: 20 },
};
const pricing = { discount: order.discount };

beforeEach(() => {
  vi.mocked(nativePrintingAvailable).mockReturnValue(true);
  vi.mocked(printTemplatePreview).mockResolvedValue();
  vi.mocked(getNativeAssignments).mockResolvedValue({ pos: { printerId: "tcp:192.168.1.50:9100", printerName: "Till" }, kitchen: null, delivery: null });
  vi.mocked(printNativeBlocks).mockResolvedValue();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("demo-only pre-checkout printing", () => {
  it("allows an order with items only in Demo, never once the live API is connected", () => {
    expect(canPrintDemoOrder(true, order)).toBe(true);
    expect(canPrintDemoOrder(false, order)).toBe(false);
  });

  it("refuses an empty order", () => {
    expect(canPrintDemoOrder(true, { customer: order.customer, lines: [] })).toBe(false);
  });

  it("uses the current quantities, prices and discounts for the printed total", () => {
    const lines = demoOrderLines("pos", DEFAULT_PRINTING.pos, company, branch, order, pricing, "SAR");
    expect(lines).toContainEqual({ type: "columns", cells: ["2 x SAR 10.00", "SAR 20.00"] });
    expect(lines).toContainEqual({ type: "columns", cells: ["Discount", "-SAR 4.00"] });
    // Only the POS receipt carries prices.
    for (const destination of ["kitchen", "delivery"] as const) {
      const unpriced = JSON.stringify(demoOrderLines(destination, DEFAULT_PRINTING[destination], company, branch, order, pricing, "SAR"));
      expect(unpriced).toContain("Qty 2");
      expect(unpriced).not.toContain("SAR");
    }
    expect(lines).toContainEqual({ type: "columns", cells: ["Net Total", "SAR 16.00"], bold: true });
    expect(demoNativeBlocks(lines)).toContainEqual({ type: "row", left: "Net Total", right: "SAR 16.00", bold: true });
  });

  it("direct mode prints the POS receipt once on the cart Print press, with no dialog", async () => {
    const before = structuredClone(order);
    const onClose = vi.fn();
    const view = render(<DemoOrderPrint demo open={false} onClose={onClose} company={company} branch={branch} order={order} pricing={pricing} settings={DEFAULT_SETTINGS} />);
    expect(printNativeBlocks).not.toHaveBeenCalled();
    expect(getNativeAssignments).not.toHaveBeenCalled();
    view.rerender(<DemoOrderPrint demo open onClose={onClose} company={company} branch={branch} order={order} pricing={pricing} settings={DEFAULT_SETTINGS} />);
    await waitFor(() => expect(printNativeBlocks).toHaveBeenCalledTimes(1));
    expect(printNativeBlocks).toHaveBeenCalledWith("pos", DEFAULT_PRINTING.pos, "tcp:192.168.1.50:9100", expect.arrayContaining([{ type: "row", left: "Net Total", right: "SAR 16.00", bold: true }]), company);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Sent to Till.");
    expect(order).toEqual(before);
  });

  it("opens only the print popup when Print preview is enabled", async () => {
    const settings = { ...DEFAULT_SETTINGS, printing: { ...DEFAULT_PRINTING, pos: { ...DEFAULT_PRINTING.pos, printPreview: true } } };
    render(<DemoOrderPrint demo open onClose={() => undefined} company={company} branch={branch} order={order} pricing={pricing} settings={settings} />);
    fireEvent.click(screen.getByRole("button", { name: "Print demo order" }));
    await waitFor(() => expect(printTemplatePreview).toHaveBeenCalledTimes(1));
    expect(printNativeBlocks).not.toHaveBeenCalled();
    expect(getNativeAssignments).not.toHaveBeenCalled();
  });

  it("never falls back to the browser or opens a dialog when direct printing is unavailable", async () => {
    vi.mocked(nativePrintingAvailable).mockReturnValue(false);
    render(<DemoOrderPrint demo open onClose={() => undefined} company={company} branch={branch} order={order} pricing={pricing} settings={DEFAULT_SETTINGS} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Direct printing is not connected")));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(printTemplatePreview).not.toHaveBeenCalled();
    expect(printNativeBlocks).not.toHaveBeenCalled();
  });

  it("never dispatches printing outside Demo", () => {
    render(<DemoOrderPrint demo={false} open onClose={() => undefined} company={company} branch={branch} order={order} pricing={pricing} settings={DEFAULT_SETTINGS} />);
    expect(getNativeAssignments).not.toHaveBeenCalled();
    expect(printNativeBlocks).not.toHaveBeenCalled();
  });

  it("never automatically retries an uncertain print and retains the order", async () => {
    const before = structuredClone(order);
    vi.mocked(printNativeBlocks).mockRejectedValue(new NativePrintError("job_uncertain"));
    render(<DemoOrderPrint demo open onClose={() => undefined} company={company} branch={branch} order={order} pricing={pricing} settings={DEFAULT_SETTINGS} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(printNativeBlocks).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(order).toEqual(before);
  });
});