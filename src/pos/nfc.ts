/**
 * Reading a customer's NFC card on the cashier's device. Only the card's own number is read
 * here; which customer it belongs to is the backend's answer (`posApi.findCustomerByCard`).
 */

export type CardReadProblem = "unsupported" | "blocked" | "unreadable" | "cancelled";

export class CardReadError extends Error {
  readonly problem: CardReadProblem;

  constructor(problem: CardReadProblem) {
    super(problem);
    this.name = "CardReadError";
    this.problem = problem;
  }
}

/** What to tell the cashier, or null when they cancelled the tap themselves. */
export function cardReadMessage(problem: CardReadProblem): string | null {
  switch (problem) {
    case "unsupported":
      return "Card tap works in Chrome on an Android phone or tablet with NFC switched on.";
    case "blocked":
      return "NFC is blocked for this site. Allow it in the browser, then tap the card again.";
    case "unreadable":
      return "That card couldn't be read. Hold it still against the device and try again.";
    case "cancelled":
      return null;
  }
}

/** A card number in one form whatever the reader sends: "04:a2:3b" and "04A23B" are the same card. */
export function normalizeCardNumber(raw: string): string {
  return raw.replace(/[^0-9a-z]/gi, "").toUpperCase();
}

interface NfcReader {
  onreading: ((event: { serialNumber?: string }) => void) | null;
  onreadingerror: (() => void) | null;
  scan(options: { signal: AbortSignal }): Promise<void>;
}

function readerClass(): (new () => NfcReader) | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as { NDEFReader?: new () => NfcReader }).NDEFReader;
}

/**
 * Waits for one card to be tapped and gives its number. Abort the signal to stop listening,
 * which the caller also does once a card has been read.
 */
export function readCardNumber(signal: AbortSignal): Promise<string> {
  const Reader = readerClass();
  if (!Reader) return Promise.reject(new CardReadError("unsupported"));
  const reader = new Reader();
  return new Promise<string>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new CardReadError("cancelled")), { once: true });
    reader.onreading = (event) => {
      const cardNumber = normalizeCardNumber(event.serialNumber ?? "");
      if (cardNumber) resolve(cardNumber);
      else reject(new CardReadError("unreadable"));
    };
    reader.onreadingerror = () => reject(new CardReadError("unreadable"));
    reader.scan({ signal }).catch((error: unknown) => {
      if (signal.aborted) reject(new CardReadError("cancelled"));
      else if (error instanceof Error && error.name === "NotAllowedError") reject(new CardReadError("blocked"));
      else reject(new CardReadError("unsupported"));
    });
  });
}
