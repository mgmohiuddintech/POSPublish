// A copy of src/pos/returns.ts: change both together, so the phone and the website give back the same money.
/**
 * Sales Return rules. A return gives back chosen items and quantities of one invoice; the money goes
 * back the same way it was paid. `returnAmounts` is the only place a refund is worked out: the
 * website shows it, the server recomputes it from the saved invoice and refuses a total the cashier
 * did not see, and the database checks nothing is returned or refunded twice.
 */
export interface ReturnableLine {
  id: string;
  name: string;
  quantity: number;
  returnedQuantity: number;
  unitPrice: number;
  /** Quantity × price, before offers. */
  lineSubtotal: number;
  /** After the item's own offer, before order-wide discounts and tax. */
  lineTotal: number;
  vat: number;
}

export interface ReturnablePayment {
  id: string;
  method: string;
  /** How the method is shown to the cashier, such as "Cash" or "Mada". */
  name: string;
  amount: number;
  /** Already given back on this payment by earlier returns. */
  refunded: number;
}

export interface ReturnableSale {
  id: string;
  branchId: string;
  invoiceNumber: string;
  soldAt: string;
  cashierName: string;
  currency: string;
  customerName?: string;
  /** Net Total the customer paid. */
  total: number;
  returnedTotal: number;
  lines: ReturnableLine[];
  payments: ReturnablePayment[];
}

export interface ReturnLineInput {
  lineId: string;
  quantity: number;
}

export interface ReturnAmounts {
  lines: { lineId: string; name: string; quantity: number; subtotal: number; discount: number; vat: number; total: number }[];
  subtotal: number;
  discount: number;
  vat: number;
  /** What the customer gets back. */
  total: number;
  refunds: { paymentId: string; method: string; name: string; amount: number }[];
}

/** A saved return, as the Sales Return screen and report show it. */
export interface SaleReturn {
  id: string;
  branchId: string;
  returnNumber: string;
  returnedAt: string;
  invoiceNumber: string;
  cashierName: string;
  reason: string;
  note: string;
  currency: string;
  total: number;
  lines: { name: string; quantity: number; total: number }[];
  refunds: { name: string; amount: number }[];
}

export interface ReturnInput {
  saleId: string;
  lines: ReturnLineInput[];
  reason: string;
  note: string;
  /** The refund the cashier saw; the server refuses the return when its own figure differs. */
  expectedTotal: number;
  /** One id per attempt, so a retry after a lost reply saves the return once. */
  requestId: string;
}

export const RETURN_REASONS = ["Customer changed their mind", "Wrong item", "Damaged or spoiled", "Other"] as const;
export const RETURN_NOTE_MAX = 300;

const cents = (amount: number) => Math.round(amount * 100);

/** Splits `total` cents over `weights` so the parts add up exactly; leftover cents go to the largest remainders. */
function spread(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  const exact = weights.map((weight) => (sum > 0 ? (total * weight) / sum : total / weights.length));
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    parts[index] = (parts[index] ?? 0) + 1;
    left -= 1;
  }
  return parts;
}

/** The part of an amount that belongs to units `from`..`from + count` of `of`; parts of a line always add up to the amount. */
const slice = (amountCents: number, from: number, count: number, of: number) =>
  Math.round((amountCents * (from + count)) / of) - Math.round((amountCents * from) / of);

/** What is still left to return of a line. */
export const returnable = (line: ReturnableLine) => Math.max(0, line.quantity - line.returnedQuantity);

/** Why this return cannot be saved, in the cashier's words; null when it can. */
export function returnProblem(sale: ReturnableSale, inputs: ReturnLineInput[], reason: string, note = ""): string | null {
  const chosen = inputs.filter((input) => input.quantity !== 0);
  if (chosen.length === 0) return "Choose at least one item to return.";
  for (const input of chosen) {
    const line = sale.lines.find((item) => item.id === input.lineId);
    if (!line) return "That item is not on this invoice.";
    const left = returnable(line);
    if (!(input.quantity > 0) || input.quantity > left + 1e-9) return `Only ${left} of ${line.name} can be returned.`;
    if (!Number.isInteger(input.quantity) && Math.abs(input.quantity - left) > 1e-9) return `Return a whole number of ${line.name}.`;
  }
  if (new Set(chosen.map((input) => input.lineId)).size !== chosen.length) return "An item is listed twice.";
  if (!reason.trim()) return "Choose the reason for the return.";
  if (reason === "Other" && !note.trim()) return "Write the reason for the return.";
  if (note.length > RETURN_NOTE_MAX) return `Keep the note under ${RETURN_NOTE_MAX} characters.`;
  const amounts = returnAmounts(sale, chosen);
  const room = sale.payments.reduce((sum, payment) => sum + cents(payment.amount) - cents(payment.refunded), 0);
  if (cents(amounts.total) > room) return "This invoice has no payment left to refund that amount.";
  return null;
}

/**
 * The refund for the chosen quantities. Each line carries its share of the invoice's Net Total (so
 * order-wide discounts and tax are given back in proportion), and returning every item gives back
 * exactly what was paid. The refund is split over the invoice's payments in proportion to what is
 * still left on each, never more than was paid with it.
 */
export function returnAmounts(sale: ReturnableSale, inputs: ReturnLineInput[]): ReturnAmounts {
  const shares = spread(cents(sale.total), sale.lines.map((line) => cents(line.lineTotal)));
  const lines = inputs.flatMap((input) => {
    const index = sale.lines.findIndex((line) => line.id === input.lineId);
    const line = sale.lines[index];
    if (!line || !(input.quantity > 0) || !(line.quantity > 0)) return [];
    const part = (amount: number) => slice(cents(amount), line.returnedQuantity, input.quantity, line.quantity);
    const total = slice(shares[index] ?? 0, line.returnedQuantity, input.quantity, line.quantity);
    const subtotal = part(line.lineSubtotal);
    return [{ lineId: line.id, name: line.name, quantity: input.quantity, subtotal, discount: Math.max(0, subtotal - total), vat: part(line.vat), total }];
  });
  const total = lines.reduce((sum, line) => sum + line.total, 0);

  const left = sale.payments.map((payment) => Math.max(0, cents(payment.amount) - cents(payment.refunded)));
  const room = left.reduce((a, b) => a + b, 0);
  const parts = total >= room ? [...left] : spread(total, left);
  // Rounding can push one payment a cent over what is left on it; move that cent to one with room.
  let over = 0;
  parts.forEach((part, index) => {
    const cap = left[index] ?? 0;
    if (part > cap) {
      over += part - cap;
      parts[index] = cap;
    }
  });
  for (let index = 0; index < parts.length && over > 0; index += 1) {
    const give = Math.min(over, (left[index] ?? 0) - (parts[index] ?? 0));
    parts[index] = (parts[index] ?? 0) + give;
    over -= give;
  }

  return {
    lines: lines.map((line) => ({ ...line, subtotal: line.subtotal / 100, discount: line.discount / 100, vat: line.vat / 100, total: line.total / 100 })),
    subtotal: lines.reduce((sum, line) => sum + line.subtotal, 0) / 100,
    discount: lines.reduce((sum, line) => sum + line.discount, 0) / 100,
    vat: lines.reduce((sum, line) => sum + line.vat, 0) / 100,
    total: total / 100,
    refunds: sale.payments.flatMap((payment, index) =>
      (parts[index] ?? 0) > 0 ? [{ paymentId: payment.id, method: payment.method, name: payment.name, amount: (parts[index] ?? 0) / 100 }] : [],
    ),
  };
}
