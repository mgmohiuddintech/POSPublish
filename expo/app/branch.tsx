import { Redirect } from "expo-router";
import { FlatList } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoadProblem, SkeletonRows } from "@/components/Loading";
import { PickRow } from "@/components/PickRow";
import { HeaderActions } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { space } from "@/lib/theme";
import { usePos } from "@/lib/pos/store";

export default function BranchScreen() {
  const insets = useSafeAreaInsets();
  const { user, company, companies, branch, branches, branchesLoaded, chooseBranch, leaveBranch, reload, signOut } = usePos();
  if (!user) return <Redirect href="/sign-in" />;
  if (!company || branch) return <Redirect href="/" />;
  return (
    <>
      <HeaderActions
        actions={[
          ...(companies.length > 1 ? [{ icon: "storefront" as const, label: "Change company", onPress: () => void leaveBranch() }] : []),
          { icon: "rectangle.portrait.and.arrow.right", label: "Sign out", onPress: () => void signOut() },
        ]}
      />
      <FlatList
        className="bg-background"
        contentInsetAdjustmentBehavior="automatic"
        data={branchesLoaded === "ready" ? branches : []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ ...readable, paddingTop: space.stack, paddingBottom: insets.bottom + space.group }}
        ListHeaderComponent={<Text className="px-margin pb-stack text-[15px] leading-[20px] text-muted-foreground">{company.name}</Text>}
        ListEmptyComponent={
          branchesLoaded === "loading" ? (
            <SkeletonRows count={4} />
          ) : branchesLoaded === "failed" ? (
            <LoadProblem message="The branches could not be loaded." onRetry={reload} />
          ) : (
            <Text className="px-margin pt-group text-center text-[17px] leading-[22px] text-muted-foreground">You have not been given a branch of this company yet. Ask your admin.</Text>
          )
        }
        renderItem={({ item, index }) => <PickRow title={item.name} last={index === branches.length - 1} onPress={() => chooseBranch(item)} />}
      />
    </>
  );
}
