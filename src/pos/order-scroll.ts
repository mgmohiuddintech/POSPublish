// How far down the cashier's order list is scrolled, shared with the customer display so the customer,
// who cannot touch that screen, sees the same part of the order. Kept in memory only.

/** How far down a list is scrolled, from 0 (top) to 1 (bottom); 1 when everything fits. */
export function scrollShare(offset: number, content: number, viewport: number): number {
  const range = content - viewport;
  if (!(range > 0) || !Number.isFinite(offset)) return 1;
  return Math.min(1, Math.max(0, offset / range));
}

/** The offset that shows the same share of a list of another size. */
export function scrollOffset(share: number, content: number, viewport: number): number {
  const range = Math.max(0, content - viewport);
  return Math.round(range * Math.min(1, Math.max(0, Number.isFinite(share) ? share : 1)));
}

export type ScrollLink = {
  send(share: number): void;
  /** Returns the function that stops listening. */
  listen(listener: (share: number) => void): () => void;
};

export function createScrollLink(): ScrollLink {
  const listeners = new Set<(share: number) => void>();
  return {
    send: (share) => listeners.forEach((listener) => listener(share)),
    listen(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
