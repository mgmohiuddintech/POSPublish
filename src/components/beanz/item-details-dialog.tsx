import { Eye, PackageOpen } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CurrencyCode, Product } from "@/integrations/beanz/types";
import { formatMoney } from "@/pos/settings";

/** A read-only item view. Opening it never adds the item or changes the current order. */
export function ItemDetailsDialog({
  product,
  currency,
  onClose,
}: {
  product: Product | null;
  currency: CurrencyCode;
  onClose: () => void;
}) {
  return (
    <Dialog open={product !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        className="block max-h-[92dvh] w-[calc(100%_-_1.5rem)] gap-0 overflow-y-auto overscroll-contain p-0 sm:rounded-2xl"
      >
        {product ? (
          <article>
            {product.imageUrl ? (
              <img
                data-testid="item-details-image"
                src={product.imageUrl}
                alt={product.name}
                width={960}
                height={540}
                className="aspect-video max-h-[45dvh] w-full bg-muted object-cover"
              />
            ) : (
              <div className="flex aspect-video max-h-[45dvh] w-full items-center justify-center bg-muted">
                <PackageOpen aria-hidden="true" className="size-20 text-muted-foreground" />
              </div>
            )}

            <div className="p-5 sm:p-7">
              <DialogHeader className="pr-0">
                <p className="text-sm font-semibold text-primary">
                  {product.category}
                  {product.code ? ` · ${product.code}` : ""}
                </p>
                <DialogTitle className="mt-1 text-2xl leading-tight font-bold sm:text-3xl">
                  {product.name}
                </DialogTitle>
                <DialogDescription className="mt-2 text-xl font-bold text-primary">
                  {formatMoney(product.price, currency)}
                </DialogDescription>
              </DialogHeader>

              <section aria-labelledby="item-description-heading" className="mt-6">
                <h2 id="item-description-heading" className="flex items-center gap-2 text-lg font-bold text-foreground">
                  <Eye aria-hidden="true" className="size-5 text-primary" />
                  Description
                </h2>
                <p className="mt-2 text-base leading-7 text-muted-foreground">
                  {product.description?.trim() || "No description has been added for this item yet."}
                </p>
              </section>

              <section aria-labelledby="item-ingredients-heading" className="mt-6 border-t border-border pt-5">
                <h2 id="item-ingredients-heading" className="text-lg font-bold text-foreground">
                  Made with / Ingredients
                </h2>
                {product.ingredients && product.ingredients.length > 0 ? (
                  <ul aria-label="Ingredients" className="mt-3 flex flex-wrap gap-2">
                    {product.ingredients.map((ingredient) => (
                      <li
                        key={ingredient}
                        className="rounded-full border border-border bg-secondary px-3.5 py-2 text-sm font-semibold text-secondary-foreground"
                      >
                        {ingredient}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-base leading-7 text-muted-foreground">
                    No ingredient information has been added for this item yet.
                  </p>
                )}
              </section>

              <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-border pt-5 text-sm">
                <div className="rounded-lg bg-muted p-3">
                  <dt className="text-muted-foreground">Category</dt>
                  <dd className="mt-1 font-semibold text-foreground">{product.category}</dd>
                </div>
                <div className="rounded-lg bg-muted p-3">
                  <dt className="text-muted-foreground">Item code</dt>
                  <dd className="mt-1 font-semibold text-foreground">{product.code || "Not supplied"}</dd>
                </div>
              </dl>
            </div>
          </article>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
