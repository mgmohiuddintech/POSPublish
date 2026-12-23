import { expect, test } from "bun:test";

import { DEFAULT_EVERY, everyText, newestFiles, parseAmount, pictureFileName, pictureKey, readEvery, shownPicture, syncDue } from "./pictures";

test("the schedule starts at 12 hours and keeps what the user set", () => {
  expect(DEFAULT_EVERY).toEqual({ amount: 12, unit: "hours" });
  expect(readEvery(null)).toEqual(DEFAULT_EVERY);
  expect(readEvery(JSON.stringify({ amount: 30, unit: "minutes" }))).toEqual({ amount: 30, unit: "minutes" });
  expect(readEvery("{broken")).toEqual(DEFAULT_EVERY);
  expect(everyText({ amount: 1, unit: "hours" })).toBe("1 hour");
  expect(everyText({ amount: 30, unit: "minutes" })).toBe("30 minutes");
});

test("the schedule number is a whole number of at least 1", () => {
  expect(parseAmount("12")).toBe(12);
  expect(parseAmount("0")).toBeNull();
  expect(parseAmount("1.5")).toBeNull();
  expect(parseAmount("")).toBeNull();
});

test("a sync is due when never done, or once the set hours or minutes have passed", () => {
  const hour = 3_600_000;
  expect(syncDue(null, { amount: 12, unit: "hours" }, 0)).toBe(true);
  expect(syncDue(0, { amount: 12, unit: "hours" }, 11 * hour)).toBe(false);
  expect(syncDue(0, { amount: 12, unit: "hours" }, 12 * hour)).toBe(true);
  expect(syncDue(0, { amount: 30, unit: "minutes" }, 29 * 60_000)).toBe(false);
  expect(syncDue(0, { amount: 30, unit: "minutes" }, 30 * 60_000)).toBe(true);
});

test("a picture keeps its name when only the sign-in part of its address changes", () => {
  const a = "https://x.test/storage/v1/object/sign/product-images/c1/latte.png?token=aaa";
  const b = "https://x.test/storage/v1/object/sign/product-images/c1/latte.png?token=bbb";
  expect(pictureKey(a)).toBe(pictureKey(b));
  expect(pictureKey(a)).not.toBe(pictureKey(a.replace("latte", "mocha")));
  expect(pictureFileName(a, 5)).toBe(`${pictureKey(a)}.5.png`);
  expect(pictureFileName("https://x.test/p/photo", 5)).toBe(`${pictureKey("https://x.test/p/photo")}.5.jpg`);
});

test("the newest saved copy of each picture is used and older copies are removed", () => {
  const key = "0123456789abcdef";
  expect(newestFiles([`${key}.5.png`, `${key}.9.png`, `${key}.7.png`, "notes.txt"])).toEqual({ newest: { [key]: `${key}.9.png` }, old: [`${key}.5.png`, `${key}.7.png`] });
});

test("the saved copy is shown when there is one, otherwise the picture on the internet", () => {
  const uri = "https://x.test/p/latte.png?token=1";
  expect(shownPicture({ [pictureKey(uri)]: "file:///pictures/latte.png" }, uri)).toBe("file:///pictures/latte.png");
  expect(shownPicture({}, uri)).toBe(uri);
  expect(shownPicture({}, undefined)).toBeUndefined();
});
