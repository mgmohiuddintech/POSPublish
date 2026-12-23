import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaleReceiptDialog } from "@/components/beanz/sale-receipt-dialog";
import { CheckoutDialog } from "@/components/beanz/checkout-dialog";
import { addCashNote } from "@/pos/checkout";
import type { Sale } from "@/integrations/beanz";
import { DEFAULT_SETTINGS, normalizeSettings } from "@/pos/settings";
import { copyPrinting } from "@/pos/printing";
import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";

const mocks = vi.hoisted(() => ({ direct: vi.fn(), preview: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@/pos/print-job", () => ({ sendDirectPrint: mocks.direct, printFailureMessage: (error: Error) => error.message }));
vi.mock("@/pos/printers", () => ({ printTemplatePreview: mocks.preview }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
const sale: Sale = {
  id: "sale1", invoiceNumber: "INV-000001", soldAt: "2026-12-18T15:00:00Z", cashierName: "Cashier",
  customer: { name: "", mobile: "" }, lines: [], itemCount: 0, subtotal: 10, discounts: [],
  discountTotal: 0, tax: 1.5, taxPercent: 15, total: 11.5, payment: null, currency: "SAR",
};
const company = { id: "company", name: "Cafe", code: "C", role: "admin" as const };
const branch = { id: "branch", name: "Branch", code: "B", companyId: company.id };
beforeEach(() => { vi.resetAllMocks(); mocks.direct.mockResolvedValue("POS printer"); });
afterEach(cleanup);

describe("Checkout printing preference", () => {
  it("prints directly once without a popup even if template preview is enabled", async () => {
    const printing = copyPrinting();
    printing.pos.printPreview = true;
    const onClose = vi.fn();
    const props = { sale, company, branch, settings: { ...DEFAULT_SETTINGS, printing, checkoutPrintMode: "direct" as const }, onClose };
    const view = render(<SaleReceiptDialog {...props} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    view.rerender(<SaleReceiptDialog {...props} />);
    expect(mocks.direct).toHaveBeenCalledTimes(1);
    expect(mocks.direct.mock.calls[0]?.[1].printPreview).toBe(false);
    expect(mocks.preview).not.toHaveBeenCalled();
  });
  it("adds the enabled VAT QR to the saved sale sent to every direct-print path", async () => {
    const printing = copyPrinting();
    printing.pos.printQrCode = true;
    const onClose = vi.fn();
    render(<SaleReceiptDialog sale={sale} company={{ ...company, vatRegistrationName: "Registered Seller", vatRegistrationNumber: "300000000000003" }} branch={branch}
      settings={{ ...DEFAULT_SETTINGS, printing, checkoutPrintMode: "direct" }} onClose={onClose} />);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const lines = mocks.direct.mock.calls[0]?.[3] as Array<{ type: string; text?: string }>;
    expect(lines.at(-1)).toMatchObject({ type: "qr" });
    expect(lines.at(-1)?.text).toBeTruthy();
  });
  it("shows the existing slip without automatic browser printing", () => {
    const printing = copyPrinting();
    printing.pos.printPreview = true;
    render(<SaleReceiptDialog sale={sale} company={company} branch={branch}
      settings={{ ...DEFAULT_SETTINGS, printing, checkoutPrintMode: "slip" }} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print receipt" })).toBeEnabled();
    expect(mocks.direct).not.toHaveBeenCalled();
    expect(mocks.preview).not.toHaveBeenCalled();
  });
  it("keeps a failed direct print separate from the saved sale and offers retry", async () => {
    mocks.direct.mockRejectedValue(new Error("Printer offline"));
    const onClose = vi.fn();
    render(<SaleReceiptDialog sale={sale} company={company} branch={branch}
      settings={{ ...DEFAULT_SETTINGS, checkoutPrintMode: "direct" }} onClose={onClose} />);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.error.mock.calls[0]?.[0]).toContain("The sale is saved");
    expect(mocks.error.mock.calls[0]?.[1].action.label).toBe("Retry print");
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    mocks.direct.mockResolvedValue("POS printer");
    await act(async () => { mocks.error.mock.calls[0]?.[1].action.onClick(); });
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("normalizes valid choices and preserves older settings", () => {
    expect(normalizeSettings({ checkoutPrintMode: "direct" }).checkoutPrintMode).toBe("direct");
    expect(normalizeSettings({ checkoutPrintMode: "slip" }).checkoutPrintMode).toBe("slip");
    expect(normalizeSettings({ checkoutPrintMode: "bad" }).checkoutPrintMode).toBeUndefined();
  });
  it("saves the choice independently for each branch", async () => {
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0]!;
    const [branch, other] = await demoApi.listBranches(session, company.id);
    if (!branch || !other) throw new Error("Two branches needed");
    const before = await demoApi.getSettings(session, company, other);
    await demoApi.saveSettings(session, company, branch, { ...DEFAULT_SETTINGS, checkoutPrintMode: "direct", cashNoteButtons: true });
    expect((await demoApi.getSettings(session, company, branch)).checkoutPrintMode).toBe("direct");
    expect((await demoApi.getSettings(session, company, branch)).cashNoteButtons).toBe(true);
    expect(await demoApi.getSettings(session, company, other)).toEqual(before);
  });
});

describe("Amount given note taps", () => {
  it("adds each tapped note to the running amount, not the total", () => {
    expect(addCashNote("", 50)).toBe("50.00");
    expect(addCashNote(addCashNote(addCashNote("", 50), 50), 10)).toBe("110.00");
    expect(addCashNote("0.15", 10)).toBe("10.15");
  });
  it("shows notes only when enabled and keeps amount, change and references", () => {
    const onPay = vi.fn();
    const props = { open: true, total: 100, tax: 0, taxPercent: 0, itemCount: 1, currency: "SAR" as const,
      enabledPaymentMethods: DEFAULT_SETTINGS.enabledPaymentMethods, prepaidBalance: undefined, platforms: [],
      touchKeyboard: false, pending: false, error: null, onCancel: vi.fn(), onPay };
    const view = render(<CheckoutDialog {...props} cashNoteButtons />);
    fireEvent.click(screen.getByRole("button", { name: "Add SAR 50 note" }));
    fireEvent.click(screen.getByRole("button", { name: "Add SAR 50 note" }));
    fireEvent.click(screen.getByRole("button", { name: "Add SAR 10 note" }));
    expect(screen.getByLabelText("Amount given")).toHaveValue("110.00");
    expect(screen.getByTestId("checkout-change")).toHaveTextContent("SAR 10.00");
    fireEvent.click(screen.getByRole("button", { name: "Complete sale" }));
    expect(onPay).toHaveBeenCalledWith({ method: "cash", tendered: 110 });
    fireEvent.click(screen.getByRole("radio", { name: "Mada" }));
    expect(screen.getByLabelText("Mada reference (optional)")).toBeInTheDocument();
    view.rerender(<CheckoutDialog {...props} cashNoteButtons={false} />);
    fireEvent.click(screen.getByRole("radio", { name: "Cash" }));
    expect(screen.queryByRole("group", { name: "Cash note values" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Amount given")).toBeInTheDocument();
  });
});