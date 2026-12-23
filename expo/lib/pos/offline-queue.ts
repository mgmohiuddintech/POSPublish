// The only POS records the app keeps on the phone: sales made without internet that the server does not have yet,
// and this phone's offline number counter. A sale is removed as soon as the server has saved it. No
// sign-in, password or menu is ever stored.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { newDeviceCode, offlineInvoiceNumber, type OfflineSalePayload } from "./offline";

export interface QueuedSale {
  requestId: string;
  companyId: string;
  branchId: string;
  sale: OfflineSalePayload;
  /** Why the server refused it the last time it was sent; left out while it simply waits for internet. */
  problem?: string;
}

const SALES_KEY = "beanzpos.offline.sales";
const DEVICE_KEY = "beanzpos.offline.device";

// One change at a time, so two sales finishing together never overwrite each other.
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = turn.then(work, work);
  turn = next.catch(() => undefined);
  return next;
}

async function read(): Promise<QueuedSale[]> {
  const text = await AsyncStorage.getItem(SALES_KEY);
  if (!text) return [];
  const list: unknown = JSON.parse(text);
  return Array.isArray(list) ? (list as QueuedSale[]) : [];
}

export const listQueuedSales = () => inTurn(read);

/** Keeps a sale (or its latest refusal) on the phone. Resolves only once it is written. */
export const keepQueuedSale = (entry: QueuedSale) =>
  inTurn(async () => {
    const list = (await read()).filter((item) => item.requestId !== entry.requestId);
    await AsyncStorage.setItem(SALES_KEY, JSON.stringify([...list, entry]));
  });

export const removeQueuedSale = (requestId: string) =>
  inTurn(async () => {
    const list = (await read()).filter((item) => item.requestId !== requestId);
    await AsyncStorage.setItem(SALES_KEY, JSON.stringify(list));
  });

/** The next offline number of this phone for a branch; the count is written before it is used. */
export const nextOfflineInvoice = (branchId: string) =>
  inTurn(async () => {
    const text = await AsyncStorage.getItem(DEVICE_KEY);
    const saved = (text ? JSON.parse(text) : {}) as { code?: string; counts?: Record<string, number> };
    const code = typeof saved.code === "string" ? saved.code : newDeviceCode();
    const count = (saved.counts?.[branchId] ?? 0) + 1;
    await AsyncStorage.setItem(DEVICE_KEY, JSON.stringify({ code, counts: { ...saved.counts, [branchId]: count } }));
    return offlineInvoiceNumber(code, count);
  });
