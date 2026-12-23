import { expect, test } from "bun:test";

import { bmpBytes, escposBytes, fromBase64, rasterOf, toBase64 } from "./escpos";

// Three dots in a row: black, see-through black, white.
const pixels = Uint8Array.from([0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);

test("dark dots print black; see-through and light dots stay white paper", () => {
  const image = rasterOf(pixels, 3, 1);
  expect(image).toEqual({ width: 8, height: 1, bits: Uint8Array.from([0b10000000]) });
});

test("the logo is sent centred as one picture of dots, and left out when it could not be read", () => {
  const image = rasterOf(pixels, 3, 1);
  const withLogo = [...escposBytes([{ kind: "logo", uri: "x" }], 80, image)];
  expect(withLogo).toEqual([0x1b, 0x40, 0x1b, 0x61, 1, 0x1d, 0x76, 0x30, 0, 1, 0, 1, 0, 0b10000000, 0x0a, 0x1b, 0x61, 0, 0x1b, 0x45, 0, 0x1d, 0x21, 0]);
  expect([...escposBytes([{ kind: "logo", uri: "x" }], 80)]).toEqual([0x1b, 0x40, 0x1b, 0x61, 0, 0x1b, 0x45, 0, 0x1d, 0x21, 0]);
});

test("the built-in printer's picture is a black and white BMP of the same dots", () => {
  const bmp = bmpBytes({ width: 8, height: 2, bits: Uint8Array.from([0xf0, 0x0f]) });
  expect(bmp.length).toBe(62 + 8);
  expect(String.fromCharCode(bmp[0]!, bmp[1]!)).toBe("BM");
  // Rows are kept bottom up, each padded to four bytes.
  expect([...bmp.subarray(62)]).toEqual([0x0f, 0, 0, 0, 0xf0, 0, 0, 0]);
});

test("base64 text turns back into the same bytes", () => {
  for (const bytes of [[1], [1, 2], [1, 2, 3], [0, 255, 128, 7]]) expect([...fromBase64(toBase64(Uint8Array.from(bytes)))]).toEqual(bytes);
});
