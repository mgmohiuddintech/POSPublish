import { Redirect } from "expo-router";

import { OrderPanel } from "@/components/OrderPanel";
import { usePos } from "@/lib/pos/store";

export default function OrderScreen() {
  const pos = usePos();
  if (!pos.user || !pos.branch) return <Redirect href="/" />;
  return <OrderPanel />;
}
