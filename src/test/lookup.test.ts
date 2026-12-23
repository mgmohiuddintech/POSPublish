import { describe, expect, it } from "vitest";
import { cleanPacks, findItems, isPharmacy, oneFound, packDetails, packExpired, packLabel, packNumber } from "@/pos/lookup";

const items = [
  { name: "ACRETIN 0.025% CREAM 30G", nameAr: "أكرتين كريم", code: "101967", barcode: "101015", internationalCode: "6281276025353", qrCode: "010628512800006210xc014117220318212034744006299" },
  { name: "ALFACORT OINTMENT 15G", code: "101925", barcode: "101013", internationalCode: "6287002982563" },
  { name: "ALFACORT CREAM 15G", code: "101926", barcode: "101013" },
  { name: "AR-NATAL 30TAB", code: "101856", internationalCode: "766961302293" },
];

describe("finding an item by code", () => {
  it("knows a pharmacy by its type of business", () => {
    expect(isPharmacy("Pharmacy")).toBe(true);
    expect(isPharmacy("Restaurant")).toBe(false);
    expect(isPharmacy(undefined)).toBe(false);
  });

  it("finds one item by its code, barcode or international code and adds it at once", () => {
    for (const typed of ["101967", "101015", "6281276025353", " 6281276025353 "]) {
      const found = findItems(items, typed);
      expect(oneFound(found)?.code).toBe("101967");
    }
    // A scanner may send a 12-digit number with a zero in front.
    expect(oneFound(findItems(items, "0766961302293"))?.code).toBe("101856");
  });

  it("finds the product of another pack by the product number inside its QR code", () => {
    expect(packNumber("010628512800006210xc014117220318212034744006299")).toBe("6285128000062");
    const otherPack = "]d2010628512800006217260101" + "\u001d" + "10ZZ99" + "\u001d" + "21999";
    expect(oneFound(findItems(items, otherPack))?.code).toBe("101967");
  });

  it("shows the list instead of adding when a code finds several items", () => {
    const found = findItems(items, "101013");
    expect(found.items.map((item) => item.code)).toEqual(["101925", "101926"]);
    expect(oneFound(found)).toBeNull();
  });

  it("finds by name only as a list to pick from, never added by itself", () => {
    const found = findItems(items, "ar-natal");
    expect(found.items).toHaveLength(1);
    expect(oneFound(found)).toBeNull();
    expect(findItems(items, "").items).toEqual([]);
    expect(findItems(items, "999999").items).toEqual([]);
  });
});

describe("reading a pack's batch and expiry", () => {
  it("reads them from a pack code saved without separators", () => {
    expect(packDetails("010628512800006210xc014117220318212034744006299")).toEqual({ batch: "xc0141", expiry: "2022-03-18" });
  });

  it("reads them from a scanner's code with separators, in any order", () => {
    expect(packDetails("]d201062851280000621726013110ZZ99" + "\u001d" + "21999")).toEqual({ batch: "ZZ99", expiry: "2026-01-31" });
    // Day 00 means the end of the month.
    expect(packDetails("(01)06285128000062(17)270200(10)AB1")).toEqual({ batch: "AB1", expiry: "2027-02-28" });
  });

  it("reads nothing from a plain barcode", () => {
    expect(packDetails("6281276025353")).toBeNull();
    expect(packDetails("0106285128000062")).toBeNull();
  });

  it("knows an expired pack and labels a pack for the order line", () => {
    const pack = { batch: "xc0141", expiry: "2022-03-18" };
    expect(packExpired(pack, "2026-12-22")).toBe(true);
    expect(packExpired(pack, "2022-03-18")).toBe(false);
    expect(packLabel(pack)).toBe("Batch xc0141 · Exp 03/2022");
  });

  it("keeps only well-formed packs, never more than the quantity", () => {
    expect(cleanPacks([{ batch: " A1 ", expiry: "2027-01-01" }, { batch: 5 }, { batch: "B2", expiry: "soon" }, { batch: "C3" }], 2)).toEqual([
      { batch: "A1", expiry: "2027-01-01" },
      { batch: "B2", expiry: "" },
    ]);
    expect(cleanPacks("x", 3)).toEqual([]);
  });
});
