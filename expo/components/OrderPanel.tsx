import { packExpired, packLabel } from "@/lib/pos/lookup";
import { useLanguage } from "@/lib/i18n";
import { SymbolView } from "expo-symbols";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import Swipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ReceiptRow, TotalsBlock } from "@/components/ReceiptRow";
import { Chip } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { customerDisplay } from "@/lib/pos/customer-display";
import { discountRows, scrollShare } from "@/lib/pos/customer-screen";
import { useToast } from "@/components/ui/Toast";
import { success, tick } from "@/lib/haptics";
import { addCashNote, CASH_NOTE_VALUES, formatMoney, parseAmount, PAYMENT_METHODS, settlePayment } from "@/lib/pos/money";
import { MANAGER_NO_SHIFT, maySell } from "@/lib/pos/shift";
import { customerLabel, usePos } from "@/lib/pos/store";
import type { OrderLine, PaymentMethod } from "@/lib/pos/types";
import { symbolProps } from "@/lib/symbols";
import { hairline, space, useThemeColors } from "@/lib/theme";

const QTY_WIDTH = 112;
const AMOUNT_WIDTH = 76;

/**
 * The current order, laid out like the website's: customer, Item / Qty / Amount list, totals, then Discounts, Hold Order
 * and Checkout, which opens the payment step. It fills the Order screen on a phone, and on a wide
 * screen sits beside the menu (`beside`), where holding or paying leaves the cashier on the menu.
 */
export function OrderPanel({ beside = false }: { beside?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const toast = useToast();
  const pos = usePos();
  const arabicOn = useLanguage() === "ar";
  const methods = PAYMENT_METHODS.filter((item) => pos.settings.enabledPaymentMethods.includes(item.value));
  const [picked, setPicked] = useState<PaymentMethod | null>(null);
  const [given, setGiven] = useState("");
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState<"hold" | "pay" | null>(null);
  const [step, setStep] = useState<"items" | "pay">("items");

  const { order, totals } = pos;
  const currency = pos.settings.currency;
  const money = (value: number) => formatMoney(value, currency);
  // A pack past its expiry date is marked on its line.
  const today = new Date().toISOString().slice(0, 10);
  const method = methods.find((item) => item.value === picked)?.value ?? methods[0]?.value ?? null;
  const amount = parseAmount(given);
  const settled = method ? settlePayment(method, totals.total, amount) : null;
  const offerOn = new Map(totals.lineOffers.map((offer) => [offer.lineId, offer]));
  const discounts = discountRows(order, totals);
  const service = order.customer.takeaway ? "Takeaway" : (order.customer.table ?? "");

  const change = (line: OrderLine, index: number, quantity: number) => {
    tick();
    pos.setQuantity(line.id, quantity);
    if (quantity <= 0) toast.show({ message: `${line.name} removed`, action: { label: "Undo", onPress: () => pos.restore(line, index) } });
  };

  // Clearing cancels the whole order at once; Undo brings it back.
  const clear = () => {
    tick();
    const undo = pos.newOrder();
    setStep("items");
    setProblem("");
    // An earlier message, such as an item's own Undo, makes way so this one shows at once.
    toast.dismiss();
    toast.show({ message: "Order cleared", action: { label: "Undo", onPress: undo } });
  };

  const hold = async () => {
    if (busy) return;
    setBusy("hold");
    const result = await pos.hold();
    setBusy(null);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    toast.show({ message: "Order held" });
    if (!beside) router.back();
  };

  // The sale is saved by the server before the receipt shows; a payment is never assumed.
  const pay = async () => {
    if (!method || busy) return;
    setBusy("pay");
    setProblem("");
    const result = await pos.completeSale({ method, given: amount, reference });
    setBusy(null);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    success();
    setStep("items");
    // Print direct prints at once and stays on the till; otherwise the print slip shows.
    if (pos.settings.checkoutPrintMode === "direct") {
      if (!beside) router.back();
    } else if (beside) router.push("/sale");
    else router.replace("/sale");
  };

  const empty = order.lines.length === 0;
  const paying = step === "pay" && !empty;
  const count = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  const hasCustomer = Boolean(order.customer.name || order.customer.mobile);
  const pad = beside ? "px-inset" : "px-margin";
  const rule = { borderBottomWidth: hairline, borderBottomColor: c.border };

  // Beside the menu, the menu screen already makes room for the keyboard.
  const Frame = beside ? View : KeyboardAvoidingView;
  const shownProblem = problem || (settled && !settled.ok ? settled.problem : "") || (method ? "" : "Every payment method is switched off for this branch.");

  return (
    <Frame style={{ flex: 1 }} {...(beside ? null : { behavior: Platform.OS === "ios" ? ("padding" as const) : ("height" as const) })}>
      <View className="flex-1 bg-background">
        <View className={`${pad} flex-row items-center gap-item py-item`} style={rule}>
          <View className="flex-1">
            <Text accessibilityRole="header" className="text-[20px] font-bold leading-[25px]">
              Current order
            </Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">{count === 1 ? "1 item" : `${count} items`}</Text>
          </View>
          {empty ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear order"
              onPress={clear}
              disabled={busy !== null}
              className="min-h-[44px] min-w-[44px] flex-row items-center justify-center gap-inline rounded-control px-3 active:opacity-60"
              style={{ borderWidth: hairline, borderColor: c.destructive }}
            >
              <SymbolView {...symbolProps("trash")} size={18} tintColor={c.destructive} />
              <Text className="text-[15px] font-semibold leading-[20px] text-destructive">Clear</Text>
            </Pressable>
          )}
        </View>

        <View className={`${pad} min-h-[64px] flex-row items-center gap-item py-stack`} style={rule}>
          <View className="h-[40px] w-[40px] items-center justify-center rounded-full bg-primary/15">
            <SymbolView {...symbolProps("person")} size={20} tintColor={c.primary} />
          </View>
          <View className="flex-1">
            <Text className="text-[17px] font-semibold leading-[22px]">{customerLabel(order.customer)}</Text>
            {order.customer.mobile || service ? (
              <Text className="text-[15px] leading-[20px] text-muted-foreground">{[order.customer.mobile, service].filter(Boolean).join(", ")}</Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Customer Details, ${customerLabel(order.customer)}`}
            accessibilityState={{ disabled: !pos.shift }}
            disabled={!pos.shift}
            onPress={() => router.push("/customer")}
            className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control bg-card px-4 active:opacity-60"
            style={{ borderWidth: hairline, borderColor: c.border, opacity: pos.shift ? 1 : 0.45 }}
          >
            <Text className="text-[15px] font-semibold leading-[20px]">{hasCustomer ? (arabicOn ? "تغيير" : "Change") : "Add customer"}</Text>
          </Pressable>
        </View>

        {paying ? (
          <ScrollView className="flex-1" keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: beside ? space.inset : space.margin }}>
            <Text className="mb-item text-[15px] font-semibold leading-[20px] text-muted-foreground">Payment</Text>
            <View className="flex-row flex-wrap gap-stack">
              {methods.map((item) => (
                <Chip
                  key={item.value}
                  label={item.label}
                  selected={item.value === method}
                  onPress={() => {
                    setPicked(item.value);
                    setProblem("");
                  }}
                />
              ))}
            </View>
            {method === "cash" ? (
              <View className="mt-item gap-item">
                <Input
                  accessibilityLabel="Amount given"
                  placeholder={`Amount given (${money(totals.total)})`}
                  value={given}
                  onChangeText={(text) => {
                    setGiven(text);
                    setProblem("");
                  }}
                  keyboardType="decimal-pad"
                  className="min-h-[52px] text-[17px]"
                />
                {pos.settings.cashNoteButtons ? (
                  <View className="flex-row flex-wrap gap-stack">
                    {CASH_NOTE_VALUES[currency].map((note) => (
                      <Chip key={note} label={`+ ${note}`} onPress={() => setGiven(addCashNote(given, note))} />
                    ))}
                    <Chip label="Clear" onPress={() => setGiven("")} />
                  </View>
                ) : null}
                {settled?.ok ? <ReceiptRow label="Change" value={money(settled.change)} /> : null}
              </View>
            ) : null}
            {method === "bank_transfer" ? (
              <Input accessibilityLabel="Mada reference" placeholder="Reference (optional)" value={reference} onChangeText={setReference} autoCorrect={false} className="mt-item min-h-[52px] text-[17px]" />
            ) : null}
          </ScrollView>
        ) : (
          <>
            <View className={`${pad} flex-row items-center py-stack`} style={rule}>
              <Text className="flex-1 text-[13px] font-semibold leading-[18px] text-muted-foreground">ITEM</Text>
              <Text className="text-center text-[13px] font-semibold leading-[18px] text-muted-foreground" style={{ width: QTY_WIDTH }}>
                QTY
              </Text>
              <Text className="text-right text-[13px] font-semibold leading-[18px] text-muted-foreground" style={{ width: AMOUNT_WIDTH }}>
                AMOUNT
              </Text>
            </View>
            <FlatList
              className="flex-1"
              data={order.lines}
              keyExtractor={(item) => item.id}
              contentInsetAdjustmentBehavior="never"
              // The customer cannot touch their screen: it follows this list as the cashier scrolls it.
              scrollEventThrottle={48}
              onScroll={({ nativeEvent: e }) => customerDisplay.scroll(scrollShare(e.contentOffset.y, e.contentSize.height, e.layoutMeasurement.height))}
              contentContainerStyle={{ flexGrow: 1, paddingHorizontal: beside ? space.inset : space.margin }}
              ListEmptyComponent={
                <View className="flex-1 items-center justify-center gap-stack py-group">
                  <SymbolView {...symbolProps("doc.text")} size={40} tintColor={c.mutedForeground} />
                  <Text className="text-[17px] font-semibold leading-[22px]">No items yet</Text>
                  <Text className="text-center text-[15px] leading-[20px] text-muted-foreground">Items added to this order will be listed here.</Text>
                  {beside ? null : (
                    <Button variant="tinted" onPress={() => router.back()} className="mt-item">
                      Back to menu
                    </Button>
                  )}
                </View>
              }
              renderItem={({ item, index }) => {
                const offer = offerOn.get(item.id);
                return (
                  // Swiping the row to the left removes the item; Undo in the message brings it back.
                  <Swipeable
                    friction={1.5}
                    rightThreshold={56}
                    overshootRight={false}
                    childrenContainerStyle={{ backgroundColor: c.background }}
                    onSwipeableOpen={() => change(item, index, 0)}
                    renderRightActions={() => (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${item.name}`}
                        onPress={() => change(item, index, 0)}
                        className="min-h-[44px] flex-row items-center justify-center gap-inline active:opacity-80"
                        style={{ width: 112, backgroundColor: c.destructive }}
                      >
                        <SymbolView {...symbolProps("trash")} size={20} tintColor={c.destructiveForeground} />
                        <Text className="text-[15px] font-semibold leading-[20px]" style={{ color: c.destructiveForeground }}>
                          Delete
                        </Text>
                      </Pressable>
                    )}
                  >
                    <View className="min-h-[64px] flex-row items-center py-stack" style={index === order.lines.length - 1 ? undefined : rule}>
                      <View className="flex-1 pr-stack">
                        <Text className="text-[16px] font-semibold leading-[21px]">{item.name}</Text>
                        <Text className="text-[13px] leading-[18px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                          {money(item.unitPrice)}
                        </Text>
                        {(item.packs ?? []).map((pack, at) => (
                          <Text key={`${pack.batch}-${pack.expiry}-${at}`} className={packExpired(pack, today) ? "text-[13px] leading-[18px] text-destructive" : "text-[13px] leading-[18px] text-muted-foreground"}>
                            {`${packLabel(pack)}${packExpired(pack, today) ? " · Expired" : ""}`}
                          </Text>
                        ))}
                        {offer ? (
                          <Text className="text-[13px] leading-[18px] text-primary" style={{ fontVariant: ["tabular-nums"] }}>
                            Offer - {money(offer.amount)}
                          </Text>
                        ) : null}
                      </View>
                      <View className="flex-row items-center justify-between rounded-control bg-secondary" style={{ width: QTY_WIDTH }}>
                        <QuantityButton label={item.quantity === 1 ? `Remove ${item.name}` : `One less ${item.name}`} icon={item.quantity === 1 ? "trash" : "minus"} onPress={() => change(item, index, item.quantity - 1)} />
                        <Text className="text-center text-[16px] font-semibold" style={{ fontVariant: ["tabular-nums"] }}>
                          {item.quantity}
                        </Text>
                        <QuantityButton label={`One more ${item.name}`} icon="plus" onPress={() => change(item, index, item.quantity + 1)} />
                      </View>
                      <Text className="text-right text-[16px] font-semibold leading-[21px]" style={{ width: AMOUNT_WIDTH, fontVariant: ["tabular-nums"] }}>
                        {(item.unitPrice * item.quantity).toFixed(2)}
                      </Text>
                    </View>
                  </Swipeable>
                );
              }}
            />
          </>
        )}

        <View className={`${pad} gap-item bg-card`} style={{ borderTopWidth: hairline, borderTopColor: c.border, paddingTop: space.item, paddingBottom: insets.bottom + space.item }}>
          <TotalsBlock subtotal={totals.subtotal} discounts={discounts} tax={totals.tax} taxPercent={totals.taxPercent} total={totals.total} currency={currency} />
          {shownProblem && (paying || problem) ? (
            <Text accessibilityRole="alert" className="text-[15px] leading-[20px] text-destructive">
              {shownProblem}
            </Text>
          ) : null}
          {paying ? (
            <View className="flex-row gap-item">
              <Button variant="tinted" onPress={() => setStep("items")} disabled={busy !== null} className="min-h-[52px]">
                Back
              </Button>
              <Button onPress={pay} disabled={!settled?.ok || busy !== null} className={`min-h-[52px] flex-1 ${settled?.ok && !busy ? "" : "opacity-40"}`}>
                {busy === "pay" ? "Saving the sale…" : "Complete sale"}
              </Button>
            </View>
          ) : (
            <>
              <View className="flex-row gap-item">
                <Button variant="tinted" onPress={() => router.push("/discounts")} disabled={empty} className={`min-h-[48px] flex-1 ${empty ? "opacity-40" : ""}`}>
                  Discounts
                </Button>
                <Button variant="tinted" onPress={hold} disabled={empty || busy !== null} className={`min-h-[48px] flex-1 ${empty || busy ? "opacity-40" : ""}`}>
                  {busy === "hold" ? "Holding…" : "Hold Order"}
                </Button>
              </View>
              {pos.device.status === "approved" && !pos.shift && !maySell(pos.company?.role ?? "") ? (
                <Text className="text-[15px] leading-[20px] text-muted-foreground">{MANAGER_NO_SHIFT}</Text>
              ) : pos.device.status === "approved" && !pos.shift ? (
                <>
                  <Text className="text-[15px] leading-[20px] text-muted-foreground">
                    {pos.shiftLoaded === "failed" ? "Your shift could not be checked." : "Your shift is not open. Open it to complete sales."}
                  </Text>
                  <Button onPress={() => router.push("/shift")} className="min-h-[52px]">
                    {pos.shiftLoaded === "failed" ? "Check shift" : "Open shift"}
                  </Button>
                </>
              ) : pos.device.status === "approved" ? (
                <Button
                  onPress={() => {
                    setProblem("");
                    setStep("pay");
                  }}
                  disabled={empty || busy !== null}
                  className={`min-h-[52px] ${empty || busy ? "opacity-40" : ""}`}
                >
                  Checkout
                </Button>
              ) : (
                <>
                  <Text className="text-[15px] leading-[20px] text-muted-foreground">
                    {pos.device.status === "pending"
                      ? "This device is waiting for the admin's approval before it can sell."
                      : "This device is not verified to sell yet."}
                  </Text>
                  <Button onPress={() => router.push("/device")} className="min-h-[52px]">
                    {pos.device.status === "pending" ? "Check approval" : "Verify this device"}
                  </Button>
                </>
              )}
            </>
          )}
        </View>
      </View>
    </Frame>
  );
}

function QuantityButton({ label, icon, onPress }: { label: string; icon: "plus" | "minus" | "trash"; onPress: () => void }) {
  const c = useThemeColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-50">
      <SymbolView {...symbolProps(icon)} size={20} tintColor={c.foreground} />
    </Pressable>
  );
}
