import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PosWorkspace } from "@/components/beanz/pos-workspace";
import { posApi } from "@/integrations/beanz";
import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import { ApiError, type Branch, type Company, type HeldOrder, type OrderDraft, type Session } from "@/integrations/beanz/types";
import { cardSummary, cleanCustomer, customerLabel, emptyCart, hasItems, searchHeldOrders, shouldAskCustomer } from "@/pos/cart";
import { orderTotals } from "@/pos/order";
import { DEFAULT_SETTINGS, clampCardsPerRow } from "@/pos/settings";
import { buildShift } from "@/pos/shifts";
import { cardReadMessage, normalizeCardNumber, readCardNumber } from "@/pos/nfc";
import { CurrentOrderProvider } from "@/session/current-order";

vi.mock("@/session/session-provider", () => ({ useExpireOnSessionError: () => undefined }));

const latteLine = { id: "p-latte", name: "Caffè Latte", quantity: 2, unitPrice: 4.25 };
const cookieLine = { id: "p-cookie", name: "Cookie", quantity: 1, unitPrice: 2.5 };

async function demoPlace(index: number) {
  const session = await demoApi.login("manager", DEMO_PASSWORD);
  const company = (await demoApi.listCompanies(session))[0];
  if (!company) throw new Error("no sample company");
  const branches = await demoApi.listBranches(session, company.id);
  const branch = branches[index];
  if (!branch) throw new Error("no sample branch");
  return { session, company, branch };
}

describe("customer on an order", () => {
  it("shows Walk-in Customer when no name was entered", () => {
    expect(customerLabel({ mobile: "", name: "" })).toBe("Walk-in Customer");
    expect(customerLabel({ mobile: "0501234567", name: "  " })).toBe("Walk-in Customer");
    expect(customerLabel({ mobile: "", name: "Sara" })).toBe("Sara");
  });

  it("accepts only a mobile number, only a name, or neither", () => {
    expect(emptyCart({ mobile: " 0501234567 ", name: "" }).customer).toEqual({ mobile: "0501234567", name: "" });
    expect(emptyCart({ mobile: "", name: " Sara " }).customer).toEqual({ mobile: "", name: "Sara" });
    expect(emptyCart().customer).toEqual({ mobile: "", name: "" });
  });
});

describe("customer details when the first item is added", () => {
  it("asks when the order is empty and has no mobile number", () => {
    expect(shouldAskCustomer(emptyCart(), false)).toBe(true);
    expect(shouldAskCustomer(emptyCart({ mobile: "", name: "Sara" }), false)).toBe(true);
  });

  it("does not ask once an item is on the order, even without a mobile number", () => {
    expect(shouldAskCustomer({ ...emptyCart(), lines: [latteLine] }, false)).toBe(false);
  });

  it("does not ask when a mobile number is already on the order or the cashier already answered", () => {
    expect(shouldAskCustomer(emptyCart({ mobile: "0501234567", name: "" }), false)).toBe(false);
    expect(shouldAskCustomer(emptyCart(), true)).toBe(false);
  });
});

describe("hold order", () => {
  it("is available only when the cart has at least one item", () => {
    expect(hasItems(emptyCart())).toBe(false);
    expect(hasItems({ ...emptyCart(), lines: [latteLine] })).toBe(true);
  });

  it("holds items, quantities, prices and customer details, and resume returns them all", async () => {
    const { session, company, branch } = await demoPlace(0);
    const draft: OrderDraft = { customer: { mobile: "0501234567", name: "Sara" }, lines: [latteLine, cookieLine] };

    const held = await demoApi.holdOrder(session, company, branch, draft);
    expect(held.total).toBe(11);
    expect(held.reference).not.toBe("");
    expect(await demoApi.listHeldOrders(session, company, branch)).toEqual([held]);

    const resumed = await demoApi.resumeHeldOrder(session, company, branch, held.id);
    expect(resumed.customer).toEqual(draft.customer);
    expect(resumed.lines).toEqual(draft.lines);
    expect(await demoApi.listHeldOrders(session, company, branch)).toEqual([]);
    await expect(demoApi.resumeHeldOrder(session, company, branch, held.id)).rejects.toMatchObject({ kind: "not_found" });
  });

  it("lists held orders only for the branch they were held at", async () => {
    const first = await demoPlace(0);
    const second = await demoPlace(1);
    const held = await demoApi.holdOrder(first.session, first.company, first.branch, { ...emptyCart(), lines: [latteLine] });
    expect(await demoApi.listHeldOrders(second.session, second.company, second.branch)).toEqual([]);
    expect(await demoApi.listHeldOrders(first.session, first.company, first.branch)).toEqual([held]);
  });

  it("refuses to hold an empty cart", async () => {
    const { session, company, branch } = await demoPlace(0);
    await expect(demoApi.holdOrder(session, company, branch, emptyCart())).rejects.toBeInstanceOf(ApiError);
  });
});

describe("held order search", () => {
  const orders: HeldOrder[] = [
    { id: "1", reference: "H-0001", customer: { mobile: "050 123 4567", name: "Sara Ali" }, lines: [latteLine], total: 8.5, heldAt: "2026-12-08T10:00:00Z" },
    { id: "2", reference: "H-0002", customer: { mobile: "", name: "" }, lines: [cookieLine], total: 2.5, heldAt: "2026-12-08T10:05:00Z" },
  ];
  const refs = (query: string) => searchHeldOrders(orders, query).map((o) => o.reference);

  it("finds orders by reference, customer name, Walk-in Customer and mobile number", () => {
    expect(refs("")).toEqual(["H-0001", "H-0002"]);
    expect(refs("h-0002")).toEqual(["H-0002"]);
    expect(refs("sara")).toEqual(["H-0001"]);
    expect(refs("walk-in")).toEqual(["H-0002"]);
    expect(refs("0501234")).toEqual(["H-0001"]);
    expect(refs("zzz")).toEqual([]);
  });
});

describe("cashier screen", () => {
  const session: Session = { user: { id: "u1", username: "cashier", displayName: "Cashier" }, credential: null };
  const company: Company = { id: "c1", name: "Test Co" };
  const branch: Branch = { id: "b1", companyId: "c1", name: "Main" };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(posApi, "listProducts").mockResolvedValue([
      {
        id: "p-latte",
        name: "Caffè Latte",
        category: "Hot Coffee",
        price: 4.25,
        imageUrl: "https://images.example/latte.jpg",
        description: "Espresso softened with steamed milk and a thin layer of foam.",
        ingredients: ["Espresso", "Milk", "Milk foam"],
      },
    ]);
    vi.spyOn(posApi, "listHeldOrders").mockResolvedValue([]);
    // An order is taken only inside an open shift.
    vi.spyOn(posApi, "getShift").mockResolvedValue(
      buildShift(
        {
          id: "s1",
          branchId: "b1",
          cashierName: "Cashier",
          status: "open",
          openedAt: "2026-12-21T06:00:00.000Z",
          closedAt: null,
          openingCash: 100,
          countedCash: null,
          note: "",
        },
        [],
      ),
    );
    // These tests tap items directly, so they run on the items-first view.
    vi.spyOn(posApi, "getSettings").mockResolvedValue({ ...DEFAULT_SETTINGS, menuView: "items", taxPercent: 0 });
  });

  function renderScreen() {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <CurrentOrderProvider>
          <PosWorkspace session={session} company={company} branch={branch} />
        </CurrentOrderProvider>
      </QueryClientProvider>,
    );
  }

  it("adds no item and asks for no customer while the shift is not open", async () => {
    vi.spyOn(posApi, "getShift").mockResolvedValue(null);
    renderScreen();
    const order = within(screen.getByRole("complementary", { name: "Order" }));
    // Wait for the shift's answer: the status bar offers to open it.
    await screen.findByRole("button", { name: "Open shift" });

    fireEvent.click(await screen.findByRole("button", { name: "Add Caffè Latte to order" }));
    expect(await screen.findByRole("dialog", { name: "Open shift" })).toBeInTheDocument();
    expect(order.getByText("No items yet")).toBeInTheDocument();
    expect(screen.queryByLabelText(/mobile/i)).not.toBeInTheDocument();
  });

  it("keeps the cart when a hold fails and clears it only after the retry succeeds", async () => {
    const holdOrder = vi
      .spyOn(posApi, "holdOrder")
      .mockRejectedValueOnce(new ApiError("network", "offline"))
      .mockImplementationOnce(async (_s, _c, _b, draft) => ({
        ...draft,
        id: "h1",
        reference: "H-0001",
        total: 4.25,
        heldAt: new Date().toISOString(),
      }));
    renderScreen();

    const order = within(screen.getByRole("complementary", { name: "Order" }));
    expect(order.getByRole("button", { name: "Hold Order" })).toBeDisabled();

    // First item on an empty order with no mobile number: Customer Details comes first.
    fireEvent.click(await screen.findByRole("button", { name: "Add Caffè Latte to order" }));
    expect(order.getByTestId("order-total")).toHaveTextContent("0.00");
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Skip" }));
    expect(order.getByTestId("order-total")).toHaveTextContent("4.25");
    // A second item is added straight away.
    fireEvent.click(within(screen.getByRole("list", { name: "Products" })).getByRole("button", { name: "Add Caffè Latte to order" }));
    expect(order.getByTestId("order-total")).toHaveTextContent("8.50");
    expect(screen.queryByRole("dialog")).toBeNull();
    // Clearing the order empties it, so the next first item asks again.
    fireEvent.click(order.getByRole("button", { name: "Clear" }));
    fireEvent.click(within(screen.getByRole("list", { name: "Products" })).getByRole("button", { name: "Add Caffè Latte to order" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Skip" }));
    fireEvent.click(order.getByRole("button", { name: "Hold Order" }));

    expect(await order.findByRole("alert")).toHaveTextContent("still in your cart");
    expect(order.getByTestId("order-total")).toHaveTextContent("4.25");
    expect(order.getByText("Caffè Latte")).toBeInTheDocument();

    fireEvent.click(order.getByRole("button", { name: "Retry Hold Order" }));
    expect(await order.findByRole("status")).toHaveTextContent("Order H-0001 held.");
    expect(order.getByTestId("order-total")).toHaveTextContent("0.00");
    expect(holdOrder).toHaveBeenCalledTimes(2);
    expect(holdOrder.mock.calls[1]?.[3].lines).toEqual([{ id: "p-latte", name: "Caffè Latte", quantity: 1, unitPrice: 4.25 }]);
  });

  it("keeps the current items when the cashier visits another screen and returns", async () => {
    const client = new QueryClient();
    const harness = (showPos: boolean) => (
      <QueryClientProvider client={client}>
        <CurrentOrderProvider>
          {showPos ? (
            <PosWorkspace session={session} company={company} branch={branch} />
          ) : (
            <main>Settings screen</main>
          )}
        </CurrentOrderProvider>
      </QueryClientProvider>
    );
    const view = render(harness(true));

    fireEvent.click(await screen.findByRole("button", { name: "Add Caffè Latte to order" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Skip" }));
    expect(screen.getByTestId("order-total")).toHaveTextContent("4.25");

    view.rerender(harness(false));
    expect(screen.getByText("Settings screen")).toBeInTheDocument();
    expect(screen.queryByTestId("order-total")).toBeNull();

    view.rerender(harness(true));
    const order = within(await screen.findByRole("complementary", { name: "Order" }));
    expect(order.getByTestId("order-total")).toHaveTextContent("4.25");
    expect(order.getByText("Caffè Latte")).toBeInTheDocument();
    expect(order.getByTestId("order-customer")).toHaveTextContent("Walk-in Customer");
  });

  it("opens an item's large photo and details without adding it to the order", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "View Caffè Latte details" }));

    const details = await screen.findByRole("dialog", { name: "Caffè Latte" });
    expect(within(details).getByRole("img", { name: "Caffè Latte" })).toHaveAttribute("src", "https://images.example/latte.jpg");
    expect(within(details).getByText("Espresso softened with steamed milk and a thin layer of foam.")).toBeInTheDocument();
    expect(within(details).getByRole("list", { name: "Ingredients" })).toHaveTextContent("EspressoMilkMilk foam");
    expect(screen.getByTestId("order-total")).toHaveTextContent("0.00");
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
  });

  it("still opens details for a sold-out item while preventing it from being added", async () => {
    vi.spyOn(posApi, "listProducts").mockResolvedValue([
      {
        id: "p-matcha",
        name: "Matcha Latte",
        category: "Tea & More",
        price: 4.95,
        stock: 0,
        description: "Stone-ground green tea whisked and combined with steamed milk.",
        ingredients: ["Matcha green tea", "Milk", "Water"],
      },
    ]);
    renderScreen();

    expect(await screen.findByRole("button", { name: "Add Matcha Latte to order" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "View Matcha Latte details" }));
    expect(await screen.findByRole("dialog", { name: "Matcha Latte" })).toHaveTextContent("Matcha green tea");
    expect(screen.getByTestId("order-total")).toHaveTextContent("0.00");
  });

  it("lets the cashier open the search keyboard manually when touch typing is off", async () => {
    renderScreen();
    await screen.findByRole("button", { name: "Add Caffè Latte to order" });
    const search = screen.getByRole("searchbox", { name: "Search products" });
    fireEvent.click(search);
    expect(screen.queryByRole("group", { name: "On-screen keyboard" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show search keyboard" }));
    const keyboard = within(screen.getByRole("group", { name: "On-screen keyboard" }));
    fireEvent.click(keyboard.getByRole("button", { name: "l" }));
    fireEvent.click(keyboard.getByRole("button", { name: "a" }));
    expect(search).toHaveValue("la");
    fireEvent.click(keyboard.getByRole("button", { name: "Backspace" }));
    expect(search).toHaveValue("l");
    fireEvent.click(keyboard.getByRole("button", { name: "Done" }));
    fireEvent.click(search);
    expect(screen.queryByRole("group", { name: "On-screen keyboard" })).toBeNull();
    expect(search).toHaveValue("l");
  });
});

describe("customer card tap", () => {
  it("finds the customer a card belongs to, however the card number is written", async () => {
    const { session, company } = await demoPlace(0);
    expect(normalizeCardNumber("04:a2:3b:1c:5d:80")).toBe("04A23B1C5D80");
    expect(await demoApi.findCustomerByCard(session, company, "04:a2:3b:1c:5d:80")).toEqual({
      mobile: "0501234567",
      name: "Sara Ahmed",
      discountPercent: 10,
      card: { membershipLevel: "Gold", loyaltyPoints: 1250, prepaidBalance: 75 },
    });
  });

  it("takes the card's discount off the order and holds it with the order", async () => {
    expect(orderTotals([latteLine, cookieLine], { cardPercent: 10 })).toMatchObject({ subtotal: 11, discount: 1.1, total: 9.9 });
    expect(orderTotals([latteLine, cookieLine])).toMatchObject({ discount: 0, total: 11 });
    expect(cleanCustomer({ mobile: "1", name: "A", discountPercent: 0 })).toEqual({ mobile: "1", name: "A" });
    const { session, company, branch } = await demoPlace(1);
    const customer = await demoApi.findCustomerByCard(session, company, "04A23B1C5D80");
    const held = await demoApi.holdOrder(session, company, branch, { customer, lines: [latteLine, cookieLine], customerDiscountApplied: true });
    expect(await demoApi.holdOrder(session, company, branch, { customer, lines: [latteLine, cookieLine] })).toMatchObject({ total: 11 });
    expect(held).toMatchObject({ total: 9.9, customer: { name: "Sara Ahmed", discountPercent: 10 } });
  });

  it("shows the card's level, points and balance, and only what the card has", () => {
    expect(cardSummary({ membershipLevel: "Gold", loyaltyPoints: 1250, prepaidBalance: 75 }, "SAR")).toEqual([
      "Gold member",
      "1,250 points",
      "Balance SAR 75.00",
    ]);
    expect(cardSummary({ loyaltyPoints: 0 }, "SAR")).toEqual(["0 points"]);
    expect(cardSummary(undefined, "SAR")).toEqual([]);
  });

  it("refuses a card that is not registered", async () => {
    const { session, company } = await demoPlace(0);
    await expect(demoApi.findCustomerByCard(session, company, "FFFF0000")).rejects.toMatchObject({
      kind: "unknown_card",
    });
  });

  it("says where card tap works when the device has no NFC reader", async () => {
    await expect(readCardNumber(new AbortController().signal)).rejects.toMatchObject({ problem: "unsupported" });
    expect(cardReadMessage("unsupported")).toMatch(/Android/);
    expect(cardReadMessage("cancelled")).toBeNull();
  });
});

describe("table and screen settings", () => {
  it("keeps takeaway through hold and resume without a dining table", async () => {
    const customer = cleanCustomer({ mobile: "", name: "", table: "Table 3", takeaway: true });
    expect(customer).toEqual({ mobile: "", name: "", takeaway: true });
    const { session, company, branch } = await demoPlace(0);
    const held = await demoApi.holdOrder(session, company, branch, { customer, lines: [cookieLine] });
    const resumed = await demoApi.resumeHeldOrder(session, company, branch, held.id);
    expect(resumed.customer.takeaway).toBe(true);
    expect(resumed.customer.table).toBeUndefined();
  });

  it("keeps the picked table with the customer details and holds it with the order", async () => {
    expect(cleanCustomer({ mobile: " 0501 ", name: "", table: " Table 3 " })).toEqual({ mobile: "0501", name: "", table: "Table 3" });
    expect(cleanCustomer({ mobile: "", name: "", table: "  " })).toEqual({ mobile: "", name: "" });
    const { session, company, branch } = await demoPlace(0);
    const tables = await demoApi.listTables(session, company, branch);
    expect(tables.length).toBeGreaterThan(0);
    const held = await demoApi.holdOrder(session, company, branch, {
      customer: { mobile: "", name: "", table: tables[0]!.name },
      lines: [{ id: "p-cookie", name: "Cookie", quantity: 1, unitPrice: 2.5 }],
    });
    expect((await demoApi.resumeHeldOrder(session, company, branch, held.id)).customer.table).toBe(tables[0]!.name);
  });

  it("shows between 2 and 6 cards in a row", () => {
    expect(clampCardsPerRow(5)).toBe(5);
    expect(clampCardsPerRow(1)).toBe(2);
    expect(clampCardsPerRow(40)).toBe(6);
    expect(clampCardsPerRow(Number.NaN)).toBe(DEFAULT_SETTINGS.cardsPerRow);
  });
});
