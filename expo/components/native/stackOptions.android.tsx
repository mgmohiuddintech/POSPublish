import type { NativeStackNavigationOptions } from "expo-router/native-stack";

import { MaterialHeader } from "./MaterialHeader";

export const platformStackOptions: NativeStackNavigationOptions = {
  header: (props) => <MaterialHeader {...props} />,
  // The Material header draws the brand ground itself; left set, the stack would add a second header-high block.
  headerBackground: undefined,
};
