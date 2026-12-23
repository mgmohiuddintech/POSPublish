import type { CurrencyCode } from "@/integrations/beanz";
import { customerLabel, type Cart } from "@/pos/cart";
import type { NativeDisplayContent, NativeDisplayLine } from "@/pos/native-printing";
import { lineAmount, orderTotals, type OrderPricing } from "@/pos/order";
import { formatMoney } from "@/pos/settings";

/** The app's customer screen accepts at most this many rows. */
export const NATIVE_DISPLAY_MAX_LINES = 50;

/** The open order as the mobile app's customer screen expects it, priced exactly like the cart. */
export function nativeDisplayContent(cart: Cart, companyName: string, currency: CurrencyCode, pricing: OrderPricing): NativeDisplayContent {
  const totals = orderTotals(cart.lines, pricing);
  const row = (label: string, quantity: number, amount: number): NativeDisplayLine => ({ label, quantity: String(quantity), amount: formatMoney(amount, currency) });
  const shown = cart.lines.length > NATIVE_DISPLAY_MAX_LINES ? cart.lines.slice(0, NATIVE_DISPLAY_MAX_LINES - 1) : cart.lines;
  const rest = cart.lines.slice(shown.length);
  const lines = shown.map((line) => row(line.name, line.quantity, lineAmount(line)));
  if (rest.length > 0) {
    lines.push(row(`+ ${rest.length} more items`, rest.reduce((sum, line) => sum + line.quantity, 0), rest.reduce((sum, line) => sum + lineAmount(line), 0)));
  }
  const saved = Math.round((totals.subtotal - totals.discountedTotal) * 100) / 100;
  const service = cart.customer.takeaway ? "Takeaway" : cart.customer.table;
  return {
    title: companyName,
    message: cart.lines.length === 0 ? "Welcome" : [customerLabel(cart.customer), service].filter(Boolean).join(" · "),
    lines,
    subtotal: formatMoney(totals.subtotal, currency),
    tax: totals.tax > 0 ? formatMoney(totals.tax, currency) : "",
    discount: saved > 0 ? `-${formatMoney(saved, currency)}` : "",
    total: formatMoney(totals.total, currency),
    footer: cart.lines.length === 0 ? "Your order will appear here" : "Thank you",
  };
}
