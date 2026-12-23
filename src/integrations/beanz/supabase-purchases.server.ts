/**
 * Purchases. What is bought are raw materials (`pos.raw_materials`), not the items the till sells.
 * A purchase is checked and added up here with the shared rules in `src/pos/purchases.ts`, then
 * written by `pos.record_material_purchase`, which takes cash from the chosen open shifts in the
 * same step. Reached only after the caller's screen and branch are checked.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { PURCHASE_UNITS, attachmentMatches, attachmentProblem, materialProblem, purchaseDue, purchasePaymentProblem, purchaseProblem, purchaseTotals, type Purchase, type PurchaseCashBox, type PurchaseInput, type PurchasePayInput, type RawMaterial } from "@/pos/purchases";

import { allRows } from "./all-rows";
import { posAdmin, requireScreen, savedBranchSettings } from "./supabase-admin.server";
import { requireBranchAccess } from "./supabase-catalog.server";
import { openCashBoxes } from "./supabase-shifts.server";

type CallerClient = SupabaseClient<Database>;

const BUCKET = "purchase-attachments";
/** How long a link to an attachment opens it. The lists are read again each time they are shown. */
const LINK_SECONDS = 60 * 60;
const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

async function purchasesByIds(ids: string[]): Promise<Purchase[]> {
  if (ids.length === 0) return [];
  const db = posAdmin();
  const [purchases, items, payments, files] = await Promise.all([
    db.from("purchases").select("*").in("id", ids).order("purchase_date", { ascending: false }).order("created_at", { ascending: false }),
    db.from("purchase_items").select("*").in("purchase_id", ids).order("line_number"),
    db.from("purchase_payments").select("*").in("purchase_id", ids).order("paid_at"),
    db.from("purchase_attachments").select("id, purchase_id, path, file_name, content_type").in("purchase_id", ids).order("created_at"),
  ]);
  if (purchases.error || items.error || payments.error || files.error) throw new Error("server");
  const links = new Map<string, string>();
  if (files.data.length > 0) {
    const signed = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(files.data.map((file) => file.path), LINK_SECONDS);
    if (signed.error) throw new Error("server");
    for (const item of signed.data) if (item.path && item.signedUrl) links.set(item.path, item.signedUrl);
  }
  return purchases.data.map((row) => ({
    id: row.id,
    branchId: row.branch_id,
    purchaseNumber: row.purchase_number,
    purchaseDate: row.purchase_date,
    createdAt: new Date(row.created_at).toISOString(),
    createdByName: row.created_by_name,
    supplierName: row.supplier_name,
    currency: row.currency,
    subtotal: Number(row.subtotal),
    discount: Number(row.discount_total),
    taxPercent: Number(row.tax_percent),
    pricesIncludeTax: row.prices_include_tax,
    tax: Number(row.tax_total),
    total: Number(row.total),
    paid: Number(row.paid_total),
    lines: items.data
      .filter((item) => item.purchase_id === row.id)
      .map((item) => ({ name: item.product_name, quantity: Number(item.quantity), unit: item.unit, unitPrice: Number(item.unit_cost), total: Number(item.line_total), taxIncluded: item.tax_included })),
    payments: payments.data
      .filter((payment) => payment.purchase_id === row.id)
      .map((payment) => ({ method: payment.method, amount: Number(payment.amount), reference: payment.reference ?? "", cashBox: payment.shift_cashier_name ?? "" })),
    attachments: files.data
      .filter((file) => file.purchase_id === row.id && links.has(file.path))
      .map((file) => ({ id: file.id, name: file.file_name, type: file.content_type, url: links.get(file.path) ?? "" })),
  }));
}

async function allowed(caller: CallerClient, userId: string, companyId: string, branchId: string): Promise<void> {
  await requireScreen(caller, userId, companyId, "purchases");
  await requireBranchAccess(caller, companyId, branchId);
}

/** The open branch's cash boxes: its open shifts with what each should hold now. */
export async function purchaseCashBoxes(caller: CallerClient, userId: string, companyId: string, branchId: string): Promise<PurchaseCashBox[]> {
  await allowed(caller, userId, companyId, branchId);
  return openCashBoxes(companyId, branchId);
}

async function materialsOf(companyId: string): Promise<RawMaterial[]> {
  const db = posAdmin();
  const found = await allRows((from, to) => db.from("raw_materials").select("id, name, unit").eq("company_id", companyId).eq("active", true).order("name").order("id").range(from, to));
  if (found.error) throw new Error("server");
  return found.data;
}

/** The company's raw materials: what a purchase line is chosen from. */
export async function listRawMaterials(caller: CallerClient, userId: string, companyId: string, branchId: string): Promise<RawMaterial[]> {
  await allowed(caller, userId, companyId, branchId);
  return materialsOf(companyId);
}

/** Adds a raw material that is not in the list yet. A name the company already has gives that one back. */
export async function addRawMaterial(caller: CallerClient, userId: string, companyId: string, branchId: string, input: { name: string; unit: string }): Promise<RawMaterial> {
  await allowed(caller, userId, companyId, branchId);
  const name = input.name.trim().replace(/\s+/g, " ");
  if (materialProblem(name, input.unit)) throw new Error("purchase_invalid");
  const db = posAdmin();
  const same = async () => {
    const found = await db.from("raw_materials").select("id, name, unit, active").eq("company_id", companyId).ilike("name", name.replace(/[\\%_]/g, "\\$&")).maybeSingle();
    if (found.error) throw new Error("server");
    return found.data;
  };
  const existing = await same();
  if (existing) {
    if (!existing.active && (await db.from("raw_materials").update({ active: true }).eq("id", existing.id)).error) throw new Error("server");
    return { id: existing.id, name: existing.name, unit: existing.unit };
  }
  const made = await db.from("raw_materials").insert({ company_id: companyId, name, unit: input.unit, created_by: userId }).select("id, name, unit").single();
  if (made.error) {
    // Someone added the same name a moment ago.
    const raced = await same();
    if (raced) return { id: raced.id, name: raced.name, unit: raced.unit };
    throw new Error("server");
  }
  return made.data;
}

export async function recordPurchase(caller: CallerClient, userId: string, companyId: string, branchId: string, input: PurchaseInput): Promise<Purchase> {
  await allowed(caller, userId, companyId, branchId);
  const [boxes, settings] = await Promise.all([openCashBoxes(companyId, branchId), savedBranchSettings(branchId)]);
  if (purchaseProblem(input, boxes)) {
    // A cash box that closed or was emptied since the screen loaded is its own answer, so the user can pick another.
    const withoutCash = { ...input, payments: input.payments.filter((payment) => payment.method !== "cash") };
    throw new Error(input.payments.some((payment) => payment.method === "cash" && payment.shiftId) && !purchaseProblem(withoutCash, boxes) ? "cash_box" : "purchase_invalid");
  }
  const totals = purchaseTotals(input.lines, input);
  if (Math.round(totals.total * 100) !== Math.round(input.expectedTotal * 100)) throw new Error("purchase_changed");

  const { data, error } = await posAdmin().rpc("record_material_purchase", {
    p_user_id: userId,
    p_company_id: companyId,
    p_branch_id: branchId,
    p_purchase: {
      client_request_id: input.requestId,
      supplier_name: input.supplierName.trim(),
      purchase_date: input.purchaseDate,
      currency: settings.currency,
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax_percent: input.taxPercent,
      prices_include_tax: input.lines.every((line) => line.taxIncluded),
      tax_total: totals.tax,
      total: totals.total,
      items: input.lines.map((line) => ({ material_id: line.materialId, unit: line.unit, quantity: line.quantity, amount: line.amount, tax_included: line.taxIncluded })),
      payments: input.payments.map((payment) => ({
        method: payment.method,
        amount: payment.amount,
        reference: payment.reference.trim(),
        ...(payment.method === "cash" ? { shift_id: payment.shiftId } : {}),
      })),
    },
  });
  if (error || !data) {
    const known = (["purchase_invalid", "purchase_changed"] as const).find((kind) => error?.message.includes(kind));
    const kind = known ?? (error?.message.includes("cash_box_closed") ? "cash_box" : null);
    if (!kind) console.error("record_material_purchase failed", error?.message);
    throw new Error(kind ?? "server");
  }
  const saved = (await purchasesByIds([data.id]))[0];
  if (!saved) throw new Error("server");
  return saved;
}

/** Pays some or all of what a saved purchase still owes its supplier. Cash comes out of an open shift of the purchase's own branch. */
export async function payPurchase(caller: CallerClient, userId: string, companyId: string, purchaseId: string, input: PurchasePayInput): Promise<Purchase> {
  await requireScreen(caller, userId, companyId, "purchases");
  const db = posAdmin();
  const found = await db.from("purchases").select("id, branch_id, total, paid_total").eq("id", purchaseId).eq("company_id", companyId).maybeSingle();
  if (found.error) throw new Error("server");
  if (!found.data) throw new Error("purchase_invalid");
  await requireBranchAccess(caller, companyId, found.data.branch_id);
  const repeated = await db.from("purchase_payments").select("id").eq("purchase_id", purchaseId).eq("client_request_id", input.requestId).maybeSingle();
  if (repeated.error) throw new Error("server");
  if (!repeated.data) {
    const boxes = await openCashBoxes(companyId, found.data.branch_id);
    const due = purchaseDue(Number(found.data.total), [{ amount: Number(found.data.paid_total) }]);
    if (purchasePaymentProblem(due, input, boxes)) {
      const cashOnly = input.method === "cash" && input.shiftId && !purchasePaymentProblem(due, { ...input, method: "visa" }, boxes);
      throw new Error(cashOnly ? "cash_box" : Math.round(input.amount * 100) > Math.round(due * 100) ? "purchase_changed" : "purchase_invalid");
    }
    const { data, error } = await db.rpc("pay_purchase", {
      p_user_id: userId,
      p_company_id: companyId,
      p_purchase_id: purchaseId,
      p_payment: { client_request_id: input.requestId, method: input.method, amount: input.amount, reference: input.reference.trim(), ...(input.method === "cash" ? { shift_id: input.shiftId } : {}) },
    });
    if (error || !data) {
      const known = (["purchase_invalid", "purchase_changed"] as const).find((kind) => error?.message.includes(kind));
      const kind = known ?? (error?.message.includes("cash_box_closed") ? "cash_box" : null);
      if (!kind) console.error("pay_purchase failed", error?.message);
      throw new Error(kind ?? "server");
    }
  }
  const saved = (await purchasesByIds([purchaseId]))[0];
  if (!saved) throw new Error("server");
  return saved;
}

/** The saved purchase a file is added to or removed from, after the caller's screen and its own branch are checked. */
async function ownPurchase(caller: CallerClient, userId: string, companyId: string, purchaseId: string): Promise<void> {
  await requireScreen(caller, userId, companyId, "purchases");
  const found = await posAdmin().from("purchases").select("id, branch_id").eq("id", purchaseId).eq("company_id", companyId).maybeSingle();
  if (found.error) throw new Error("server");
  if (!found.data) throw new Error("purchase_invalid");
  await requireBranchAccess(caller, companyId, found.data.branch_id);
}

/** Keeps a photo or PDF of the supplier's bill with a saved purchase. */
export async function attachPurchaseFile(caller: CallerClient, userId: string, companyId: string, purchaseId: string, file: { name: string; type: string; bytes: Uint8Array }): Promise<Purchase> {
  await ownPurchase(caller, userId, companyId, purchaseId);
  const db = posAdmin();
  const kept = await db.from("purchase_attachments").select("id").eq("purchase_id", purchaseId);
  if (kept.error) throw new Error("server");
  const extension = EXTENSIONS[file.type];
  if (attachmentProblem({ type: file.type, size: file.bytes.byteLength }, kept.data.length) || !extension || !attachmentMatches(file.type, file.bytes)) throw new Error("attachment_invalid");
  const name = file.name.replace(/[\\/\u0000-\u001f]/g, " ").trim().slice(0, 120) || `Attachment.${extension}`;
  const path = `${companyId}/${purchaseId}/${crypto.randomUUID()}.${extension}`;
  const uploaded = await supabaseAdmin.storage.from(BUCKET).upload(path, file.bytes, { contentType: file.type, upsert: false });
  if (uploaded.error) {
    console.error("purchase attachment upload failed", uploaded.error.message);
    throw new Error("server");
  }
  const saved = await db.from("purchase_attachments").insert({ purchase_id: purchaseId, company_id: companyId, path, file_name: name, content_type: file.type, size_bytes: file.bytes.byteLength, created_by: userId });
  if (saved.error) {
    // The file without its record would never be shown: take it back out.
    await supabaseAdmin.storage.from(BUCKET).remove([path]);
    throw new Error("server");
  }
  const purchase = (await purchasesByIds([purchaseId]))[0];
  if (!purchase) throw new Error("server");
  return purchase;
}

/** Takes an attachment off a saved purchase. One that is already gone is not a failure. */
export async function removePurchaseAttachment(caller: CallerClient, userId: string, companyId: string, purchaseId: string, attachmentId: string): Promise<Purchase> {
  await ownPurchase(caller, userId, companyId, purchaseId);
  const db = posAdmin();
  const removed = await db.from("purchase_attachments").delete().eq("id", attachmentId).eq("purchase_id", purchaseId).eq("company_id", companyId).select("path");
  if (removed.error) throw new Error("server");
  const paths = removed.data.map((row) => row.path);
  if (paths.length > 0) {
    const gone = await supabaseAdmin.storage.from(BUCKET).remove(paths);
    if (gone.error) console.error("purchase attachment file was not removed", gone.error.message);
  }
  const purchase = (await purchasesByIds([purchaseId]))[0];
  if (!purchase) throw new Error("server");
  return purchase;
}

/** The purchases of a date range: every branch of the company for its admin, the open branch otherwise. */
export async function listPurchases(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchId: string,
  filter: { from: string; to: string },
): Promise<Purchase[]> {
  await allowed(caller, userId, companyId, branchId);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!day.test(filter.from) || !day.test(filter.to) || filter.from > filter.to) throw new Error("server");
  const db = posAdmin();
  const member = await db.from("user_companies").select("role").eq("user_id", userId).eq("company_id", companyId).eq("active", true).maybeSingle();
  if (member.error) throw new Error("server");
  let query = db.from("purchases").select("id").eq("company_id", companyId).gte("purchase_date", filter.from).lte("purchase_date", filter.to);
  if (member.data?.role !== "admin") query = query.eq("branch_id", branchId);
  const found = await query.order("purchase_date", { ascending: false }).limit(500);
  if (found.error) throw new Error("server");
  return purchasesByIds(found.data.map((row) => row.id));
}

/** What the app's Purchase screen needs to start: the raw materials, the UOMs, the cash boxes and the branch's tax and currency. */
export async function purchaseSetup(caller: CallerClient, userId: string, companyId: string, branchId: string) {
  await allowed(caller, userId, companyId, branchId);
  const [materials, cashBoxes, settings] = await Promise.all([materialsOf(companyId), openCashBoxes(companyId, branchId), savedBranchSettings(branchId)]);
  return { materials, units: [...PURCHASE_UNITS], cashBoxes, taxPercent: settings.taxPercent, currency: settings.currency };
}

/**
 * The purchases dated within these days in these branches, for the app's Report; null for a user who may not open
 * Purchase. The caller has already checked who may see those branches.
 */
export async function purchasesInBranches(
  caller: CallerClient,
  userId: string,
  companyId: string,
  branchIds: string[],
  fromDay: string,
  toDay: string,
): Promise<{ id: string; branchId: string; purchaseNumber: string; purchaseDate: string; supplierName: string; total: number; paid: number }[] | null> {
  try {
    await requireScreen(caller, userId, companyId, "purchases");
  } catch (problem) {
    if (problem instanceof Error && problem.message === "forbidden") return null;
    throw problem;
  }
  if (branchIds.length === 0) return [];
  const found = await posAdmin()
    .from("purchases")
    .select("id, branch_id, purchase_number, purchase_date, supplier_name, total, paid_total")
    .eq("company_id", companyId)
    .in("branch_id", branchIds)
    .gte("purchase_date", fromDay)
    .lte("purchase_date", toDay)
    .order("purchase_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
  if (found.error) throw new Error("server");
  return found.data.map((row) => ({
    id: row.id,
    branchId: row.branch_id,
    purchaseNumber: row.purchase_number,
    purchaseDate: row.purchase_date,
    supplierName: row.supplier_name,
    total: Number(row.total),
    paid: Number(row.paid_total),
  }));
}
