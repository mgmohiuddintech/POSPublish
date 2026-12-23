import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CustomerDisplayControl } from "@/components/beanz/customer-display";
import { emptyCart } from "@/pos/cart";
import { nativeDisplayContent } from "@/pos/native-display";

afterEach(() => vi.restoreAllMocks());

describe("customer display window", () => {
  it("keeps quantities and totals live and closes when the workspace leaves", () => {
    const doc = document.implementation.createHTMLDocument();
    const close = vi.fn();
    vi.spyOn(window, "open").mockReturnValue({ document: doc, closed: false, close, focus: vi.fn() } as unknown as Window);
    const props = { company: { id: "c", name: "Cafe" }, branch: { id: "b", companyId: "c", name: "Branch" }, currency: "SAR" as const };
    const { rerender, unmount, getByRole } = render(<CustomerDisplayControl {...props} cart={emptyCart()} />);
    fireEvent.click(getByRole("button", { name: "Customer Display" }));
    const display = within(doc.body);
    expect(display.getByTestId("customer-display-total").textContent).toBe("SAR 0.00");
    rerender(<CustomerDisplayControl {...props} cart={{ ...emptyCart(), lines: [{ id: "tea", name: "Tea", unitPrice: 2.5, quantity: 2 }] }} />);
    expect(display.getByTestId("customer-display-total").textContent).toBe("SAR 5.00");
    rerender(<CustomerDisplayControl {...props} cart={emptyCart()} />);
    expect(display.getByTestId("customer-display-total").textContent).toBe("SAR 0.00");
    unmount();
    expect(close).toHaveBeenCalledOnce();
  });

  it("does not open a display when the browser blocks the popup", () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    const { getByRole, queryByTestId } = render(<CustomerDisplayControl cart={emptyCart()} company={{ id: "c", name: "Cafe" }} branch={{ id: "b", companyId: "c", name: "Branch" }} currency="SAR" />);
    fireEvent.click(getByRole("button", { name: "Customer Display" }));
    expect(getByRole("alert")).toBeInTheDocument();
    expect(queryByTestId("customer-display-total")).toBeNull();
  });

  it("shows the quantity in its own middle column when the setting asks for it", () => {
    const doc = document.implementation.createHTMLDocument();
    vi.spyOn(window, "open").mockReturnValue({ document: doc, closed: false, close: vi.fn(), focus: vi.fn() } as unknown as Window);
    const props = { company: { id: "c", name: "Cafe" }, branch: { id: "b", companyId: "c", name: "Branch" }, currency: "SAR" as const };
    const cart = { ...emptyCart({ mobile: "", name: "", table: "Table 4" }), lines: [{ id: "tea", name: "Tea", unitPrice: 2.5, quantity: 2 }] };
    const { rerender, getByRole } = render(<CustomerDisplayControl {...props} cart={cart} layout="item_qty_price" />);
    fireEvent.click(getByRole("button", { name: "Customer Display" }));
    const display = within(doc.body);
    const cells = (selector: string) => [...doc.body.querySelectorAll(selector)].map((cell) => cell.textContent);
    expect(cells("thead th")).toEqual(["Item", "Qty", "Price"]);
    expect(cells("tbody td")).toEqual(["Tea", "2", "SAR 5.00"]);
    expect(display.getByTestId("customer-display-table").textContent).toContain("Table 4");
    rerender(<CustomerDisplayControl {...props} cart={cart} layout="item_unit_qty_price" />);
    expect(cells("thead th")).toEqual(["Item", "Unit Price", "Qty", "Price"]);
    expect(cells("tbody td")).toEqual(["Tea", "SAR 2.50", "2", "SAR 5.00"]);
    rerender(<CustomerDisplayControl {...props} cart={cart} layout="compact" />);
    expect(doc.body.querySelector("table")).toBeNull();
    expect(doc.body.textContent).toContain("2 × SAR 2.50");
  });
});

describe("customer display inside the BeanzPOS mobile app", () => {
  type Message = { requestId: string; type: string; payload: Record<string, unknown> };
  const sent: Message[] = [];
  let failure: string | null = null;

  function installApp() {
    sent.length = 0;
    window.BeanzNative = { bridgeVersion: 1, platform: "android" };
    window.ReactNativeWebView = {
      postMessage(raw: string) {
        const message = JSON.parse(raw) as Message;
        sent.push(message);
        const detail = failure && message.type === "customerDisplay.update"
          ? { version: 1, requestId: message.requestId, ok: false, error: { code: failure, message: "x", retryable: true } }
          : { version: 1, requestId: message.requestId, ok: true, payload: { showing: true } };
        queueMicrotask(() => window.dispatchEvent(new CustomEvent("beanz-native-response", { detail })));
      },
    };
  }
  afterEach(() => { cleanup(); delete window.BeanzNative; delete window.ReactNativeWebView; failure = null; });
  const props = { company: { id: "c", name: "Cafe" }, branch: { id: "b", companyId: "c", name: "Branch" }, currency: "SAR" as const };
  const updates = () => sent.filter((message) => message.type === "customerDisplay.update");

  it("sends the order to the second screen as it changes, without a popup, and hides it on leaving", async () => {
    installApp();
    const open = vi.spyOn(window, "open");
    const { rerender, unmount } = render(<CustomerDisplayControl {...props} cart={emptyCart()} />);
    await screen.findByRole("status");
    expect(updates()[0]?.payload).toMatchObject({ title: "Cafe", lines: [], total: "SAR 0.00" });
    const discount = { id: "ff", name: "Family and Friends", type: "percent" as const, value: 20 };
    rerender(<CustomerDisplayControl {...props} cart={{ ...emptyCart({ mobile: "", name: "", table: "Table 4" }), discount, lines: [{ id: "tea", name: "Tea", unitPrice: 2.5, quantity: 2 }] }} />);
    await waitFor(() => expect(updates().at(-1)?.payload).toMatchObject({
      lines: [{ label: "Tea", quantity: "2", amount: "SAR 5.00" }], subtotal: "SAR 5.00", discount: "-SAR 1.00", total: "SAR 4.00",
    }));
    expect(String(updates().at(-1)?.payload["message"])).toContain("Table 4");
    expect(open).not.toHaveBeenCalled();
    unmount();
    expect(sent.at(-1)?.type).toBe("customerDisplay.hide");
  });

  it("stays quiet with no second screen until the cashier asks, then explains", async () => {
    failure = "no_secondary_display";
    installApp();
    render(<CustomerDisplayControl {...props} cart={emptyCart()} />);
    await waitFor(() => expect(updates()).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Customer Display" }));
    expect((await screen.findByRole("alert")).textContent).toContain("No second screen is connected");
    expect(updates()).toHaveLength(2);
  });

  it("never sends more rows than the app accepts and keeps the total whole", () => {
    const lines = Array.from({ length: 60 }, (_, index) => ({ id: `p${index}`, name: `Item ${index}`, unitPrice: 1, quantity: 1 }));
    const content = nativeDisplayContent({ ...emptyCart(), lines }, "Cafe", "SAR", {});
    expect(content.lines).toHaveLength(50);
    expect(content.lines[49]).toEqual({ label: "+ 11 more items", quantity: "11", amount: "SAR 11.00" });
    expect(content.total).toBe("SAR 60.00");
  });
});
