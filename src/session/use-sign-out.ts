import { useCallback, useState } from "react";
import { toast } from "sonner";

import { posApi } from "@/integrations/beanz";
import { hasItems } from "@/pos/cart";
import { useCurrentOrder } from "@/session/current-order";
import { useSession } from "@/session/session-provider";

type Leave = "signOut" | "changeCompany" | "changeBranch";

const NOT_HELD: Record<Leave, string> = {
  signOut: "The open order could not be put on hold, so you are still signed in. Try again.",
  changeCompany:
    "The open order could not be put on hold, so the company was not changed. Try again.",
  changeBranch:
    "The open order could not be put on hold, so the branch was not changed. Try again.",
};

/**
 * Leaving the till never drops an order: signing out, changing company or changing branch puts an
 * order with items on hold first, and the user stays where they are when it could not be held.
 */
export function useSignOut(): {
  signOut: () => void;
  changeCompany: () => void;
  changeBranch: () => void;
  signingOut: boolean;
} {
  const { session, company, branch, signOut, changeCompany, changeBranch } = useSession();
  const { cart } = useCurrentOrder();
  const [signingOut, setSigningOut] = useState(false);

  const leave = useCallback(
    (how: Leave) => {
      const go = { signOut, changeCompany, changeBranch }[how];
      if (signingOut) return;
      if (!session || !company || !branch || !hasItems(cart)) {
        go();
        return;
      }
      setSigningOut(true);
      posApi
        .holdOrder(session, company, branch, cart)
        .then((held) => {
          toast.success(`Order ${held.reference} was put on hold.`);
          go();
        })
        .catch(() => toast.error(NOT_HELD[how]))
        .finally(() => setSigningOut(false));
    },
    [signingOut, session, company, branch, cart, signOut, changeCompany, changeBranch],
  );

  return {
    signOut: useCallback(() => leave("signOut"), [leave]),
    changeCompany: useCallback(() => leave("changeCompany"), [leave]),
    changeBranch: useCallback(() => leave("changeBranch"), [leave]),
    signingOut,
  };
}
