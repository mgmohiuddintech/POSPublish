import {
  createContext,
  useContext,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import { emptyCart, type Cart } from "@/pos/cart";
import { useSession } from "@/session/session-provider";

interface CurrentOrderValue {
  cart: Cart;
  setCart: Dispatch<SetStateAction<Cart>>;
  customerAsked: boolean;
  setCustomerAsked: Dispatch<SetStateAction<boolean>>;
}

const CurrentOrderContext = createContext<CurrentOrderValue | null>(null);

/**
 * The open order, kept above the routes so visiting Settings, Stock, Users or Offers does not
 * empty it. This is memory only: it is never written to browser storage.
 */
export function CurrentOrderProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart>(() => emptyCart());
  const [customerAsked, setCustomerAsked] = useState(false);
  const value = useMemo(
    () => ({ cart, setCart, customerAsked, setCustomerAsked }),
    [cart, customerAsked],
  );

  return <CurrentOrderContext.Provider value={value}>{children}</CurrentOrderContext.Provider>;
}

/** A different signed-in user, company or branch gets a fresh order, never the previous one. */
export function SessionOrderProvider({ children }: { children: ReactNode }) {
  const { session, company, branch } = useSession();
  const scope =
    session && company && branch
      ? `${session.user.id}:${company.id}:${branch.id}`
      : "no-active-order";

  return <CurrentOrderProvider key={scope}>{children}</CurrentOrderProvider>;
}

export function useCurrentOrder(): CurrentOrderValue {
  const value = useContext(CurrentOrderContext);
  if (!value) throw new Error("useCurrentOrder must be used inside CurrentOrderProvider");
  return value;
}
