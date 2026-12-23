import * as Crypto from "expo-crypto";
import { Redirect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Dropdown } from "@/components/Dropdown";
import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { ReceiptRow } from "@/components/ReceiptRow";
import { Toggle } from "@/components/native/Toggle";
import { Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { addPosPurchaseItem, attachPosPurchaseFile, getPosPurchaseSetup, recordPosPurchase, type GetPosPurchaseSetupOutput } from "@/lib/api.gen";
import { readable } from "@/lib/layout";
import { pickBillPhoto, type BillPhoto } from "@/lib/pos/bill-pick";
import { PURCHASE_ATTACHMENTS_MAX, PURCHASE_METHODS, materialProblem, paymentMethodLabel, purchaseDue, purchaseProblem, purchaseTotals, unitPrice, type PurchaseInput, type PurchaseMethod } from "@/lib/pos/purchases";
import { usePos } from "@/lib/pos/store";
import { problemCode, problemText } from "@/lib/pos/till";
import { space } from "@/lib/theme";

type Setup = GetPosPurchaseSetupOutput;
type Material = Setup["materials"][number];
type Line = { key: number; material: Material; unit: string; quantity: string; amount: string; taxIncluded: boolean };
type Payment = { key: number; method: PurchaseMethod; amount: string; reference: string; shiftId: string };
const number = (typed: string) => (typed.trim() === "" ? 0 : Number(typed.replace(",", ".")));
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const FOUND_MAX = 6;

// New purchase: the supplier's name, the date and the raw materials bought (milk, beans, tissue), each with its UOM,
// quantity and total amount; the unit price is worked out. Below them one discount, the tax and how it was paid.
// The server adds it up again and takes cash out of the chosen cash box.
export default function PurchaseScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pos = usePos();
  const toast = useToast();
  const companyId = pos.company?.id;
  const branchId = pos.branch?.id;
  const [setup, setSetup] = useState<Setup | { problem: string } | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState("");
  const [taxPercent, setTaxPercent] = useState<string | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [adding, setAdding] = useState<{ name: string; unit: string; busy: boolean } | null>(null);
  const [photos, setPhotos] = useState<(BillPhoto & { key: number })[]>([]);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(1);
  // One request id per attempt at the same purchase, so a retry after a lost reply saves it once.
  const attempt = useRef<{ key: string; id: string } | null>(null);

  const load = useCallback(async () => {
    if (!companyId || !branchId) return;
    setSetup(null);
    try {
      setSetup(await getPosPurchaseSetup({ companyId, branchId }));
    } catch (failure) {
      setSetup({ problem: problemText(failure) });
    }
  }, [companyId, branchId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!pos.user || !pos.branch || !pos.isAdmin || !companyId || !branchId) return <Redirect href="/" />;
  if (setup === null) return <View className="flex-1 bg-background"><SkeletonRows count={6} /></View>;
  if ("problem" in setup) {
    return <View className="flex-1 bg-background"><LoadProblem message={`Purchase could not be opened. ${setup.problem}`} onRetry={() => void load()} /></View>;
  }

  const money = (value: number) => `${setup.currency} ${value.toFixed(2)}`;
  const tax = taxPercent ?? String(setup.taxPercent);
  const input: Omit<PurchaseInput, "expectedTotal" | "requestId"> = {
    supplierName,
    purchaseDate: purchaseDate.trim(),
    discount: number(discount),
    taxPercent: number(tax),
    lines: lines.map((line) => ({ materialId: line.material.id, unit: line.unit, quantity: number(line.quantity), amount: number(line.amount), taxIncluded: line.taxIncluded })),
    payments: payments.map((payment) => ({
      method: payment.method,
      amount: number(payment.amount),
      reference: payment.reference,
      ...(payment.method === "cash" && payment.shiftId ? { shiftId: payment.shiftId } : {}),
    })),
  };
  const totals = purchaseTotals(input.lines.map((line) => ({ amount: line.amount || 0, taxIncluded: line.taxIncluded })), { discount: input.discount || 0, taxPercent: input.taxPercent || 0 });
  const due = purchaseDue(totals.total, input.payments.map((payment) => ({ amount: payment.amount || 0 })));
  const words = search.trim().toLowerCase();
  const found = words ? setup.materials.filter((item) => item.name.toLowerCase().includes(words)) : setup.materials;

  const addLine = (material: Material) => {
    setProblem("");
    setSearch("");
    setLines((rows) => [...rows, { key: nextKey.current++, material, unit: material.unit, quantity: "", amount: "", taxIncluded: false }]);
  };
  const changeLine = (key: number, change: Partial<Line>) => {
    setProblem("");
    setLines((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  };
  const changePayment = (key: number, change: Partial<Payment>) => {
    setProblem("");
    setPayments((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  };
  const addPayment = () =>
    setPayments((rows) => [
      ...rows,
      { key: nextKey.current++, method: "cash", amount: due > 0 ? due.toFixed(2) : "", reference: "", shiftId: setup.cashBoxes.length === 1 ? (setup.cashBoxes[0]?.shiftId ?? "") : "" },
    ]);

  const saveNewMaterial = async () => {
    if (!adding || adding.busy) return;
    const bad = materialProblem(adding.name, adding.unit);
    if (bad) return setProblem(bad);
    setProblem("");
    setAdding({ ...adding, busy: true });
    try {
      const { material } = await addPosPurchaseItem({ companyId, branchId, name: adding.name.trim(), unit: adding.unit });
      setSetup({ ...setup, materials: [...setup.materials.filter((item) => item.id !== material.id), material].sort((a, b) => a.name.localeCompare(b.name)) });
      setAdding(null);
      addLine(material);
      toast.show({ message: "Raw material added." });
    } catch (failure) {
      setAdding({ ...adding, busy: false });
      setProblem(problemText(failure));
    }
  };

  const save = async () => {
    if (saving) return;
    const bad = purchaseProblem(input, setup.cashBoxes);
    if (bad) return setProblem(bad);
    const key = JSON.stringify(input);
    if (attempt.current?.key !== key) attempt.current = { key, id: Crypto.randomUUID() };
    setSaving(true);
    setProblem("");
    try {
      const saved = await recordPosPurchase({ companyId, branchId, ...input, supplierName: supplierName.trim(), expectedTotal: totals.total, requestId: attempt.current.id });
      attempt.current = null;
      // Cash may have left this user's own cash box.
      void pos.checkShift();
      // The purchase is saved from here on: a picture that fails is reported, never a reason to save it again.
      let missed = 0;
      for (const { key: _key, ...photo } of photos) {
        try {
          await attachPosPurchaseFile({ companyId, purchaseId: saved.id, ...photo });
        } catch {
          missed += 1;
        }
      }
      toast.show({ message: missed > 0 ? `Purchase ${saved.purchaseNumber} saved, but a picture was not added. Add it from the list.` : `Purchase ${saved.purchaseNumber} saved.` });
      router.back();
    } catch (failure) {
      setSaving(false);
      setProblem(problemText(failure));
      // The cash box closed or was emptied meanwhile: show the boxes as they are now.
      if (problemCode(failure) === "cash_box") {
        try {
          const fresh = await getPosPurchaseSetup({ companyId, branchId });
          setSetup({ ...setup, cashBoxes: fresh.cashBoxes });
        } catch {
          // The message above already says what to do.
        }
      }
    }
  };

  const addPhoto = async () => {
    if (picking) return;
    setPicking(true);
    const picked = await pickBillPhoto();
    setPicking(false);
    if (picked.ok) {
      setProblem("");
      setPhotos((rows) => [...rows, { ...picked.photo, key: nextKey.current++ }]);
    } else if (picked.problem) setProblem(picked.problem);
  };

  const field = "min-h-[52px] text-[17px]";
  const label = "text-[15px] leading-[20px] text-muted-foreground";
  const alert = problem ? (
    <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
      {problem}
    </Text>
  ) : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <FlatList
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.stack, paddingBottom: insets.bottom + space.group, gap: space.item }}
        data={lines}
        keyExtractor={(line) => String(line.key)}
        ListHeaderComponent={
          <View>
            <Section title="Purchase header">
              <Input accessibilityLabel="Supplier name" placeholder="Supplier name" value={supplierName} maxLength={120} onChangeText={(text) => { setSupplierName(text); setProblem(""); }} className={field} />
              <View className="gap-stack">
                <Text className={label}>Date (year-month-day)</Text>
                <Input accessibilityLabel="Date" placeholder="2026-12-23" value={purchaseDate} maxLength={10} autoCorrect={false} onChangeText={(text) => { setPurchaseDate(text); setProblem(""); }} className={field} />
              </View>
            </Section>

            <Section title="Raw materials" hint={lines.length === 0 ? "Tap what you bought, such as milk, beans or tissue, then enter its quantity and total amount." : undefined}>
              <Input accessibilityLabel="Search raw materials" placeholder="Search raw materials" value={search} autoCorrect={false} onChangeText={setSearch} className={field} />
              {found.slice(0, FOUND_MAX).map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${item.name}`}
                  onPress={() => addLine(item)}
                  className="min-h-[52px] flex-row items-center gap-item rounded-control bg-secondary px-inset py-stack active:opacity-80"
                >
                  <Text className="flex-1 text-[17px] font-semibold leading-[22px]">{item.name}</Text>
                  <Text className={label}>{item.unit}</Text>
                </Pressable>
              ))}
              {found.length > FOUND_MAX ? <Text className={label}>{`${found.length - FOUND_MAX} more match. Type more to narrow.`}</Text> : null}
              {found.length === 0 ? <Text className={label}>{words ? "No raw material matches." : "No raw materials yet. Add the first with New raw material."}</Text> : null}
              {!adding ? (
                <Button
                  variant="tinted"
                  onPress={() => {
                    setProblem("");
                    setAdding({ name: search.trim(), unit: setup.units[0] ?? "Piece", busy: false });
                  }}
                  className="min-h-[48px]"
                >
                  New raw material
                </Button>
              ) : (
                <View className="gap-item rounded-control bg-secondary p-inset">
                  <Text className="text-[17px] font-semibold leading-[22px]">New raw material</Text>
                  <Input accessibilityLabel="Raw material name" placeholder="Name" value={adding.name} maxLength={120} onChangeText={(text) => setAdding({ ...adding, name: text })} className={`${field} bg-background`} />
                  <Dropdown label="UOM" value={adding.unit} options={setup.units.map((unit) => ({ label: unit, onPress: () => setAdding({ ...adding, unit }) }))} />
                  <View className="flex-row gap-item">
                    <Button variant="ghost" onPress={() => setAdding(null)} disabled={adding.busy} className="min-h-[48px] flex-1">
                      Cancel
                    </Button>
                    <Button onPress={() => void saveNewMaterial()} disabled={adding.busy} className={`min-h-[48px] flex-1 ${adding.busy ? "opacity-60" : ""}`}>
                      {adding.busy ? "Adding…" : "Add raw material"}
                    </Button>
                  </View>
                </View>
              )}
            </Section>
            {lines.length > 0 ? <Text className="mt-group text-[15px] font-semibold leading-[20px] text-muted-foreground">On this purchase</Text> : null}
          </View>
        }
        renderItem={({ item: line }) => {
          const price = unitPrice(number(line.quantity), number(line.amount));
          return (
            <View className="gap-stack rounded-control bg-secondary px-inset py-item">
              <Text className="text-[17px] font-semibold leading-[22px]">{line.material.name}</Text>
              <Dropdown label="UOM" value={line.unit} options={setup.units.map((unit) => ({ label: unit, onPress: () => changeLine(line.key, { unit }) }))} />
              <View className="flex-row gap-stack">
                <Input accessibilityLabel={`Qty of ${line.material.name}`} placeholder="Qty" keyboardType="decimal-pad" value={line.quantity} onChangeText={(text) => changeLine(line.key, { quantity: text })} className="min-h-[48px] flex-1 bg-background text-[17px]" />
                <Input accessibilityLabel={`Total amount of ${line.material.name}`} placeholder="Total amount" keyboardType="decimal-pad" value={line.amount} onChangeText={(text) => changeLine(line.key, { amount: text })} className="min-h-[48px] flex-1 bg-background text-[17px]" />
              </View>
              <Toggle label="Tax included" value={line.taxIncluded} onChange={(taxIncluded) => changeLine(line.key, { taxIncluded })} />
              <ReceiptRow label="Unit price" value={price > 0 ? money(price) : "—"} />
              <Button variant="ghost" accessibilityLabel={`Remove ${line.material.name}`} onPress={() => setLines((rows) => rows.filter((row) => row.key !== line.key))} className="min-h-[44px] self-start">
                Remove
              </Button>
            </View>
          );
        }}
        ListFooterComponent={
          <View>
            <Section title="Tax and discount">
              <Input accessibilityLabel="Discount" placeholder="Discount (optional)" keyboardType="decimal-pad" value={discount} onChangeText={(text) => { setDiscount(text); setProblem(""); }} className={field} />
              <View className="gap-stack">
                <Text className={label}>Tax %</Text>
                <Input accessibilityLabel="Tax %" keyboardType="decimal-pad" value={tax} onChangeText={(text) => { setTaxPercent(text); setProblem(""); }} className={field} />
              </View>
              <Text className={label}>Switch Tax included on for a line whose amount already contains the tax; on the other lines the tax is added on top.</Text>
              <ReceiptRow label="Total" value={money(totals.subtotal)} />
              {totals.discount > 0 ? <ReceiptRow label="Discount" value={`- ${money(totals.discount)}`} /> : null}
              <ReceiptRow label="Tax" value={money(totals.tax)} />
              <ReceiptRow label="Net Total" value={money(totals.total)} strong />
            </Section>

            <Section title="Payments" hint="Cash is taken out of the cash box you choose and shows on that cashier's shift. What is not paid stays due to the supplier.">
              {payments.map((payment, index) => (
                <View key={payment.key} className="gap-item rounded-control bg-secondary p-inset">
                  <Dropdown
                    label={`Payment ${index + 1}`}
                    value={paymentMethodLabel(payment.method)}
                    options={PURCHASE_METHODS.map((method) => ({ label: paymentMethodLabel(method), onPress: () => changePayment(payment.key, { method }) }))}
                  />
                  <Input accessibilityLabel={`Amount of payment ${index + 1}`} placeholder="Amount" keyboardType="decimal-pad" value={payment.amount} onChangeText={(text) => changePayment(payment.key, { amount: text })} className={`${field} bg-background`} />
                  {payment.method === "cash" ? (
                    setup.cashBoxes.length === 0 ? (
                      <Text className="text-[15px] leading-[20px] text-destructive">No shift is open in this branch, so no cash box can pay.</Text>
                    ) : (
                      <Dropdown
                        label="Cash box"
                        value={(() => {
                          const box = setup.cashBoxes.find((item) => item.shiftId === payment.shiftId);
                          return box ? `${box.cashierName} · holds ${money(box.cash)}` : "Choose the cash box";
                        })()}
                        options={setup.cashBoxes.map((box) => ({ label: `${box.cashierName} · holds ${money(box.cash)}`, onPress: () => changePayment(payment.key, { shiftId: box.shiftId }) }))}
                      />
                    )
                  ) : (
                    <Input accessibilityLabel={`Reference of payment ${index + 1}`} placeholder="Reference (optional)" value={payment.reference} maxLength={60} autoCorrect={false} onChangeText={(text) => changePayment(payment.key, { reference: text })} className={`${field} bg-background`} />
                  )}
                  <Button variant="ghost" onPress={() => setPayments((rows) => rows.filter((row) => row.key !== payment.key))} className="min-h-[44px] self-start">
                    Remove payment
                  </Button>
                </View>
              ))}
              <Button variant="tinted" onPress={addPayment} disabled={payments.length >= 20} className="min-h-[48px]">
                Add payment
              </Button>
              <ReceiptRow label="Paid" value={money(totals.total - due)} />
              <ReceiptRow label="Due to supplier" value={money(due)} strong />
            </Section>
            <Section title="Attachments" hint="A picture of the supplier's bill. Optional.">
              {photos.map((photo) => (
                <View key={photo.key} className="flex-row items-center gap-item rounded-control bg-secondary px-inset py-stack">
                  <Text numberOfLines={1} className="flex-1 text-[17px] leading-[22px]">{photo.name}</Text>
                  <Button variant="ghost" accessibilityLabel={`Remove ${photo.name}`} onPress={() => setPhotos((rows) => rows.filter((row) => row.key !== photo.key))} disabled={saving} className="min-h-[44px]">
                    Remove
                  </Button>
                </View>
              ))}
              {photos.length < PURCHASE_ATTACHMENTS_MAX ? (
                <Button variant="tinted" onPress={() => void addPhoto()} disabled={picking || saving} className="min-h-[48px]">
                  Add picture
                </Button>
              ) : null}
            </Section>
            {alert}
            <Button onPress={() => void save()} disabled={saving} className={`mt-group min-h-[52px] ${saving ? "opacity-60" : ""}`}>
              {saving ? "Saving…" : "Save purchase"}
            </Button>
          </View>
        }
      />
    </KeyboardAvoidingView>
  );
}
