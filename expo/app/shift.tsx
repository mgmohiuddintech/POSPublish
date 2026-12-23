import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { SegmentedControl } from "@/components/native";
import { ReceiptRow } from "@/components/ReceiptRow";
import { ChoiceRow, Section } from "@/components/Section";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { formatMoney } from "@/lib/pos/money";
import type { GetPosShiftPeopleOutput } from "@/lib/api.gen";
import { cashAmountProblem, cashDifference, codeProblem, differenceLabel, handoverLine, MANAGER_NO_SHIFT, maySell, SHIFT_NOTE_MAX, type Shift, shiftPaymentLabel } from "@/lib/pos/shift";
import { usePos } from "@/lib/pos/store";
import { symbolProps } from "@/lib/symbols";
import { space, useThemeColors } from "@/lib/theme";

// A cashier's own shift. It opens with the cash typed, or with the cash the previous cashier handed over, which the
// cashier confirms by counting it. It closes by counting the drawer and handing the cash to an authorized person,
// who approves with their authenticator code, or to the next cashier. No sale is completed without a shift.
// With `force` (a shift's id) an admin or manager closes the shift a cashier left open, the same way.
export default function ShiftScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const pos = usePos();
  // `branch` is the shift's branch when it is force closed from Open shifts and is not the branch this till has open.
  const { force, branch: forceBranch, branchName } = useLocalSearchParams<{ force?: string; branch?: string; branchName?: string }>();
  const [target, setTarget] = useState<Shift | null>(null);
  const [targetFailed, setTargetFailed] = useState(false);
  const [cash, setCash] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  /** Where the cash goes at closing, who takes it and, for an authorized person, their code. */
  const [goesTo, setGoesTo] = useState<"collected" | "transferred">("collected");
  const [personId, setPersonId] = useState("");
  const [code, setCode] = useState("");
  const [people, setPeople] = useState<GetPosShiftPeopleOutput | null>(null);
  const [peopleFailed, setPeopleFailed] = useState(false);
  /** The shift just closed, shown with its difference until the cashier leaves. */
  const [closed, setClosed] = useState<Shift | null>(null);
  /** The cash went to the next cashier, so the cashier was signed out; the summary stays until they leave. */
  const [signedOut, setSignedOut] = useState(false);
  const [closedCurrency, setClosedCurrency] = useState(pos.settings.currency);

  // The closing figures are read again on opening the screen, so they include the last sale.
  const { checkShift } = pos;
  useEffect(() => {
    void checkShift();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The people the cash can go to are needed only for closing.
  const { shiftPeople } = pos;
  const { forceShift } = pos;
  const loadTarget = async () => {
    if (!force) return;
    setTargetFailed(false);
    const result = await forceShift(force, forceBranch);
    if (result.ok) setTarget(result.shift);
    else setTargetFailed(true);
  };
  useEffect(() => {
    void loadTarget();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [force]);
  const closing = force ? target !== null : pos.shift !== null;
  const loadPeople = async () => {
    setPeopleFailed(false);
    const result = await shiftPeople(force, forceBranch);
    if (result.ok) setPeople(result.people);
    else setPeopleFailed(true);
  };
  useEffect(() => {
    if (closing) void loadPeople();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  if (!signedOut && (!pos.user || !pos.branch)) return <Redirect href="/" />;

  const money = (value: number) => formatMoney(value, signedOut ? closedCurrency : pos.settings.currency);
  const time = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const difference = (value: number) => (differenceLabel(value) === "Balanced" ? "Balanced" : `${differenceLabel(value)} ${money(Math.abs(value))}`);
  const shift = force ? target : pos.shift;
  const loaded = force ? (target ? "ready" : targetFailed ? "failed" : "loading") : pos.shiftLoaded;
  const typed = cashAmountProblem(cash) === null ? Number(cash) : null;
  // Cash this cashier handed over that is not confirmed yet: they take it back and carry on, instead of opening another shift.
  const outgoing = shift || force || closed ? null : pos.outgoing;
  const incoming = shift || force || outgoing ? null : pos.incoming;
  // A manager supervises and collects cash; they never open a shift of their own.
  const refused = !force && !shift && !closed && !maySell(pos.company?.role ?? "");
  // Only an authorized person whose authenticator is set up can approve with a code.
  const choices = goesTo === "collected" ? (people?.collectors.filter((item) => item.ready) ?? []) : (people?.cashiers ?? []);
  const person = choices.find((item) => item.id === personId);

  const open = async () => {
    if (busy) return;
    // Cash handed over is confirmed as it is: the cashier never types another amount.
    const bad = incoming ? null : cashAmountProblem(cash);
    if (bad) return setProblem(bad);
    setBusy(true);
    setProblem("");
    const result = incoming ? await pos.openShift(incoming.amount, incoming.shiftId) : await pos.openShift(Number(cash));
    setBusy(false);
    if (!result.ok) return setProblem(result.problem);
    setCash("");
    router.back();
  };
  const takeBack = async () => {
    if (busy || !outgoing) return;
    setBusy(true);
    setProblem("");
    const result = await pos.takeBackHandover(outgoing.shiftId);
    setBusy(false);
    if (!result.ok) return setProblem(result.problem);
    router.back();
  };
  const close = async () => {
    if (busy) return;
    const bad = cashAmountProblem(cash);
    if (bad) return setProblem(bad);
    if (!person) return setProblem(goesTo === "collected" ? "Choose the authorized person who collects the cash." : "Choose the cashier who takes the cash.");
    if (goesTo === "collected" && codeProblem(code)) return setProblem(codeProblem(code) ?? "");
    setBusy(true);
    setProblem("");
    const handover = goesTo === "collected" ? { kind: "collected" as const, userId: person.id, code: code.trim() } : { kind: "transferred" as const, userId: person.id };
    const result = force ? await pos.forceCloseShift(force, Number(cash), note, handover, forceBranch) : await pos.closeShift(Number(cash), note, handover);
    setBusy(false);
    if (!result.ok) return setProblem(result.problem);
    setCash("");
    setNote("");
    setCode("");
    setPersonId("");
    setClosed(result.shift);
    // The cash is now the next cashier's to confirm: this cashier is signed out, and takes it back on signing in
    // again if they carry on. Cash an authorized person collected is confirmed, so they stay and may open a new shift.
    if (!force && handover.kind === "transferred") {
      setClosedCurrency(pos.settings.currency);
      setSignedOut(true);
      void pos.signOut();
    }
  };

  const heading = closed ? "Shift closed" : force ? "Force close shift" : shift ? "Close shift" : outgoing ? "Continue your shift" : "Open shift";
  const closedNote = closed?.handover
    ? closed.handover.kind === "transferred"
      ? signedOut
        ? `${closed.handover.toName} confirms the cash when opening their shift. You are signed out.`
        : `${closed.handover.toName} confirms the cash when opening their shift.`
      : forceBranch
        ? "The cash was collected."
        : force
        ? "The cash was collected. This device is free for the next cashier."
        : "The cash was collected. Open a new shift before the next sale."
    : "Open a new shift before the next sale.";
  const detail = closed
    ? closedNote
    : shift
      ? force
        ? `${[shift.cashierName, branchName].filter(Boolean).join(" · ")} · Opened ${time(shift.openedAt)}`
        : `Opened ${time(shift.openedAt)}`
      : outgoing
        ? "The cash you handed over is not confirmed yet. Take it back to carry on with the same shift."
        : incoming
        ? "Count the cash handed over to you. Your shift opens with exactly this amount."
        : "Count the cash in the drawer before you start. Sales can be completed once your shift is open.";

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="bg-background"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.group, paddingBottom: insets.bottom + space.group }}
      >
        <View className="flex-row items-start gap-item">
          <SymbolView {...symbolProps(closed ? "checkmark.circle" : "clock")} size={28} tintColor={c.primary} />
          <View className="flex-1 gap-inline">
            <Text accessibilityRole="header" className="text-[22px] font-bold leading-[28px]">
              {heading}
            </Text>
            <Text className="text-[16px] leading-[22px] text-muted-foreground">{detail}</Text>
          </View>
        </View>

        {closed ? (
          <>
            <Section title="Shift summary">
              <ReceiptRow label="Sales" value={`${closed.salesCount} · ${money(closed.salesTotal)}`} />
              <ReceiptRow label="Expected cash" value={money(closed.expectedCash)} />
              <ReceiptRow label="Cash counted" value={money(closed.countedCash ?? 0)} />
              <ReceiptRow label="Difference" value={difference(closed.difference ?? 0)} strong />
              {closed.handover ? <ReceiptRow label="Cash" value={handoverLine(closed.handover)} /> : null}
            </Section>
            <Button onPress={() => (signedOut ? router.replace("/") : router.back())} className="mt-group min-h-[52px]">
              Done
            </Button>
          </>
        ) : loaded === "loading" ? (
          <SkeletonRows count={4} />
        ) : loaded === "failed" ? (
          <LoadProblem
            message={force ? "That shift could not be loaded. It may already be closed." : "Your shift could not be checked."}
            onRetry={() => void (force ? loadTarget() : pos.checkShift())}
          />
        ) : shift ? (
          <>
            <Section title="Sales in this shift">
              <ReceiptRow label="Sales" value={`${shift.salesCount} · ${money(shift.salesTotal)}`} />
              {shift.payments.map((payment) => (
                <ReceiptRow key={payment.name} label={shiftPaymentLabel(payment.name)} value={money(payment.amount)} />
              ))}
            </Section>
            <Section title="Cash drawer">
              <ReceiptRow label="Opening cash" value={money(shift.openingCash)} />
              <ReceiptRow label="Cash sales" value={money(shift.cashSales)} />
              {(shift.cashPurchases ?? 0) > 0 ? <ReceiptRow label="Cash paid for purchases" value={`- ${money(shift.cashPurchases ?? 0)}`} /> : null}
              <ReceiptRow label="Expected cash" value={money(shift.expectedCash)} strong />
            </Section>
            <Section title="Cash counted in the drawer">
              <Input
                accessibilityLabel="Cash counted in the drawer"
                placeholder="0.00"
                keyboardType="decimal-pad"
                value={cash}
                onChangeText={(text) => {
                  setCash(text);
                  setProblem("");
                }}
                className="min-h-[52px] text-[17px]"
              />
              <ReceiptRow label="Difference" value={typed === null ? "—" : difference(cashDifference(typed, shift.expectedCash))} strong />
            </Section>
            <Section
              title="Cash goes to"
              {...(goesTo === "collected" ? { hint: "The authorized person opens Google Authenticator on their phone and types the code showing now." } : { hint: "The next cashier confirms the amount when opening their shift." })}
            >
              <SegmentedControl
                options={[
                  { label: "Authorized person", value: "collected" },
                  { label: "Next cashier", value: "transferred" },
                ]}
                value={goesTo}
                onChange={(next) => {
                  setGoesTo(next);
                  setPersonId("");
                  setCode("");
                  setProblem("");
                }}
              />
              {peopleFailed ? (
                <LoadProblem message="The list of users could not be loaded." onRetry={() => void loadPeople()} />
              ) : !people ? (
                <SkeletonRows count={1} />
              ) : choices.length === 0 ? (
                <Text className="text-[15px] leading-[20px] text-muted-foreground">
                  {goesTo === "collected"
                    ? "No authorized person has a collection code yet. It is set up on the website."
                    : "No other user works in this branch."}
                </Text>
              ) : (
                choices.map((item) => (
                  <ChoiceRow
                    key={item.id}
                    label={item.name}
                    selected={item.id === personId}
                    onPress={() => {
                      setPersonId(item.id);
                      setProblem("");
                    }}
                  />
                ))
              )}
              {goesTo === "collected" && choices.length > 0 ? (
                <Input
                  accessibilityLabel="Authorization code"
                  placeholder="6-digit code"
                  keyboardType="number-pad"
                  maxLength={6}
                  value={code}
                  onChangeText={(text) => {
                    setCode(text.replace(/\D/g, ""));
                    setProblem("");
                  }}
                  className="min-h-[52px] text-[17px]"
                />
              ) : null}
            </Section>
            <Section title="Note (optional)">
              <Input accessibilityLabel="Note" value={note} onChangeText={setNote} maxLength={SHIFT_NOTE_MAX} className="min-h-[52px] text-[17px]" />
            </Section>
          </>
        ) : refused ? (
          <Section title="Managers">
            <Text accessibilityRole="alert" className="text-[17px] leading-[24px] text-foreground">
              {MANAGER_NO_SHIFT}
            </Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">
              You can collect the cash when a cashier closes their shift.
            </Text>
          </Section>
        ) : outgoing ? (
          <>
            <Section title="Cash you handed over">
              <ReceiptRow label="To" value={outgoing.toName || "Cashier"} />
              <ReceiptRow label="Handed over" value={time(outgoing.closedAt)} />
              <ReceiptRow label="Amount" value={money(outgoing.amount)} strong />
            </Section>
            <Text className="mt-item text-[15px] leading-[20px] text-muted-foreground">
              Taking it back cancels the handover and reopens your shift with its sales. You can open a new shift once the cash is confirmed.
            </Text>
          </>
        ) : incoming ? (
          <>
            <Section title="Cash handed over to you">
              <ReceiptRow label="From" value={incoming.fromName || "Cashier"} />
              <ReceiptRow label="Handed over" value={time(incoming.closedAt)} />
              {incoming.correctedByName === null ? null : (
                <>
                  <ReceiptRow label="Counted at closing" value={money(incoming.countedCash)} />
                  <ReceiptRow label="Corrected by" value={incoming.correctedByName || "Manager"} />
                  <ReceiptRow label="Reason" value={incoming.reason} />
                </>
              )}
              <ReceiptRow label="Amount" value={money(incoming.amount)} strong />
            </Section>
            <Text className="mt-item text-[15px] leading-[20px] text-muted-foreground">
              If the cash box does not hold exactly this amount, do not open the shift. Ask a manager to correct the amount first.
            </Text>
          </>
        ) : (
          <Section title="Opening cash">
            <Input
              accessibilityLabel="Opening cash"
              placeholder="0.00"
              keyboardType="decimal-pad"
              value={cash}
              onChangeText={(text) => {
                setCash(text);
                setProblem("");
              }}
              className="min-h-[52px] text-[17px]"
            />
          </Section>
        )}

        {problem ? (
          <Text accessibilityRole="alert" className="mt-item text-[15px] leading-[20px] text-destructive">
            {problem}
          </Text>
        ) : null}

        {closed || refused || loaded !== "ready" ? null : shift ? (
          <Button onPress={close} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
            {busy ? "Closing…" : force ? "Force close shift" : "Close shift"}
          </Button>
        ) : outgoing ? (
          <Button onPress={takeBack} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
            {busy ? "Saving…" : "Take back and continue shift"}
          </Button>
        ) : (
          <Button onPress={open} disabled={busy} className={`mt-group min-h-[52px] ${busy ? "opacity-60" : ""}`}>
            {busy ? "Opening…" : incoming ? "Confirm and open shift" : "Open shift"}
          </Button>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
