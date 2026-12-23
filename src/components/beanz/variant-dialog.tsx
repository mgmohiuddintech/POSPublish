import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CurrencyCode, Product } from "@/integrations/beanz/types";
import { cn } from "@/lib/utils";
import { canAddProduct, stockLeft } from "@/pos/order";
import { formatMoney } from "@/pos/settings";
import { choiceLabel, type MenuTile } from "@/pos/variants";

/** The choices of one item, such as M and L: a click on one adds it to the order. */
export function VariantDialog({
  tile,
  currency,
  sellNegativeStock,
  inOrder,
  onPick,
  onClose,
}: {
  /** The clicked item with its choices; null keeps the dialog closed. */
  tile: MenuTile<Product> | null;
  currency: CurrencyCode;
  sellNegativeStock: boolean;
  inOrder: (id: string) => number;
  onPick: (product: Product) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={tile !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        {tile ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl font-bold">{tile.name}</DialogTitle>
              <DialogDescription>Choose one to add it to the order.</DialogDescription>
            </DialogHeader>
            <ul aria-label={`${tile.name} choices`} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tile.choices.map((choice) => {
                const count = inOrder(choice.id);
                const available = canAddProduct(choice, count, sellNegativeStock);
                return (
                  <li key={choice.id}>
                    <button
                      type="button"
                      disabled={!available}
                      onClick={() => onPick(choice)}
                      className={cn(
                        "flex min-h-20 w-full flex-col justify-between rounded-xl border bg-card p-3.5 text-left transition-colors",
                        available ? "cursor-pointer hover:border-primary hover:bg-accent active:bg-accent" : "cursor-not-allowed bg-muted",
                        count > 0 ? "border-primary" : "border-border",
                      )}
                    >
                      {choice.imageUrl ? (
                        <img src={choice.imageUrl} alt="" loading="lazy" className="mb-2.5 aspect-[4/3] w-full rounded-lg object-cover" />
                      ) : null}
                      <span className="flex items-start justify-between gap-2">
                        <span className={cn("text-lg leading-snug font-bold", available ? "text-foreground" : "text-muted-foreground")}>{choiceLabel(choice)}</span>
                        {count > 0 ? (
                          <span aria-label={`${count} in order`} className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-primary px-2 text-sm font-bold text-primary-foreground tabular-nums">
                            {count}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
                        <span className={cn("text-lg font-bold tabular-nums", available ? "text-primary" : "text-muted-foreground")}>{formatMoney(choice.price, currency)}</span>
                        {choice.stock === undefined ? null : (
                          <span className="text-xs font-semibold whitespace-nowrap text-muted-foreground tabular-nums">
                            {available ? `Stock: ${stockLeft(choice, count, sellNegativeStock)}` : "Out of stock"}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
