import type { OfflineSale } from "@/integrations/beanz/types";
import { newDeviceCode, offlineInvoiceNumber } from "@/pos/offline";

// The one thing BeanzPOS keeps on the device: sales made without internet that the server does not have
// yet, and this device's offline number counter. A sale is removed as soon as the server has saved it.
// No session, password or menu is ever stored here.

export interface QueuedSale {
  requestId: string;
  companyId: string;
  branchId: string;
  sale: OfflineSale;
  /** Why the server refused it the last time it was sent; left out while it simply waits for internet. */
  problem?: string;
}

const DATABASE = "beanzpos-offline";
const SALES = "sales";
const DEVICE = "device";
const listeners = new Set<() => void>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("offline_storage"));
      return;
    }
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SALES, { keyPath: "requestId" });
      request.result.createObjectStore(DEVICE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("offline_storage"));
    request.onblocked = () => reject(new Error("offline_storage"));
  });
}

/** Runs one transaction and answers once it is really written. */
async function run<T>(mode: IDBTransactionMode, work: (stores: { sales: IDBObjectStore; device: IDBObjectStore }) => () => T): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction([SALES, DEVICE], mode);
      const result = work({ sales: transaction.objectStore(SALES), device: transaction.objectStore(DEVICE) });
      transaction.oncomplete = () => resolve(result());
      transaction.onerror = () => reject(new Error("offline_storage"));
      transaction.onabort = () => reject(new Error("offline_storage"));
    });
  } finally {
    db.close();
  }
}

const changed = () => listeners.forEach((listener) => listener());

/** Tells the till whenever the waiting sales change. */
export function onQueueChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function listQueuedSales(): Promise<QueuedSale[]> {
  const list = await run("readonly", ({ sales }) => {
    const request = sales.getAll();
    return () => request.result as QueuedSale[];
  });
  return list.sort((a, b) => a.sale.soldAt.localeCompare(b.sale.soldAt));
}

/** Keeps a sale (or its latest refusal) on the device. Resolves only once it is written. */
export async function keepQueuedSale(entry: QueuedSale): Promise<void> {
  await run("readwrite", ({ sales }) => {
    sales.put(entry);
    return () => undefined;
  });
  changed();
}

export async function removeQueuedSale(requestId: string): Promise<void> {
  await run("readwrite", ({ sales }) => {
    sales.delete(requestId);
    return () => undefined;
  });
  changed();
}

/** The next offline number of this device for a branch; the count is written before it is used. */
export async function nextOfflineInvoice(branchId: string): Promise<string> {
  return run("readwrite", ({ device }) => {
    let invoice = "";
    const codeRequest = device.get("code");
    codeRequest.onsuccess = () => {
      const code = typeof codeRequest.result === "string" ? codeRequest.result : newDeviceCode();
      if (codeRequest.result !== code) device.put(code, "code");
      const countRequest = device.get(`count:${branchId}`);
      countRequest.onsuccess = () => {
        const count = (typeof countRequest.result === "number" ? countRequest.result : 0) + 1;
        device.put(count, `count:${branchId}`);
        invoice = offlineInvoiceNumber(code, count);
      };
    };
    return () => invoice;
  });
}
