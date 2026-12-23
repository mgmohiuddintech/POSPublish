import { Redirect } from "expo-router";
import { FlatList } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PickRow } from "@/components/PickRow";
import { HeaderActions } from "@/components/native";
import { readable } from "@/lib/layout";
import { space } from "@/lib/theme";
import { Text } from "@/components/ui/Text";
import { pictureUri } from "@/lib/pos/till";
import { usePos } from "@/lib/pos/store";

export default function CompanyScreen() {
  const insets = useSafeAreaInsets();
  const { user, company, companies, chooseCompany, signOut } = usePos();
  if (!user) return <Redirect href="/sign-in" />;
  if (company) return <Redirect href="/" />;
  return (
    <>
      <HeaderActions actions={[{ icon: "rectangle.portrait.and.arrow.right", label: "Sign out", onPress: () => void signOut() }]} />
      <FlatList
        className="bg-background"
        contentInsetAdjustmentBehavior="automatic"
        data={companies}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ ...readable, paddingTop: space.stack, paddingBottom: insets.bottom + space.group }}
        ListEmptyComponent={
          <Text className="px-margin pt-group text-center text-[17px] leading-[22px] text-muted-foreground">
            This user has not been given a company yet. Ask your admin.
          </Text>
        }
        renderItem={({ item, index }) => (
          <PickRow title={item.name} picture={pictureUri(item.logo)} last={index === companies.length - 1} onPress={() => chooseCompany(item)} />
        )}
      />
    </>
  );
}
