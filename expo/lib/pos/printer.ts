// The printers this device prints on, one for each printout (POS Receipt, Kitchen, Delivery): an iMin till's own
// printer, a printer on the Wi-Fi or wired network, or a paired Bluetooth printer. The choices are kept on the device, and the screens say so when there is no printer
// instead of pretending to print.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo";
import type * as NetworkModule from "expo-network";
import { useSyncExternalStore } from "react";
import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import type * as BluetoothModule from "react-native-bluetooth-classic";
import type * as IminModule from "react-native-printer-imin";

import type * as TcpModule from "react-native-tcp-socket";

import {
  bmpBytes,
  columnDots,
  DEFAULT_PORT,
  escposBytes,
  logoDots,
  paperDots,
  pictureLine,
  networkNeighbours,
  NO_SETUP,
  parsePrinterAddress,
  printerKey,
  readSetup,
  TEMPLATES,
  toBase64,
  type ListedPrinter,
  type Paper,
  type PrintImage,
  type PrinterChoice,
  type PrinterSetup,
  type Template,
} from "./escpos";
import { logoImage } from "./logo";
import type { PrintBlock } from "./receipt";
import { textPictures } from "./slip-text";

type Result = { ok: true } | { ok: false; problem: string };
type Imin = (typeof IminModule)["default"];

const device = Platform.OS === "android" ? (Platform.constants as { Brand?: string; Manufacturer?: string }) : null;
/** True on an iMin till. Decided from the device's maker, so the printer's software is never touched elsewhere. */
const isImin = /imin/i.test(`${device?.Brand ?? ""} ${device?.Manufacturer ?? ""}`);

// Loaded on first use, on an iMin till only: the printer software starts the printer as soon as it is read, and its
// own import throws in a build that does not carry it.
let loaded: Imin | null | undefined;
function imin(): Imin | null {
  if (loaded !== undefined) return loaded;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on an iMin till only; see above
  loaded = isImin && NativeModules.PrinterImin ? (require("react-native-printer-imin") as typeof IminModule).default : null;
  return loaded;
}

const WAIT = 8000;
/** A printer that never answers must not leave the cashier waiting. */
function soon<T>(work: Promise<T>, wait = WAIT): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), wait);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (problem: unknown) => {
        clearTimeout(timer);
        reject(problem instanceof Error ? problem : new Error(String(problem)));
      },
    );
  });
}

const STATUS: Record<string, string> = {
  "1": "The printer is not connected or is switched off.",
  "3": "The printer door is open.",
  "4": "The printer's cutter is stuck.",
  "5": "The printer is too hot. Wait a moment and try again.",
  "7": "The printer is out of paper.",
};
const NO_PRINTER = "This device has no iMin built-in printer.";
const NOT_IN_BUILD = "This copy of the app does not have the printer software yet. Install the newest build.";
const NO_ARABIC = "This copy of the app cannot print Arabic on this printer yet. Install the newest build.";
const NOT_IN_BROWSER = "The preview in a browser cannot reach printers. Use the app installed on the Android device.";
/** Why a network printer cannot be reached from this copy of the app. */
const noNetwork = () => (Platform.OS === "web" ? NOT_IN_BROWSER : NOT_IN_BUILD);

const FONT = 26;
const LARGE = 34;
const LEFT = 0;
const CENTER = 1;
const RIGHT = 2;
const NORMAL = 0;
const BOLD = 1;

let started: Promise<unknown> | null = null;

/**
 * One centred line on the till's own printer. It goes as a single column as wide as the paper, because that call
 * carries its own centring; the printer's "centre the next text" setting is put back to the left before the text
 * is on paper, which printed headings and footers at the left.
 */
async function centred(p: Imin, text: string, paper: Paper, size: number, bold: boolean) {
  if (bold) await soon(p.setTextStyle(BOLD));
  await soon(p.printColumnsText([{ text, width: paperDots(paper), align: CENTER, fontSize: size }]));
  if (bold) await soon(p.setTextStyle(NORMAL));
}

async function send(p: Imin, block: Exclude<PrintBlock, { kind: "logo" }>, paper: Paper) {
  // The printer ends every text by itself, so no line end is added here: one more would leave an empty line
  // after each line of the receipt.
  if (block.kind === "text") {
    const size = block.large ? LARGE : FONT;
    for (const line of block.text.split(/\r?\n/)) {
      if (block.align === "center") await centred(p, line, paper, size, Boolean(block.bold));
      else await soon(p.printText(line, { fontSize: size, fontStyle: block.bold ? BOLD : NORMAL }));
    }
  } else if (block.kind === "rule") {
    await centred(p, "-".repeat(paper === 58 ? 24 : 32), paper, FONT, false);
  } else if (block.kind === "space") {
    await soon(p.printText("", { fontSize: FONT, fontStyle: NORMAL }));
  } else if (block.kind === "qr") {
    // 49 is the printer's code for medium error correction.
    await soon(p.printQrCode(block.data, { qrSize: 6, align: CENTER, errorCorrectionLevel: 49 }));
  } else if (block.kind === "feed") {
    await soon(p.printAndFeedPaper(100));
    // Tills without a cutter refuse the cut; the paper is torn by hand there.
    await soon(p.partialCut()).catch(() => undefined);
  } else {
    if (block.kind === "row" && block.bold) await soon(p.setTextStyle(BOLD));
    // Column widths are given in the paper's own dots and always fill it: a width of a few dots would print a
    // name one letter per line.
    const [first, second] = block.kind === "item" ? columnDots(paper, 0.14) : columnDots(paper, block.right.length > 14 ? 0.4 : 0.62);
    await soon(
      p.printColumnsText(
        block.kind === "item"
          ? [
              { text: block.quantity, width: first, align: LEFT, fontSize: FONT },
              { text: block.amount ? `${block.name}  ${block.amount}` : block.name, width: second, align: LEFT, fontSize: FONT },
            ]
          : [
              { text: block.left, width: first, align: LEFT, fontSize: FONT },
              { text: block.right, width: second, align: RIGHT, fontSize: FONT },
            ],
      ),
    );
    if (block.kind === "row" && block.bold) await soon(p.setTextStyle(NORMAL));
  }
}

// The network and Bluetooth printer software is read on first use and only in a build that carries it; reading it
// elsewhere (Quick view, an older build) throws.
type Tcp = (typeof TcpModule)["default"];
type Bluetooth = (typeof BluetoothModule)["default"];
let tcpLoaded: Tcp | null | undefined;
function tcp(): Tcp | null {
  if (tcpLoaded !== undefined) return tcpLoaded;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- only in a build that carries it; see above
    tcpLoaded = NativeModules.TcpSockets ? (require("react-native-tcp-socket") as typeof TcpModule).default : null;
  } catch {
    tcpLoaded = null;
  }
  return tcpLoaded;
}
let bluetoothLoaded: Bluetooth | null | undefined;
function bluetooth(): Bluetooth | null {
  if (bluetoothLoaded !== undefined) return bluetoothLoaded;
  try {
    bluetoothLoaded =
      Platform.OS === "android" && NativeModules.RNBluetoothClassic
        ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- only in a build that carries it; see above
          (require("react-native-bluetooth-classic") as typeof BluetoothModule).default
        : null;
  } catch {
    bluetoothLoaded = null;
  }
  return bluetoothLoaded;
}

/** The paper a chosen printer prints on; a till's own printer is 80 mm unless set otherwise. */
const paperOf = (picked: Exclude<PrinterChoice, { kind: "none" }>): Paper => picked.paper ?? 80;

const NO_CHOICE = "No printer is chosen for this printout. Choose one in Settings, under Printers.";
const BLUETOOTH_ANDROID_ONLY = "Bluetooth printers work in the Android app only.";
const BLUETOOTH_OFF = "Bluetooth is switched off. Switch it on and try again.";
const BLUETOOTH_REFUSED = "The app is not allowed to use Bluetooth devices. Allow Nearby devices for BeanzPOS in the device's settings.";

/** Sends the whole job to a network printer and reports only once the printer has taken every byte. */
function sendOverNetwork(net: Tcp, host: string, port: number, bytes: Uint8Array | null): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let done = false;
    const socket = net.createConnection({ host, port }, () => {
      if (!bytes) return finish();
      socket.write(bytes, undefined, (problem) => finish(problem ?? undefined));
    });
    const timer = setTimeout(() => finish(new Error("timeout")), WAIT);
    function finish(problem?: Error) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      if (problem) reject(problem);
      else resolve();
    }
    socket.on("error", (problem) => finish(problem instanceof Error ? problem : new Error("network")));
  });
}

/** Android asks the person before an app may talk to Bluetooth devices (Android 12 and newer). */
async function bluetoothAllowed(): Promise<boolean> {
  if (Platform.OS !== "android" || Number(Platform.Version) < 31) return true;
  const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
  if (!permission) return true;
  if (await PermissionsAndroid.check(permission)) return true;
  return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}

/** Why Bluetooth cannot be used right now, or an empty text when it can. */
async function bluetoothProblem(): Promise<string> {
  if (Platform.OS !== "android") return BLUETOOTH_ANDROID_ONLY;
  const bt = bluetooth();
  if (!bt) return NOT_IN_BUILD;
  try {
    if (!(await bluetoothAllowed())) return BLUETOOTH_REFUSED;
    return (await soon(bt.isBluetoothEnabled())) ? "" : BLUETOOTH_OFF;
  } catch {
    return "Bluetooth did not answer. Try again.";
  }
}

// Printers take a long job in small pieces; one large piece can overflow a Bluetooth printer's memory.
const PIECE = 512;
async function sendOverBluetooth(bt: Bluetooth, address: string, bytes: Uint8Array) {
  if (!(await soon(bt.isDeviceConnected(address)))) await soon(bt.connectToDevice(address, {}), 15000);
  try {
    for (let at = 0; at < bytes.length; at += PIECE) {
      await soon(bt.writeToDevice(address, toBase64(bytes.subarray(at, at + PIECE)), "base64"));
    }
  } finally {
    // Let go of the printer so another till can use it.
    await soon(bt.disconnectFromDevice(address)).catch(() => undefined);
  }
}

// Finding printers on the network needs the device's own address; that software is read only where it is present.
type Network = typeof NetworkModule;
let networkLoaded: Network | null | undefined;
function network(): Network | null {
  if (networkLoaded !== undefined) return networkLoaded;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- only in a build that carries it; see above
    networkLoaded = requireOptionalNativeModule("ExpoNetwork") ? (require("expo-network") as typeof NetworkModule) : null;
  } catch {
    networkLoaded = null;
  }
  return networkLoaded;
}

// Wi-Fi printers that have been idle can take over a second to answer, so each address gets a patient knock.
const KNOCK = 1500;
const AT_ONCE = 48;
/** True when something at the address takes a connection on the receipt printers' port. */
function answers(net: Tcp, host: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (found: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        socket.destroy();
      } catch {
        // Already closed.
      }
      resolve(found);
    };
    const timer = setTimeout(() => finish(false), KNOCK + 300);
    const socket = net.createConnection({ host, port: DEFAULT_PORT, connectTimeout: KNOCK }, () => finish(true));
    socket.on("error", () => finish(false));
  });
}

/** Knocks on every other address of the device's network, a few at a time, and returns the ones that answer. */
async function searchNetwork(net: Tcp, hosts: string[]): Promise<string[]> {
  const found: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < hosts.length) {
      const host = hosts[next++];
      if (host && (await answers(net, host).catch(() => false))) found.push(host);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return found.sort((a, b) => Number(a.split(".")[3]) - Number(b.split(".")[3]));
}

// The setup is read once when the app starts and kept in memory for the screens.
const SETUP_KEY = "beanzpos.printer.setup";
/** The single printer an earlier copy of the app kept; it becomes the POS Receipt printer. */
const EARLIER_KEY = "beanzpos.printer.choice";
let setup: PrinterSetup = isImin ? { ...NO_SETUP, templates: { ...NO_SETUP.templates, receipt: { kind: "builtin" } } } : NO_SETUP;
const watchers = new Set<() => void>();
const ready = Promise.all([AsyncStorage.getItem(SETUP_KEY).catch(() => null), AsyncStorage.getItem(EARLIER_KEY).catch(() => null)]).then(([saved, earlier]) => {
  if (!saved && !earlier) return;
  const kept = readSetup(saved, earlier);
  // A built-in printer picked on another kind of device means nothing here.
  for (const { id } of TEMPLATES) if (kept.templates[id].kind === "builtin" && !isImin) kept.templates[id] = { kind: "none" };
  setup = kept;
  watchers.forEach((watcher) => watcher());
});
async function keep(next: PrinterSetup): Promise<void> {
  await AsyncStorage.setItem(SETUP_KEY, JSON.stringify(next));
  setup = next;
  watchers.forEach((watcher) => watcher());
}

/** The printers of this device and the printer of each template, for a screen; it updates when they change. */
export function usePrinterSetup(): PrinterSetup {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    () => setup,
    () => setup,
  );
}

/** The name staff see for a printer. */
export function printerName(picked: PrinterChoice): string {
  if (picked.kind === "builtin") return "Built-in printer";
  if (picked.kind === "network") return `Network ${picked.host}${picked.port === DEFAULT_PORT ? "" : `:${picked.port}`}`;
  if (picked.kind === "bluetooth") return `Bluetooth ${picked.name}`;
  return "No printer";
}

async function problemOf(picked: PrinterChoice): Promise<string> {
  if (picked.kind === "none") return NO_CHOICE;
  if (picked.kind === "network") {
    const net = tcp();
    if (!net) return noNetwork();
    try {
      await sendOverNetwork(net, picked.host, picked.port, null);
      return "";
    } catch {
      return `The printer at ${picked.host} did not answer. Check that it is on and on the same network as this device.`;
    }
  }
  if (picked.kind === "bluetooth") return bluetoothProblem();
  if (!isImin) return NO_PRINTER;
  const p = imin();
  if (!p) return NOT_IN_BUILD;
  try {
    started ??= soon(p.initPrinter());
    await started;
    const status = await soon(p.getPrinterStatus());
    return STATUS[String(status.code)] ?? "";
  } catch {
    started = null;
    return "The printer did not answer. Check it and try again.";
  }
}

export const printer = {
  /** True on an iMin till, the only device with a built-in printer the app can use. */
  hasBuiltIn: isImin,
  /** Resolves once the saved setup has been read. */
  ready,
  /** The printer a template prints on. */
  choice: (template: Template) => setup.templates[template],
  /** Sets the printer of one template and keeps it on this device. */
  assign(template: Template, next: PrinterChoice): Promise<void> {
    return keep({ ...setup, templates: { ...setup.templates, [template]: next } });
  },
  /**
   * Looks for printers: the till's own, the paired Bluetooth devices, and whatever answers as a receipt printer on
   * the device's network. `notes` say, in plain words, what could not be searched.
   */
  async find(): Promise<{ count: number; notes: string[] }> {
    await ready;
    const found: ListedPrinter[] = [];
    const notes: string[] = [];
    if (Platform.OS === "android") {
      const problem = await bluetoothProblem();
      if (problem) notes.push(`Bluetooth: ${problem}`);
      else {
        try {
          const devices = await soon(bluetooth()!.getBondedDevices());
          for (const device of devices) found.push({ kind: "bluetooth", address: device.address, name: device.name || device.address, paper: 80 });
        } catch {
          notes.push("Bluetooth: the paired devices could not be read.");
        }
      }
    } else notes.push(`Bluetooth: ${BLUETOOTH_ANDROID_ONLY}`);
    const net = tcp();
    const where = network();
    if (Platform.OS === "web") notes.push(`Network: ${NOT_IN_BROWSER}`);
    else if (!net || !where) notes.push(`Network: ${NOT_IN_BUILD}`);
    else {
      try {
        const own = await soon(where.getIpAddressAsync());
        const hosts = networkNeighbours(own);
        if (hosts.length === 0) notes.push("Network: this device is not on a shop Wi-Fi or cable network. Connect it to the same Wi-Fi as the printer.");
        const answered = await searchNetwork(net, hosts);
        for (const host of answered) found.push({ kind: "network", host, port: DEFAULT_PORT, paper: 80 });
        // Saying what was searched lets the person compare it with the address on the printer's own test page.
        if (hosts.length > 0 && answered.length === 0) {
          const start = own.split(".").slice(0, 3).join(".");
          notes.push(`Network: no printer answered. This device is ${own}, so the search covered ${start}.1 to ${start}.254. A printer whose address starts differently is on another network; connect both to the same Wi-Fi.`);
        }
      } catch {
        notes.push("Network: the search did not finish. Try again.");
      }
    }
    await keep({ ...setup, found });
    return { count: found.length + (isImin ? 1 : 0), notes };
  },
  /** Adds a network printer by its address, for one the search does not turn up. */
  async addByAddress(text: string): Promise<Result> {
    const parsed = parsePrinterAddress(text);
    if (!parsed) return { ok: false, problem: "Enter the printer's address as four numbers, such as 192.168.1.50." };
    const next: ListedPrinter = { kind: "network", ...parsed, paper: 80 };
    await keep({ ...setup, added: [...setup.added.filter((item) => printerKey(item) !== printerKey(next)), next] });
    return { ok: true };
  },
  /** Opens the device's Bluetooth settings, where a new printer is paired. */
  openBluetoothSettings() {
    try {
      bluetooth()?.openBluetoothSettings();
    } catch {
      // Nothing to open on this device.
    }
  },
  /** Why a template's printer cannot be used right now, or an empty text when it is ready. */
  async problem(template: Template): Promise<string> {
    await ready;
    return problemOf(setup.templates[template]);
  },
  /** Prints the blocks on a template's printer. Nothing is reported as printed unless the printer accepted it all. */
  async print(template: Template, blocks: PrintBlock[]): Promise<Result> {
    await ready;
    const picked = setup.templates[template];
    if (picked.kind === "none") return { ok: false, problem: NO_CHOICE };
    // A tax QR code that cannot be made stops the printout; it is never printed without the code it should carry.
    for (const block of blocks) if (block.kind === "qr" && (block.problem || !block.data)) return { ok: false, problem: block.problem || "The tax QR code could not be made." };
    // The logo is read and turned into printer dots first. One that cannot be read is left out: the receipt of a
    // sale still prints.
    const logoBlock = blocks.find((block) => block.kind === "logo");
    const logo: PrintImage | null = logoBlock?.kind === "logo" ? await logoImage(logoBlock.uri, logoDots(paperOf(picked))) : null;
    // Lines with Arabic are drawn as dots on the device, because receipt printers only know Latin letters.
    const pictures = textPictures(blocks, paperDots(paperOf(picked)));
    if (picked.kind === "network") {
      const net = tcp();
      if (!net) return { ok: false, problem: noNetwork() };
      if (!pictures) return { ok: false, problem: NO_ARABIC };
      try {
        await sendOverNetwork(net, picked.host, picked.port, escposBytes(blocks, picked.paper, logo, pictures));
        return { ok: true };
      } catch {
        return { ok: false, problem: `The printer at ${picked.host} did not take the printout. Check that it is on and on the same network, then print again.` };
      }
    }
    if (picked.kind === "bluetooth") {
      const problem = await bluetoothProblem();
      if (problem) return { ok: false, problem };
      if (!pictures) return { ok: false, problem: NO_ARABIC };
      try {
        await sendOverBluetooth(bluetooth()!, picked.address, escposBytes(blocks, picked.paper, logo, pictures));
        return { ok: true };
      } catch {
        return { ok: false, problem: `${picked.name} did not take the printout. Check that it is on, paired and near this device, then print again.` };
      }
    }
    const problem = await problemOf(picked);
    if (problem) return { ok: false, problem };
    const p = imin();
    if (!p) return { ok: false, problem: NOT_IN_BUILD };
    try {
      for (const [index, block] of blocks.entries()) {
        // A till's own printer takes the drawn line as a picture; without one it prints the text itself.
        const drawn = pictures?.get(index);
        if (drawn && pictureLine(block)) {
          await soon(p.printSingleBitmap(`data:image/bmp;base64,${toBase64(bmpBytes(drawn))}`, { align: LEFT, width: drawn.width, height: drawn.height }));
          continue;
        }
        if (block.kind !== "logo") {
          await send(p, block, paperOf(picked));
          continue;
        }
        if (!logo) continue;
        const picture = `data:image/bmp;base64,${toBase64(bmpBytes(logo))}`;
        await soon(p.printSingleBitmap(picture, { align: CENTER, width: logo.width, height: logo.height })).catch(() => undefined);
      }
      return { ok: true };
    } catch {
      return { ok: false, problem: "The printer stopped before the printout was finished. Check it and print again." };
    }
  },
};

// Kept on this device like the printer choices, because the printer belongs to the device, not to the branch.
const AUTO_KEY = "beanzpos.printer.auto";
/** Whether a receipt prints by itself after each sale; on unless switched off on this device. */
export async function readAutoPrint(): Promise<boolean> {
  return (await AsyncStorage.getItem(AUTO_KEY).catch(() => null)) !== "off";
}
export async function saveAutoPrint(on: boolean): Promise<void> {
  await AsyncStorage.setItem(AUTO_KEY, on ? "on" : "off");
}
