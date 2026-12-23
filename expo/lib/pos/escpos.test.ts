import { describe, expect, test } from "bun:test";

import { blockLines, escposBytes, listedPrinters, networkNeighbours, NO_SETUP, parsePrinterAddress, printerKey, readChoice, readSetup, toBase64, wrap } from "./escpos";
import { columnDots as dotsOf, paperDots as dotsAcross } from "./escpos";

describe("receipt lines for network and Bluetooth printers", () => {
  test("a label and its value share one line, value at the right edge", () => {
    expect(blockLines({ kind: "row", left: "Net Total", right: "SAR 115.00" }, 32)).toEqual(["Net Total             SAR 115.00"]);
  });
  test("a value too long for the line goes below, at the right", () => {
    const lines = blockLines({ kind: "row", left: "Date", right: "19 Dec 2026, 8:07 PM and more text" }, 32);
    expect(lines[0]).toBe("Date");
    expect(lines.every((line) => line.length <= 32)).toBe(true);
  });
  test("an item line is quantity, name and amount, and a long name wraps under the name", () => {
    const lines = blockLines({ kind: "item", quantity: "2", name: "Chicken Hyderabadi Biryani Family", amount: "48.00" }, 32);
    expect(lines[0]).toBe("2  Chicken Hyderabadi      48.00");
    expect(lines[1]).toBe("   Biryani Family");
    expect(blockLines({ kind: "item", quantity: "1", name: "Tea", amount: "2.50" }, 48)[0]).toHaveLength(48);
  });
  test("long words are cut to the paper width", () => {
    expect(wrap("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
  });
  test("the job starts the printer fresh and ends with a feed and a cut", () => {
    const bytes = Array.from(escposBytes([{ kind: "text", text: "Hi", align: "center", bold: true }, { kind: "feed" }], 80));
    expect(bytes.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(bytes).toContain(0x48);
    expect(bytes.join(",")).toContain([0x1b, 0x64, 4, 0x1d, 0x56, 66, 0].join(","));
  });
  test("letters a receipt printer cannot print become a question mark", () => {
    const bytes = Array.from(escposBytes([{ kind: "text", text: "شاي", align: "left" }], 58));
    expect(bytes.filter((byte) => byte === 63)).toHaveLength(3);
  });
  test("base64", () => {
    expect(toBase64(Uint8Array.from([72, 105]))).toBe("SGk=");
    expect(toBase64(Uint8Array.from([72, 105, 33]))).toBe("SGkh");
    expect(toBase64(Uint8Array.from([72]))).toBe("SA==");
  });
});

describe("printer address", () => {
  test("an address without a port uses 9100", () => {
    expect(parsePrinterAddress(" 192.168.1.50 ")).toEqual({ host: "192.168.1.50", port: 9100 });
    expect(parsePrinterAddress("10.0.0.7:9101")).toEqual({ host: "10.0.0.7", port: 9101 });
  });
  test("anything that is not a printer address is refused", () => {
    for (const text of ["", "printer", "192.168.1", "192.168.1.256", "192.168.1.5:0", "192.168.1.5:70000", "http://192.168.1.5"]) {
      expect(parsePrinterAddress(text)).toBeNull();
    }
  });
  test("a saved choice is read back, and a damaged one counts as none", () => {
    expect(readChoice('{"kind":"network","host":"192.168.1.50","port":9100,"paper":58}')).toEqual({ kind: "network", host: "192.168.1.50", port: 9100, paper: 58 });
    expect(readChoice('{"kind":"bluetooth","address":"AA:BB","name":"POS-80"}')).toEqual({ kind: "bluetooth", address: "AA:BB", name: "POS-80", paper: 80 });
    expect(readChoice('{"kind":"network","host":"nope"}')).toBeNull();
    expect(readChoice("{oops")).toBeNull();
    expect(readChoice(null)).toBeNull();
  });
});

describe("a printer for each template", () => {
  const kitchen = { kind: "network", host: "192.168.1.60", port: 9100, paper: 80 } as const;
  test("each template keeps its own printer, and an older single printer becomes the POS Receipt printer", () => {
    const setup = readSetup(JSON.stringify({ found: [kitchen], templates: { kitchen } }), '{"kind":"bluetooth","address":"AA:BB","name":"POS-58","paper":58}');
    expect(setup.templates.kitchen).toEqual(kitchen);
    expect(setup.templates.receipt).toEqual({ kind: "bluetooth", address: "AA:BB", name: "POS-58", paper: 58 });
    expect(setup.templates.delivery).toEqual({ kind: "none" });
    expect(readSetup("{oops").templates.receipt).toEqual({ kind: "none" });
  });
  test("the dropdown lists each printer once, including one picked earlier that was not found this time", () => {
    const setup = { found: [kitchen], added: [kitchen], templates: { ...NO_SETUP.templates, kitchen, receipt: { kind: "bluetooth", address: "AA:BB", name: "POS-58", paper: 58 } as const } };
    expect(listedPrinters(setup, true).map(printerKey)).toEqual(["builtin", "network:192.168.1.60:9100", "bluetooth:AA:BB"]);
    expect(listedPrinters(setup, false).map(printerKey)).toEqual(["network:192.168.1.60:9100", "bluetooth:AA:BB"]);
  });
  test("only the device's own shop network is searched, without the device itself", () => {
    const hosts = networkNeighbours("192.168.1.20");
    expect(hosts).toHaveLength(253);
    expect(hosts).toContain("192.168.1.50");
    expect(hosts).not.toContain("192.168.1.20");
    expect(networkNeighbours("8.8.8.8")).toEqual([]);
    expect(networkNeighbours("0.0.0.0")).toEqual([]);
  });
});

test("a QR code is centred, loaded with its text and printed, and an empty line prints as one line feed", () => {
  const bytes = Array.from(escposBytes([{ kind: "qr", data: "ABC" }, { kind: "space" }], 80)).join(",");
  expect(bytes).toContain([0x1d, 0x28, 0x6b, 6, 0, 0x31, 0x50, 0x30, 65, 66, 67].join(","));
  expect(bytes).toContain([0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30].join(","));
  expect(blockLines({ kind: "space" }, 32)).toEqual([""]);
});

test("a built-in printer's two columns always fill the paper, so a name never prints one letter per line", () => {
  for (const paper of [58, 80] as const) {
    for (const share of [0.14, 0.4, 0.62]) {
      const [left, right] = dotsOf(paper, share);
      expect(left + right).toBe(dotsAcross(paper));
      expect(Math.min(left, right)).toBeGreaterThan(50);
    }
  }
  expect(dotsOf(80, 0.62)).toEqual([357, 219]);
});

test("a line with Arabic prints as its picture of dots, never as question marks; an English line prints as letters", () => {
  const { pictureLine } = require("./escpos") as typeof import("./escpos");
  expect(pictureLine({ kind: "row", left: "Total", right: "10.00" })).toBeNull();
  expect(pictureLine({ kind: "row", left: "Total / الإجمالي", right: "10.00", bold: true })).toEqual({ left: "Total / الإجمالي", right: "10.00", center: false, bold: true, size: 24 });
  const picture = { width: 8, height: 2, bits: Uint8Array.from([0xaa, 0x55]) };
  const bytes = Array.from(escposBytes([{ kind: "text", text: "شاي", align: "left" }], 80, null, new Map([[0, picture]])));
  expect(bytes).not.toContain(63);
  const at = bytes.findIndex((byte, index) => byte === 0x1d && bytes[index + 1] === 0x76 && bytes[index + 2] === 0x30);
  expect(bytes.slice(at, at + 10)).toEqual([0x1d, 0x76, 0x30, 0, 1, 0, 2, 0, 0xaa, 0x55]);
});

describe("Kitchen and Delivery print switches", () => {
  test("a printout switched off is not in use; the receipt always is", async () => {
    const { templateOn } = await import("./escpos");
    const printing = { kitchen: { enabled: false }, delivery: { enabled: true } };
    expect(templateOn("receipt", printing)).toBe(true);
    expect(templateOn("kitchen", printing)).toBe(false);
    expect(templateOn("delivery", printing)).toBe(true);
  });
});
