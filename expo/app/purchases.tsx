import * as Crypto from "expo-crypto";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Dropdown } from "@/components/Dropdown";
import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { ReceiptRow } from "@/components/ReceiptRow";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { attachPosPurchaseFile, getPosPurchaseSetup, listPosPurchases, payPosPurchase, removePosPurchaseFile, type GetPosPurchaseSetupOutput, type ListPosPurchasesOutput } from "@/lib/api.gen";
import { readable } from "@/lib/layout";
import { pickBillPhoto } from "@/lib/pos/bill-pick";
import { PURCHASE_ATTACHMENTS_MAX, PURCHASE_METHODS, paymentMethodLabel, purchaseDue, purchasePaymentProblem, type PurchaseMethod } from "@/lib/pos/purchases";
import { usePos } from "@/lib/pos/store";
import { problemCode, problemText } from "@/lib/pos/till";
import { space } from "@/lib/theme";

type Purchase = ListPosPurchasesOutput["purchases"][number];
type CashBox = GetPosPurchaseSetupOutput["cashBoxes"][number];
/** The payment being entered for one purchase that still has an amount due. `boxes` is null while they load. */
type Paying = { id: string; method: PurchaseMethod; amount: string; shiftId: string; boxes: CashBox[] | null; busy: boolean; problem: string };
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

// Purchase: what the branch bought from suppliers in the last 30 days, newest first. A row opens its items and payments.
// A purchase with an amount still due carries a Pay button, also when part of it is already paid.
export default function PurchasesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pos = usePos();
  const [state, setState] = useState<{ purchases: Purchase[] } | { problem: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<Paying | null>(null);
  // The purchase whose attachments are being changed; `confirm` is the attachment asked about before it is removed.
  const [filing, setFiling] = useState<{ id: string; busy: boolean; problem: string; confirm: string | null } | null>(null);
  const toast = useToast();
  // One request id per attempt at the same payment, so a retry after a lost reply pays once.
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const companyId = pos.company?.id;
  const branchId = pos.branch?.id;

  const load = useCallback(async () => {
    if (!companyId || !branchId) return;
    setState(null);
    const to = new Date();
    const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 29);
    try {
      setState(await listPosPurchases({ companyId, branchId, from: dayKey(from), to: dayKey(to) }));
    } catch (problem) {
      setState({ problem: problemText(problem) });
    }
  }, [companyId, branchId]);
  // Coming back from a new purchase shows it at the top.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!pos.user || !pos.branch || !pos.isAdmin) return <Redirect href="/" />;
  const purchases = state && "purchases" in state ? state.purchases : [];

  const loadBoxes = async (purchase: Purchase) => {
    if (!companyId) return;
    try {
      // The cash boxes of the purchase's own branch: an admin sees every branch's purchases.
      const { cashBoxes } = await getPosPurchaseSetup({ companyId, branchId: purchase.branchId });
      setPaying((now) => (now?.id === purchase.id ? { ...now, boxes: cashBoxes, shiftId: cashBoxes.length === 1 ? (cashBoxes[0]?.shiftId ?? "") : cashBoxes.some((box) => box.shiftId === now.shiftId) ? now.shiftId : "" } : now));
    } catch (failure) {
      setPaying((now) => (now?.id === purchase.id ? { ...now, boxes: [], problem: problemText(failure) } : now));
    }
  };
  const startPaying = (purchase: Purchase) => {
    setOpen(purchase.id);
    setPaying({ id: purchase.id, method: "cash", amount: purchaseDue(purchase.total, [{ amount: purchase.paid }]).toFixed(2), shiftId: "", boxes: null, busy: false, problem: "" });
    void loadBoxes(purchase);
  };
  const pay = async (purchase: Purchase) => {
    if (!paying || paying.busy || !companyId) return;
    const typed = paying.amount.trim();
    const payment = { method: paying.method, amount: typed === "" ? 0 : Number(typed.replace(",", ".")), reference: "", ...(paying.method === "cash" && paying.shiftId ? { shiftId: paying.shiftId } : {}) };
    const bad = purchasePaymentProblem(purchaseDue(purchase.total, [{ amount: purchase.paid }]), payment, paying.boxes ?? []);
    if (bad) return setPaying({ ...paying, problem: bad });
    const key = JSON.stringify([purchase.id, payment]);
    if (attempt.current?.key !== key) attempt.current = { key, id: Crypto.randomUUID() };
    setPaying({ ...paying, busy: true, problem: "" });
    try {
      const saved = await payPosPurchase({ companyId, purchaseId: purchase.id, ...payment, requestId: attempt.current.id });
      attempt.current = null;
      setState((now) => (now && "purchases" in now ? { purchases: now.purchases.map((item) => (item.id === saved.id ? saved : item)) } : now));
      setPaying(null);
      // Cash may have left this user's own cash box.
      void pos.checkShift();
      toast.show({ message: `Payment saved on ${saved.purchaseNumber}.` });
    } catch (failure) {
      const code = problemCode(failure);
      setPaying((now) => (now ? { ...now, busy: false, problem: code === "purchase_changed" ? "What is due changed since you looked. Pull the list again." : problemText(failure) } : now));
      if (code === "cash_box") void loadBoxes(purchase);
      if (code === "purchase_changed") void load();
    }
  };

  const keep = (saved: Purchase) => setState((now) => (now && "purchases" in now ? { purchases: now.purchases.map((item) => (item.id === saved.id ? saved : item)) } : now));
  const addPhoto = async (purchase: Purchase) => {
    if (!companyId || filing?.busy) return;
    const picked = await pickBillPhoto();
    if (!picked.ok) return setFiling(picked.problem ? { id: purchase.id, busy: false, problem: picked.problem, confirm: null } : null);
    setFiling({ id: purchase.id, busy: true, problem: "", confirm: null });
    try {
      keep(await attachPosPurchaseFile({ companyId, purchaseId: purchase.id, ...picked.photo }));
      setFiling(null);
      toast.show({ message: "Attachment added." });
    } catch (failure) {
      setFiling({ id: purchase.id, busy: false, problem: problemText(failure), confirm: null });
    }
  };
  const removeFile = async (purchase: Purchase, attachmentId: string) => {
    if (!companyId || filing?.busy) return;
    // A removed picture cannot be brought back, so the first tap only asks.
    if (filing?.id !== purchase.id || filing.confirm !== attachmentId) return setFiling({ id: purchase.id, busy: false, problem: "", confirm: attachmentId });
    setFiling({ id: purchase.id, busy: true, problem: "", confirm: null });
    try {
      keep(await removePosPurchaseFile({ companyId, purchaseId: purchase.id, attachmentId }));
      setFiling(null);
      toast.show({ message: "Attachment removed." });
    } catch (failure) {
      setFiling({ id: purchase.id, busy: false, problem: problemText(failure), confirm: null });
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
    <View className="flex-1 bg-background">
      <FlatList
        keyboardShouldPersistTaps="handled"
        data={purchases}
        keyExtractor={(item) => item.id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.group, paddingBottom: insets.bottom + 52 + space.group * 2, gap: space.item }}
        ListHeaderComponent={
          <Text className="mb-stack text-[15px] leading-[20px] text-muted-foreground">{`${pos.branch.name} · last 30 days`}</Text>
        }
        ListEmptyComponent={
          state === null ? (
            <SkeletonRows count={5} />
          ) : "problem" in state ? (
            <LoadProblem message={`The purchases could not be loaded. ${state.problem}`} onRetry={() => void load()} />
          ) : (
            <Text className="pt-group text-center text-[17px] leading-[24px] text-muted-foreground">
              No purchases yet. What you buy from a supplier is entered with New purchase.
            </Text>
          )
        }
        renderItem={({ item }) => {
          const money = (value: number) => `${item.currency} ${value.toFixed(2)}`;
          const due = purchaseDue(item.total, [{ amount: item.paid }]);
          const shown = open === item.id;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: shown }}
              accessibilityLabel={`${item.purchaseNumber}, ${item.supplierName}`}
              onPress={() => setOpen(shown ? null : item.id)}
              className="gap-stack rounded-control bg-secondary px-inset py-item active:opacity-80"
            >
              <View className="flex-row items-baseline gap-item">
                <Text numberOfLines={1} className="flex-1 text-[17px] font-semibold leading-[22px]">{item.supplierName}</Text>
                <Text className="text-[17px] font-semibold leading-[22px]" style={{ fontVariant: ["tabular-nums"] }}>{money(item.total)}</Text>
              </View>
              <Text className="text-[15px] leading-[20px] text-muted-foreground">{`${item.purchaseNumber} · ${item.purchaseDate}${item.attachments.length > 0 ? ` · ${item.attachments.length} attached` : ""}`}</Text>
              {due > 0 ? (
                <View className="flex-row items-center gap-item">
                  <Text className="flex-1 text-[15px] leading-[20px] text-destructive">{`Due to supplier ${money(due)}`}</Text>
                  {paying?.id === item.id ? null : (
                    <Button accessibilityLabel={`Pay ${item.purchaseNumber}`} onPress={() => startPaying(item)} className="min-h-[44px] min-w-[88px]">
                      Pay
                    </Button>
                  )}
                </View>
              ) : null}
              {due > 0 && paying?.id === item.id ? (
                <View className="gap-item rounded-control bg-background p-inset">
                  <Dropdown
                    label="Paid by"
                    value={paymentMethodLabel(paying.method)}
                    options={PURCHASE_METHODS.map((method) => ({ label: paymentMethodLabel(method), onPress: () => setPaying({ ...paying, method, problem: "" }) }))}
                  />
                  <Input accessibilityLabel="Amount" placeholder="Amount" keyboardType="decimal-pad" value={paying.amount} onChangeText={(text) => setPaying({ ...paying, amount: text, problem: "" })} className="min-h-[52px] text-[17px]" />
                  {paying.method !== "cash" ? null : paying.boxes === null ? (
                    <Text className="text-[15px] leading-[20px] text-muted-foreground">Loading the cash boxes…</Text>
                  ) : paying.boxes.length === 0 ? (
                    <Text className="text-[15px] leading-[20px] text-destructive">No shift is open in this branch, so no cash box can pay.</Text>
                  ) : (
                    <Dropdown
                      label="Cash box"
                      value={(() => {
                        const box = paying.boxes.find((entry) => entry.shiftId === paying.shiftId);
                        return box ? `${box.cashierName} · holds ${money(box.cash)}` : "Choose the cash box";
                      })()}
                      options={paying.boxes.map((box) => ({ label: `${box.cashierName} · holds ${money(box.cash)}`, onPress: () => setPaying({ ...paying, shiftId: box.shiftId, problem: "" }) }))}
                    />
                  )}
                  {paying.problem ? (
                    <Text accessibilityRole="alert" className="text-[15px] leading-[20px] text-destructive">
                      {paying.problem}
                    </Text>
                  ) : null}
                  <View className="flex-row gap-item">
                    <Button variant="ghost" onPress={() => setPaying(null)} disabled={paying.busy} className="min-h-[48px] flex-1">
                      Cancel
                    </Button>
                    <Button onPress={() => void pay(item)} disabled={paying.busy} className={`min-h-[48px] flex-1 ${paying.busy ? "opacity-60" : ""}`}>
                      {paying.busy ? "Paying…" : "Pay"}
                    </Button>
                  </View>
                </View>
              ) : null}
              {shown ? (
                <View className="mt-stack gap-stack">
                  {item.lines.map((line, index) => (
                    <ReceiptRow key={index} label={`${line.quantity} ${line.unit} × ${line.name}${line.taxIncluded ? " · tax included" : ""}`} value={money(line.total)} />
                  ))}
                  <ReceiptRow label="Total" value={money(item.subtotal)} />
                  {item.discount > 0 ? <ReceiptRow label="Discount" value={`- ${money(item.discount)}`} /> : null}
                  {item.tax > 0 ? <ReceiptRow label={`Tax ${item.taxPercent}%`} value={money(item.tax)} /> : null}
                  <ReceiptRow label="Net Total" value={money(item.total)} />
                  {item.payments.map((payment, index) => (
                    <ReceiptRow
                      key={`pay-${index}`}
                      label={payment.cashBox ? `Cash from ${payment.cashBox}'s cash box` : `Paid by ${paymentMethodLabel(payment.method)}`}
                      value={money(payment.amount)}
                    />
                  ))}
                  <ReceiptRow label="Entered by" value={item.createdByName} />
                  <Text className="mt-stack text-[15px] font-semibold leading-[20px] text-muted-foreground">Attachments</Text>
                  {item.attachments.length === 0 ? <Text className="text-[15px] leading-[20px] text-muted-foreground">No attachment yet. Add a picture of the supplier's bill.</Text> : null}
                  {item.attachments.map((file) => {
                    const asked = filing?.id === item.id && filing.confirm === file.id;
                    return (
                      <View key={file.id} className="flex-row items-center gap-item">
                        <Pressable
                          accessibilityRole="link"
                          accessibilityLabel={`Open ${file.name}`}
                          onPress={() => void Linking.openURL(file.url).catch(() => toast.show({ message: "That attachment couldn't be opened." }))}
                          className="min-h-[44px] flex-1 justify-center active:opacity-70"
                        >
                          <Text numberOfLines={1} className="text-[17px] leading-[22px] text-primary underline">{file.name}</Text>
                        </Pressable>
                        <Button variant="ghost" accessibilityLabel={`Remove ${file.name}`} onPress={() => void removeFile(item, file.id)} disabled={filing?.busy === true} className="min-h-[44px]">
                          {asked ? "Remove for good?" : "Remove"}
                        </Button>
                      </View>
                    );
                  })}
                  {filing?.id === item.id && filing.problem ? (
                    <Text accessibilityRole="alert" className="text-[15px] leading-[20px] text-destructive">
                      {filing.problem}
                    </Text>
                  ) : null}
                  {item.attachments.length < PURCHASE_ATTACHMENTS_MAX ? (
                    <Button variant="tinted" onPress={() => void addPhoto(item)} disabled={filing?.busy === true} className={`min-h-[48px] ${filing?.id === item.id && filing.busy ? "opacity-60" : ""}`}>
                      {filing?.id === item.id && filing.busy ? "Adding…" : "Add picture"}
                    </Button>
                  ) : null}
                </View>
              ) : null}
            </Pressable>
          );
        }}
      />
      <View className="absolute inset-x-0 bottom-0 bg-background px-margin pt-stack" style={{ paddingBottom: insets.bottom + space.stack }}>
        <View style={readable}>
          <Button onPress={() => router.push("/purchase")} className="min-h-[52px]">
            New purchase
          </Button>
        </View>
      </View>
    </View>
    </KeyboardAvoidingView>
  );
}
