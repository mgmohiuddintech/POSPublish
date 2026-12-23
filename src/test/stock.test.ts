import { describe, expect, it } from "vitest";

import { DEMO_PASSWORD, demoApi } from "@/integrations/beanz/demo";
import { canManageStock, parseQuantity, stockInIncrease, stockOutProblem } from "@/pos/stock";

async function peacock(username = "manager") {
  const session = await demoApi.login(username, DEMO_PASSWORD);
  const company = (await demoApi.listCompanies(session)).find((c) => c.name === "Peacock Restaurant")!;
  const branch = (await demoApi.listBranches(session, company.id))[0]!;
  const stockOf = async (name: string) =>
    (await demoApi.listProducts(session, company, branch)).find((p) => p.name === name)!.stock;
  return { session, company, branch, stockOf };
}

describe("stock rules", () => {
  it("stock in adds what the matrix says: 1 Litre of tea adds 30", () => {
    const tea = { productId: "tea", unit: "Litre", stockPerUnit: 30 };
    expect(stockInIncrease(tea, 1)).toBe(30);
    expect(stockInIncrease(tea, 0.5)).toBe(15);
    expect(stockInIncrease(undefined, 1)).toBe(0);
  });

  it("stock out needs a quantity, enough stock and a reason", () => {
    const ok = { quantity: 2, reason: "Wastage", note: "", stock: 5 };
    expect(stockOutProblem(ok)).toBeNull();
    expect(stockOutProblem({ ...ok, reason: "" })).toBe("Choose a reason.");
    expect(stockOutProblem({ ...ok, quantity: null })).toMatch(/whole number/);
    expect(stockOutProblem({ ...ok, quantity: 6 })).toMatch(/Only 5 in stock/);
    expect(stockOutProblem({ ...ok, reason: "Other" })).toBe("Write the reason in the note.");
    expect(parseQuantity("1.5", { whole: true })).toBeNull();
    expect(parseQuantity("0")).toBeNull();
    expect(parseQuantity("1.5")).toBe(1.5);
  });

  it("is open only to company admins", () => {
    expect(canManageStock("admin")).toBe(true);
    expect(canManageStock("manager")).toBe(false);
    expect(canManageStock("cashier")).toBe(false);
    expect(canManageStock(null)).toBe(false);
  });
});

describe("stock transactions", () => {
  it("stock in raises the item's stock and records a transaction", async () => {
    const { session, company, branch, stockOf } = await peacock();
    const before = (await stockOf("Irani Chai"))!;
    const done = await demoApi.stockIn(session, company, branch, { productId: "r-iranichai", quantity: 1 });
    expect(done).toMatchObject({ type: "stock_in", stockChange: 30, stockAfter: before + 30 });
    expect(await stockOf("Irani Chai")).toBe(before + 30);
    expect((await demoApi.listStockTransactions(session, company, branch))[0]).toEqual(done);
  });

  it("stock out lowers the stock with its reason and never goes below zero", async () => {
    const { session, company, branch, stockOf } = await peacock();
    const before = (await stockOf("Hyderabadi Haleem"))!;
    const done = await demoApi.stockOut(session, company, branch, {
      productId: "r-haleem",
      quantity: 3,
      reason: "Wastage",
      note: "",
    });
    expect(done).toMatchObject({ type: "stock_out", stockChange: -3, stockAfter: before - 3, reason: "Wastage" });
    expect(await stockOf("Hyderabadi Haleem")).toBe(before - 3);
    await expect(
      demoApi.stockOut(session, company, branch, { productId: "r-haleem", quantity: 99, reason: "Wastage", note: "" }),
    ).rejects.toMatchObject({ kind: "insufficient_stock" });
    await expect(
      demoApi.stockOut(session, company, branch, { productId: "r-haleem", quantity: 1, reason: " ", note: "" }),
    ).rejects.toMatchObject({ kind: "server" });
    expect(await stockOf("Hyderabadi Haleem")).toBe(before - 3);
  });

  it("refuses cashier stock reads and writes even with a forged company-admin flag", async () => {
    const { session, company, branch } = await peacock("cashier");
    const forged = { ...company, role: "admin" as const };
    await expect(demoApi.stockIn(session, forged, branch, { productId: "r-lassi", quantity: 1 })).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.stockOut(session, forged, branch, { productId: "r-lassi", quantity: 1, reason: "Wastage", note: "" })).rejects.toMatchObject({ kind: "forbidden" });
    await expect(demoApi.listStockTransactions(session, forged, branch)).rejects.toMatchObject({ kind: "forbidden" });
  });
});
