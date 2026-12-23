import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { ReceiptRow } from "@/components/ReceiptRow";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { formatMoney } from "@/lib/pos/money";
import { mayCollect, mayForceClose, type OpenShift, type OpenShiftBranch, openShiftsLine, shiftLength } from "@/lib/pos/shift";
import { usePos } from "@/lib/pos/store";
import { space } from "@/lib/theme";

type Row = { kind: "branch"; key: string; branch: OpenShiftBranch } | { kind: "shift"; key: string; branch: OpenShiftBranch; shift: OpenShift };

// For an admin or manager: the branches that have a shift open right now, each with its cashier, when it opened and
// its figures so far. Any open shift but their own can be force closed from here, in the close-shift screen.
export default function OpenShiftsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pos = usePos();
  const [branches, setBranches] = useState<OpenShiftBranch[] | null>(null);
  const [failed, setFailed] = useState(false);

  const { openShifts } = pos;
  const load = useCallback(async () => {
    setFailed(false);
    const result = await openShifts();
    if (result.ok) setBranches(result.branches);
    else setFailed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Read again each time the screen comes back, so a shift just force closed is gone from the list.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const role = pos.company?.role ?? "";
  if (!pos.user || !pos.branch || !mayCollect(role)) return <Redirect href="/" />;

  const money = (value: number) => formatMoney(value, pos.settings.currency);
  const time = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const now = new Date();
  const rows: Row[] = (branches ?? []).flatMap((branch) => [
    { kind: "branch" as const, key: `branch-${branch.branchId}`, branch },
    ...branch.shifts.map((shift: OpenShift) => ({ kind: "shift" as const, key: shift.id, branch, shift })),
  ]);

  return (
    <FlatList
      className="bg-background"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ ...readable, paddingHorizontal: space.margin, paddingTop: space.group, paddingBottom: insets.bottom + space.group, gap: space.item }}
      data={rows}
      keyExtractor={(item) => item.key}
      ListHeaderComponent={
        <View className="gap-stack">
          <Text accessibilityRole="header" className="text-[22px] font-bold leading-[28px]">
            Open shifts
          </Text>
          <Text className="text-[16px] leading-[22px] text-muted-foreground">
            {branches && branches.length > 0 ? openShiftsLine(branches) : "The branches with a shift open right now. You can force close a shift its cashier left open."}
          </Text>
        </View>
      }
      ListEmptyComponent={
        failed ? (
          <LoadProblem message="The open shifts could not be loaded." onRetry={() => void load()} />
        ) : branches === null ? (
          <SkeletonRows count={4} />
        ) : (
          <View className="mt-group gap-item">
            <Text className="text-[17px] leading-[24px] text-muted-foreground">No shift is open in your branches.</Text>
            <Button variant="tinted" onPress={() => void load()} className="min-h-[52px]">
              Check again
            </Button>
          </View>
        )
      }
      renderItem={({ item }) =>
        item.kind === "branch" ? (
          <View className="mt-group flex-row items-baseline justify-between gap-item">
            <Text accessibilityRole="header" className="flex-1 text-[19px] font-bold leading-[24px]">
              {item.branch.branchName}
            </Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">
              {item.branch.shifts.length === 1 ? "1 open shift" : `${item.branch.shifts.length} open shifts`}
            </Text>
          </View>
        ) : (
          <View className="gap-stack rounded-control bg-secondary px-inset py-inset">
            <Text className="text-[17px] font-semibold leading-[22px]">{item.shift.cashierName || "Cashier"}</Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground">{`Opened ${time(item.shift.openedAt)} · ${shiftLength(item.shift.openedAt, now)}`}</Text>
            {item.shift.refusedName === null ? null : (
              <Text className="text-[15px] leading-[20px] text-destructive">{`${item.shift.refusedName || "A cashier"} is waiting to use this till.`}</Text>
            )}
            <ReceiptRow label="Sales" value={`${item.shift.salesCount} · ${money(item.shift.salesTotal)}`} />
            <ReceiptRow label="Expected cash" value={money(item.shift.expectedCash)} />
            {mayForceClose(role, item.shift) ? (
              <Button
                variant="tinted"
                accessibilityLabel={`Force close ${item.shift.cashierName || "Cashier"}, ${item.branch.branchName}`}
                onPress={() => router.push({ pathname: "/shift", params: { force: item.shift.id, branch: item.branch.branchId, branchName: item.branch.branchName } })}
                className="mt-stack min-h-[48px]"
              >
                Force close
              </Button>
            ) : (
              <Text className="text-[15px] leading-[20px] text-muted-foreground">This is your own shift. Close it from Close shift.</Text>
            )}
          </View>
        )
      }
    />
  );
}
