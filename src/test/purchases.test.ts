import { describe, expect, it } from "vitest";
import { PURCHASE_ATTACHMENT_MAX_BYTES, attachmentMatches, attachmentProblem, materialProblem, purchaseDue, purchasePaymentProblem, purchaseProblem, purchaseTotals, unitPrice, type PurchaseInput } from "@/pos/purchases";

const base: Omit<PurchaseInput, "expectedTotal" | "requestId"> = {
  supplierName: "Al Marai",
  purchaseDate: "2026-12-23",
  discount: 0,
  taxPercent: 15,
  lines: [{ materialId: "m1", unit: "Litre", quantity: 10, amount: 40, taxIncluded: false }],
  payments: [],
};
const boxes = [{ shiftId: "s1", cashierName: "Lena", cash: 30 }];

describe("purchase totals", () => {
  it("works the unit price out from the total amount and the quantity", () => {
    expect(unitPrice(10, 40)).toBe(4);
    expect(unitPrice(3, 10)).toBe(3.3333);
    expect(unitPrice(0, 10)).toBe(0);
  });
  it("adds the tax on top of the lines less the discount", () => {
    expect(purchaseTotals([{ amount: 35, taxIncluded: false }, { amount: 15, taxIncluded: false }], { discount: 10, taxPercent: 15 })).toEqual({ subtotal: 50, discount: 10, tax: 6, total: 46 });
  });
  it("takes the tax out of amounts that already contain it", () => {
    expect(purchaseTotals([{ amount: 115, taxIncluded: true }], { discount: 0, taxPercent: 15 })).toMatchObject({ tax: 15, total: 115 });
  });
  it("adds tax on top only for the lines that do not include it", () => {
    // 115 already holds 15 of tax; 100 gets 15 on top.
    expect(purchaseTotals([{ amount: 115, taxIncluded: true }, { amount: 100, taxIncluded: false }], { discount: 0, taxPercent: 15 })).toEqual({ subtotal: 215, discount: 0, tax: 30, total: 230 });
    // A discount of 20 is shared by amount: 10 off each line of 100.
    expect(purchaseTotals([{ amount: 100, taxIncluded: true }, { amount: 100, taxIncluded: false }], { discount: 20, taxPercent: 15 })).toEqual({ subtotal: 200, discount: 20, tax: 25.24, total: 193.5 });
  });
  it("leaves what is not paid as due to the supplier", () => {
    expect(purchaseDue(46, [{ amount: 20 }, { amount: 6.5 }])).toBe(19.5);
  });
});

describe("what a purchase needs", () => {
  it("needs a supplier, a raw material with its UOM, a quantity and a total amount", () => {
    expect(purchaseProblem({ ...base, supplierName: " " }, boxes)).toMatch(/supplier/);
    expect(purchaseProblem({ ...base, lines: [] }, boxes)).toMatch(/at least one raw material/);
    expect(purchaseProblem({ ...base, lines: [{ materialId: "m1", unit: "", quantity: 1, amount: 4, taxIncluded: false }] }, boxes)).toMatch(/UOM/);
    expect(purchaseProblem({ ...base, lines: [{ materialId: "m1", unit: "Kg", quantity: 0, amount: 4, taxIncluded: false }] }, boxes)).toMatch(/quantity/);
    expect(purchaseProblem({ ...base, lines: [{ materialId: "m1", unit: "Kg", quantity: 2, amount: 0, taxIncluded: false }] }, boxes)).toMatch(/total amount/);
    expect(purchaseProblem(base, boxes)).toBeNull();
  });
  it("needs a name and a UOM for a new raw material", () => {
    expect(materialProblem(" ", "Kg")).toMatch(/name/);
    expect(materialProblem("Milk", "Bucket")).toMatch(/UOM/);
    expect(materialProblem("Milk", "Litre")).toBeNull();
  });
  it("refuses payments above the Net Total", () => {
    expect(purchaseProblem({ ...base, payments: [{ method: "visa", amount: 46.01, reference: "" }] }, boxes)).toMatch(/more than the Net Total/);
    expect(purchaseProblem({ ...base, payments: [{ method: "visa", amount: 46, reference: "" }] }, boxes)).toBeNull();
  });
  it("pays cash only from an open cash box that holds enough", () => {
    expect(purchaseProblem({ ...base, payments: [{ method: "cash", amount: 20, reference: "" }] }, boxes)).toMatch(/Choose the cash box/);
    expect(purchaseProblem({ ...base, payments: [{ method: "cash", amount: 20, reference: "", shiftId: "gone" }] }, boxes)).toMatch(/no longer open/);
    expect(purchaseProblem({ ...base, payments: [{ method: "cash", amount: 30.5, reference: "", shiftId: "s1" }] }, boxes)).toMatch(/holds less/);
    expect(purchaseProblem({ ...base, payments: [{ method: "cash", amount: 30, reference: "", shiftId: "s1" }] }, boxes)).toBeNull();
  });
});

describe("paying a purchase later", () => {
  it("takes a payment only while something is due, and never more than that", () => {
    expect(purchasePaymentProblem(0, { method: "visa", amount: 5, reference: "" }, boxes)).toMatch(/already paid/);
    expect(purchasePaymentProblem(16, { method: "visa", amount: 16.01, reference: "" }, boxes)).toMatch(/more than what is due/);
    expect(purchasePaymentProblem(16, { method: "visa", amount: 10, reference: "" }, boxes)).toBeNull();
    expect(purchasePaymentProblem(40, { method: "cash", amount: 31, reference: "", shiftId: "s1" }, boxes)).toMatch(/holds less/);
    expect(purchasePaymentProblem(40, { method: "cash", amount: 30, reference: "", shiftId: "s1" }, boxes)).toBeNull();
  });
});

describe("a saved purchase", () => {
  it("buys raw materials, leaves the selling items alone, takes the cash from the chosen cash box and is kept once", async () => {
    const { demoApi, DEMO_PASSWORD } = await import("@/integrations/beanz/demo");
    const cashierSession = await demoApi.login("cashier", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(cashierSession))[0]!;
    const branch = (await demoApi.listBranches(cashierSession, company.id))[0]!;
    const shift = await demoApi.openShift(cashierSession, company, branch, 100);
    await expect(demoApi.purchaseCashBoxes(cashierSession, company, branch)).rejects.toMatchObject({ kind: "forbidden" });

    const admin = await demoApi.login("manager", DEMO_PASSWORD);
    const adminCompany = (await demoApi.listCompanies(admin)).find((item) => item.id === company.id)!;
    expect(await demoApi.purchaseCashBoxes(admin, adminCompany, branch)).toEqual([{ shiftId: shift.id, cashierName: shift.cashierName, cash: 100 }]);
    const productsBefore = await demoApi.listProducts(admin, adminCompany, branch);
    const milk = (await demoApi.listRawMaterials(admin, adminCompany, branch)).find((item) => item.name === "Milk")!;
    const napkins = await demoApi.addRawMaterial(admin, adminCompany, branch, { name: "Napkins", unit: "Pack" });
    expect((await demoApi.addRawMaterial(admin, adminCompany, branch, { name: "napkins", unit: "Box" })).id).toBe(napkins.id);
    const input = {
      ...base,
      lines: [{ materialId: milk.id, unit: "Litre", quantity: 10, amount: 30, taxIncluded: false }, { materialId: napkins.id, unit: "Pack", quantity: 4, amount: 10, taxIncluded: false }],
      payments: [{ method: "cash" as const, amount: 30, reference: "", shiftId: shift.id }],
      expectedTotal: 46,
      requestId: "purchase-test-1",
    };
    await expect(demoApi.recordPurchase(admin, adminCompany, branch, { ...input, expectedTotal: 40 })).rejects.toMatchObject({ kind: "purchase_changed" });
    const saved = await demoApi.recordPurchase(admin, adminCompany, branch, input);
    expect(saved).toMatchObject({ purchaseNumber: "PUR-000001", total: 46, paid: 30, tax: 6 });
    expect(saved.lines).toEqual([
      { name: "Milk", quantity: 10, unit: "Litre", unitPrice: 3, total: 30, taxIncluded: false },
      { name: "Napkins", quantity: 4, unit: "Pack", unitPrice: 2.5, total: 10, taxIncluded: false },
    ]);
    expect((await demoApi.recordPurchase(admin, adminCompany, branch, input)).id).toBe(saved.id);
    expect(await demoApi.listPurchases(admin, adminCompany, branch, { from: "2026-12-01", to: "2026-12-31" })).toHaveLength(1);
    expect(await demoApi.listProducts(admin, adminCompany, branch)).toEqual(productsBefore);
    const open = await demoApi.getShift(cashierSession, company, branch);
    expect(open).toMatchObject({ cashPurchases: 30, expectedCash: 70 });
    // 16 is still due: part of it is paid later in cash from the same cash box, once.
    await expect(demoApi.payPurchase(admin, adminCompany, saved.id, { method: "visa", amount: 16.5, reference: "", requestId: "pay-0" })).rejects.toMatchObject({ kind: "purchase_changed" });
    const pay = { method: "cash" as const, amount: 10, reference: "", shiftId: shift.id, requestId: "pay-1" };
    expect(await demoApi.payPurchase(admin, adminCompany, saved.id, pay)).toMatchObject({ paid: 40 });
    expect(await demoApi.payPurchase(admin, adminCompany, saved.id, pay)).toMatchObject({ paid: 40 });
    expect(await demoApi.getShift(cashierSession, company, branch)).toMatchObject({ cashPurchases: 40, expectedCash: 60 });
    expect(await demoApi.payPurchase(admin, adminCompany, saved.id, { method: "bank_transfer", amount: 6, reference: "", requestId: "pay-2" })).toMatchObject({ paid: 46 });
    await expect(demoApi.payPurchase(admin, adminCompany, saved.id, { method: "visa", amount: 1, reference: "", requestId: "pay-3" })).rejects.toMatchObject({ kind: "purchase_changed" });
    await expect(
      demoApi.recordPurchase(admin, adminCompany, branch, { ...input, requestId: "purchase-test-2", lines: [{ materialId: milk.id, unit: "Litre", quantity: 100, amount: 400, taxIncluded: false }], expectedTotal: 460, payments: [{ method: "cash", amount: 60.01, reference: "", shiftId: shift.id }] }),
    ).rejects.toMatchObject({ kind: "cash_box" });
  }, 30_000);
});

describe("attachments of a purchase", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

  it("takes a picture or a PDF of up to 5 MB, and up to 5 files per purchase", () => {
    expect(attachmentProblem({ type: "image/jpeg", size: 200_000 }, 0)).toBeNull();
    expect(attachmentProblem({ type: "application/pdf", size: PURCHASE_ATTACHMENT_MAX_BYTES }, 4)).toBeNull();
    expect(attachmentProblem({ type: "application/pdf", size: PURCHASE_ATTACHMENT_MAX_BYTES + 1 }, 0)).toBe("That file is larger than 5 MB. Choose a smaller one.");
    expect(attachmentProblem({ type: "text/plain", size: 10 }, 0)).toBe("Choose a picture (JPG, PNG or WebP) or a PDF.");
    expect(attachmentProblem({ type: "image/png", size: 0 }, 0)).toBe("That file is empty. Choose another.");
    expect(attachmentProblem({ type: "image/png", size: 10 }, 5)).toBe("A purchase keeps up to 5 attachments. Remove one first.");
  });

  it("refuses a file whose content is not what its type says", () => {
    expect(attachmentMatches("image/jpeg", jpeg)).toBe(true);
    expect(attachmentMatches("application/pdf", pdf)).toBe(true);
    expect(attachmentMatches("application/pdf", jpeg)).toBe(false);
    expect(attachmentMatches("image/png", pdf)).toBe(false);
  });

  it("is kept with the saved purchase and can be removed again", async () => {
    const { demoApi, DEMO_PASSWORD } = await import("@/integrations/beanz/demo");
    const session = await demoApi.login("manager", DEMO_PASSWORD);
    const company = (await demoApi.listCompanies(session))[0]!;
    const branch = (await demoApi.listBranches(session, company.id))[0]!;
    const material = (await demoApi.listRawMaterials(session, company, branch))[0]!;
    const saved = await demoApi.recordPurchase(session, company, branch, {
      ...base,
      lines: [{ materialId: material.id, unit: "Litre", quantity: 10, amount: 40, taxIncluded: false }],
      expectedTotal: 46,
      requestId: crypto.randomUUID(),
    });
    expect(saved.attachments).toEqual([]);
    const bill = new File([jpeg], "bill.jpg", { type: "image/jpeg" });
    const withBill = await demoApi.attachPurchaseFile(session, company, saved.id, bill);
    expect(withBill.attachments.map((file) => [file.name, file.type])).toEqual([["bill.jpg", "image/jpeg"]]);
    await expect(demoApi.attachPurchaseFile(session, company, saved.id, new File([jpeg], "fake.pdf", { type: "application/pdf" }))).rejects.toMatchObject({ kind: "attachment_invalid" });
    const listed = await demoApi.listPurchases(session, company, branch, { from: base.purchaseDate, to: base.purchaseDate });
    expect(listed.find((row) => row.id === saved.id)?.attachments).toHaveLength(1);
    const without = await demoApi.removePurchaseAttachment(session, company, saved.id, withBill.attachments[0]!.id);
    expect(without.attachments).toEqual([]);
  });
});
