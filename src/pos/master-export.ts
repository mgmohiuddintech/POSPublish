import type { Catalog, ManagedBranch } from "@/integrations/beanz/types";

/** The Master lists that can be saved as an Excel file. Offers are rules, not a list of records. */
export type MasterExportKind = "group" | "item" | "customer" | "discount" | "table" | "platform";
export type MasterCell = string | number;

const yesNo = (value: boolean) => (value ? "Yes" : "No");

/** Every record of one Master list, switched-off ones included, under a heading row. */
export function masterExportRows(kind: MasterExportKind, catalog: Catalog): MasterCell[][] {
  const groupName = (id: string) => catalog.groups.find((group) => group.id === id)?.name ?? "";
  switch (kind) {
    case "group":
      return [
        ["Name", "Arabic name", "Items", "Order", "Active"],
        ...catalog.groups.map((group) => [group.name, group.nameAr ?? "", catalog.items.filter((item) => item.groupId === group.id).length, group.sortOrder, yesNo(group.active)]),
      ];
    case "item":
      return [
        ["Name", "Arabic name", "Variant", "Code", "Group", "Price", "Price includes VAT", "Stock is counted", "Stock", "Stock unit", "Pieces per unit", "Description", "Ingredients", "Order", "Active"],
        ...catalog.items.map((item) => [
          item.variantItem || item.name,
          item.variantItem ? (item.variantItemAr ?? "") : (item.nameAr ?? ""),
          item.variantItem ? (item.variantName ?? "") : "",
          item.code,
          groupName(item.groupId),
          item.price,
          yesNo(item.isIncludeVat),
          yesNo(item.trackStock),
          item.stock ?? "",
          item.stockUnit,
          item.stockPerUnit,
          item.description,
          item.ingredients.join(", "),
          item.sortOrder,
          yesNo(item.active),
        ]),
      ];
    case "customer":
      return [
        ["Name", "Mobile", "Card number", "Discount %", "Membership level", "Loyalty points", "Prepaid balance", "Active"],
        ...catalog.customers.map((customer) => [customer.name, customer.mobile, customer.cardNumber, customer.discountPercent, customer.membershipLevel, customer.loyaltyPoints, customer.prepaidBalance, yesNo(customer.active)]),
      ];
    case "discount":
      return [
        ["Name", "Type", "Value", "Active"],
        ...catalog.discounts.map((discount) => [discount.name, discount.type === "percent" ? "Percent" : "Amount", discount.value, yesNo(discount.active)]),
      ];
    case "table":
      return [["Name", "Order", "Active"], ...catalog.tables.map((table) => [table.name, table.sortOrder, yesNo(table.active)])];
    case "platform":
      return [["Name", "Order", "Active"], ...catalog.platforms.map((platform) => [platform.name, platform.sortOrder, yesNo(platform.active)])];
  }
}

/** The company's branches with how many users are assigned to each. */
export function branchExportRows(branches: ManagedBranch[]): MasterCell[][] {
  return [
    ["Name", "Code", "Address", "Assigned users", "Active"],
    ...branches.map((branch) => [branch.name, branch.code ?? "", branch.address ?? "", branch.userIds.length, yesNo(branch.active)]),
  ];
}

/** A file name from the list and company, safe on every system: `items-lasani-cafe-2026-12-23.xlsx`. */
export function masterExportFilename(list: string, companyName: string, today = new Date()): string {
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return [slug(list), slug(companyName), day].filter(Boolean).join("-") + ".xlsx";
}

/** One sheet with a bold heading row. Text stays text, so a mobile keeps its leading zero and nothing runs as a formula. */
export async function masterWorkbook(sheet: string, rows: MasterCell[][]): Promise<Blob> {
  const { default: writeExcelFile } = await import("write-excel-file/universal-single-thread");
  const widths = (rows[0] ?? []).map((_, column) => Math.min(48, Math.max(12, ...rows.map((row) => String(row[column] ?? "").length + 2))));
  return writeExcelFile(
    [
      {
        sheet,
        columns: widths.map((width) => ({ width })),
        data: rows.map((row, index) =>
          row.map((value) =>
            typeof value === "number"
              ? { type: Number, value }
              : { type: String, value, ...(index === 0 ? { fontWeight: "bold" as const, backgroundColor: "#17324D", color: "#FFFFFF" } : {}) },
          ),
        ),
      },
    ],
    { fontFamily: "Arial", fontSize: 11 },
  ).toBlob();
}
