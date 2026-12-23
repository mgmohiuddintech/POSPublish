/**
 * Sales Returns. A return is worked out here from the saved invoice with the shared rules in
 * `src/pos/returns.ts`, then written by `pos.record_return`, which checks under a lock that nothing
 * is returned or refunded twice. Reached only after the caller's screen, branch and shift are checked.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { paymentLabel } from "@/pos/reports";
import { returnAmounts, returnProblem, type ReturnInput, type ReturnableSale, type SaleReturn } from "@/pos/returns";
import { maySell } from "@/pos/shifts";

import { posAdmin, requireScreen } from "./supabase-admin.server";
import { requireBranchAccess } from "./supabase-catalog.server";

type CallerClient = SupabaseClient<Database>;

async function loadSale(companyId: string, branchId: string, by: { id: string } | { invoiceNumber: string }): Promise<ReturnableSale | null> {
  const db = posAdmin();
  const base = db.from("retails").select("*").eq("company_id", companyId).eq("branch_id", branchId).neq("status", "voided");
  const found = await ("id" in by ? base.eq("id", by.id) : base.eq("invoice_number", by.invoiceNumber)).maybeSingle();
  if (found.error) throw new Error("server");
  const sale = found.data;
  if (!sale) return null;
  const [items, payments] = await Promise.all([
    db.from("retail_items").select("*").eq("retail_id", sale.id).order("line_number"),
    db.from("retail_payments").select("*").eq("retail_id", sale.id).order("paid_at"),
  ]);
  if (items.error || payments.error) throw new Error("server");
  const paymentIds = payments.data.map((payment) => payment.id);
  const refunds = paymentIds.length
    ? await db.from("retail_refunds").select("retail_payment_id, amount").in("retail_payment_id", paymentIds)
    : { data: [], error: null };
  if (refunds.error) throw new Error("server");
  const refunded = (paymentId: string) =>
    refunds.data.filter((row) => row.retail_payment_id === paymentId).reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100;
  return {
    id: sale.id,
    branchId: sale.branch_id,
    invoiceNumber: sale.invoice_number,
    soldAt: new Date(sale.sold_at).toISOString(),
    cashierName: sale.cashier_name,
    currency: sale.currency,
    ...(sale.customer_name?.trim() ? { customerName: sale.customer_name.trim() } : {}),
    total: Number(sale.total),
    returnedTotal: Number(sale.returned_total),
    lines: items.data.map((item) => ({
      id: item.id,
      name: item.product_name,
      quantity: Number(item.quantity),
      returnedQuantity: Number(item.returned_quantity),
      unitPrice: Number(item.unit_price),
      lineSubtotal: Number(item.line_subtotal),
      lineTotal: Number(item.line_total),
      vat: Number(item.vat_amount),
    })),
    payments: payments.data.map((payment) => ({
      id: payment.id,
      method: payment.method,
      name: paymentLabel(payment.platform || payment.method),
      amount: Number(payment.amount),
      refunded: refunded(payment.id),
    })),
  };
}

/** The invoice a cashier typed, with what is still left to return on it; null when the branch has no such invoice. */
export async function findReturnableSale(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  invoiceNumber: string,
): Promise<ReturnableSale | null> {
  await requireScreen(caller, userId, companyId, "salesReturn");
  await requireBranchAccess(caller, companyId, branchId);
  const typed = invoiceNumber.trim().toUpperCase();
  if (!typed) return null;
  // "12" finds INV-000012: cashiers read the number off the receipt and rarely type the prefix.
  const number = /^\d{1,6}$/.test(typed) ? `INV-${typed.padStart(6, "0")}` : typed;
  return loadSale(companyId, branchId, { invoiceNumber: number });
}

/** Saves a return in the cashier's open shift: cash given back comes off what that cash box should hold. */
export async function recordReturn(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  input: ReturnInput,
): Promise<SaleReturn> {
  await requireScreen(caller, userId, companyId, "salesReturn");
  await requireBranchAccess(caller, companyId, branchId);
  const db = posAdmin();
  const [shift, member] = await Promise.all([
    db.from("shifts").select("id").eq("branch_id", branchId).eq("user_id", userId).eq("status", "open").maybeSingle(),
    db.from("user_companies").select("role").eq("user_id", userId).eq("company_id", companyId).eq("active", true).maybeSingle(),
  ]);
  if (shift.error || member.error) throw new Error("server");
  if (!member.data || !maySell(member.data.role)) throw new Error("shift_not_allowed");
  if (!shift.data) throw new Error("shift_not_open");

  const sale = await loadSale(companyId, branchId, { id: input.saleId });
  if (!sale) throw new Error("sale_not_found");
  const lines = input.lines.filter((line) => line.quantity !== 0);
  if (returnProblem(sale, lines, input.reason, input.note)) throw new Error("return_too_much");
  const amounts = returnAmounts(sale, lines);
  // The cashier agreed to give back one figure; a different one (the invoice changed meanwhile) is refused.
  if (Math.round(amounts.total * 100) !== Math.round(input.expectedTotal * 100)) throw new Error("return_changed");

  const { data, error } = await db.rpc("record_return", {
    p_user_id: userId,
    p_company_id: companyId,
    p_branch_id: branchId,
    p_retail_id: sale.id,
    p_shift_id: shift.data.id,
    p_return: {
      client_request_id: input.requestId,
      reason: input.reason.trim(),
      note: input.note.trim(),
      subtotal: amounts.subtotal,
      discount_total: amounts.discount,
      vat_total: amounts.vat,
      total: amounts.total,
      items: amounts.lines.map((line) => ({
        retail_item_id: line.lineId,
        quantity: line.quantity,
        line_subtotal: line.subtotal,
        discount_amount: line.discount,
        vat_amount: line.vat,
        line_total: line.total,
      })),
      refunds: amounts.refunds.map((refund) => ({ retail_payment_id: refund.paymentId, amount: refund.amount })),
    },
  });
  if (error || !data) {
    const known = ["sale_not_found", "return_too_much", "return_changed"].find((kind) => error?.message.includes(kind));
    if (!known) console.error("record_return failed", error?.message);
    throw new Error(known ?? "server");
  }
  const saved = (await returnsByIds([data.id]))[0];
  if (!saved) throw new Error("server");
  return saved;
}

async function returnsByIds(ids: string[]): Promise<SaleReturn[]> {
  if (ids.length === 0) return [];
  const db = posAdmin();
  const returns = await db.from("retail_returns").select("*").in("id", ids).order("returned_at", { ascending: false });
  if (returns.error) throw new Error("server");
  const [sales, items, refunds] = await Promise.all([
    db.from("retails").select("id, invoice_number, currency").in("id", [...new Set(returns.data.map((row) => row.retail_id))]),
    db.from("retail_return_items").select("*").in("retail_return_id", ids),
    db.from("retail_refunds").select("*").in("retail_return_id", ids),
  ]);
  if (sales.error || items.error || refunds.error) throw new Error("server");
  return returns.data.map((row) => {
    const sale = sales.data.find((item) => item.id === row.retail_id);
    return {
      id: row.id,
      branchId: row.branch_id,
      returnNumber: row.return_number,
      returnedAt: new Date(row.returned_at).toISOString(),
      invoiceNumber: sale?.invoice_number ?? "",
      cashierName: row.created_by_name,
      reason: row.reason,
      note: row.note ?? "",
      currency: sale?.currency ?? "SAR",
      total: Number(row.total),
      lines: items.data
        .filter((item) => item.retail_return_id === row.id)
        .map((item) => ({ name: item.product_name, quantity: Number(item.quantity), total: Number(item.line_total) })),
      refunds: refunds.data
        .filter((refund) => refund.retail_return_id === row.id)
        .map((refund) => ({ name: paymentLabel(refund.platform || refund.method), amount: Number(refund.amount) })),
    };
  });
}

/** Sales Return report: an admin sees every branch of the company, everyone else the open branch. */
export async function listReturns(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  filter: { from: string; to: string; branchId?: string | undefined },
): Promise<SaleReturn[]> {
  await requireScreen(caller, userId, companyId, "reportReturns");
  await requireBranchAccess(caller, companyId, branchId);
  if (!Number.isFinite(Date.parse(filter.from)) || !Number.isFinite(Date.parse(filter.to)) || filter.from >= filter.to) throw new Error("server");
  const db = posAdmin();
  const member = await db.from("user_companies").select("role").eq("user_id", userId).eq("company_id", companyId).eq("active", true).maybeSingle();
  if (member.error) throw new Error("server");
  const admin = member.data?.role === "admin";
  if (filter.branchId && filter.branchId !== branchId && !admin) throw new Error("forbidden");
  let query = db.from("retail_returns").select("id").eq("company_id", companyId).gte("returned_at", filter.from).lt("returned_at", filter.to);
  if (filter.branchId) query = query.eq("branch_id", filter.branchId);
  else if (!admin) query = query.eq("branch_id", branchId);
  const found = await query.order("returned_at", { ascending: false }).limit(500);
  if (found.error) throw new Error("server");
  return returnsByIds(found.data.map((row) => row.id));
}

/** The returns of a period in these branches, for the app's Report; the caller has already checked who may see those branches. */
export async function returnsInBranches(companyId: string, branchIds: string[], from: string, to: string): Promise<SaleReturn[]> {
  if (branchIds.length === 0) return [];
  const found = await posAdmin()
    .from("retail_returns")
    .select("id")
    .eq("company_id", companyId)
    .in("branch_id", branchIds)
    .gte("returned_at", from)
    .lt("returned_at", to)
    .order("returned_at", { ascending: false })
    .limit(500);
  if (found.error) throw new Error("server");
  return returnsByIds(found.data.map((row) => row.id));
}
