import type { UseQueryResult } from "@tanstack/react-query";
import { CircleAlert, PauseCircle, RefreshCw, Search } from "lucide-react";
import { useState } from "react";

import { LoadingState, MessageState, Spinner } from "@/components/beanz/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { errorMessage, isApiError, type CurrencyCode, type HeldOrder } from "@/integrations/beanz";
import { customerLabel, searchHeldOrders } from "@/pos/cart";
import { formatMoney } from "@/pos/settings";

function heldTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const today = new Date().toDateString() === date.toDateString();
  return today
    ? time
    : `${date.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

export function HeldOrdersDialog({
  open,
  onClose,
  orders,
  place,
  onResume,
  resumingId,
  resumeError,
  currency,
}: {
  open: boolean;
  onClose: () => void;
  orders: UseQueryResult<HeldOrder[]>;
  /** "Company · Branch", so it is clear whose held orders these are. */
  place: string;
  onResume: (order: HeldOrder) => void;
  resumingId: string | null;
  resumeError: unknown;
  currency: CurrencyCode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-0 p-0">
        <DialogHeader className="border-b border-border px-5 py-4 pr-12">
          <DialogTitle>Held Orders</DialogTitle>
          <DialogDescription>{place}</DialogDescription>
        </DialogHeader>
        <HeldOrdersBody
          orders={orders}
          onResume={onResume}
          resumingId={resumingId}
          resumeError={resumeError}
          currency={currency}
        />
      </DialogContent>
    </Dialog>
  );
}

function HeldOrdersBody({
  orders,
  onResume,
  resumingId,
  resumeError,
  currency,
}: {
  orders: UseQueryResult<HeldOrder[]>;
  onResume: (order: HeldOrder) => void;
  resumingId: string | null;
  resumeError: unknown;
  currency: CurrencyCode;
}) {
  const [query, setQuery] = useState("");

  if (orders.isPending) {
    return (
      <div className="flex justify-center p-6">
        <LoadingState label="Loading held orders…" />
      </div>
    );
  }
  if (orders.isError) {
    if (isApiError(orders.error, "session_expired")) {
      return (
        <div className="flex justify-center p-6">
          <LoadingState label="Signing you out…" />
        </div>
      );
    }
    return (
      <div className="flex justify-center p-6">
        {isApiError(orders.error, "not_configured") ? (
          <MessageState
            icon={<PauseCircle />}
            title="Held orders aren't available yet"
            description="Held orders will appear here once the held orders API is connected."
          />
        ) : (
          <MessageState
            tone="error"
            icon={<CircleAlert />}
            title="Held orders couldn't be loaded"
            description={errorMessage(orders.error)}
          >
            <Button
              className="h-12 px-5"
              onClick={() => void orders.refetch()}
              disabled={orders.isFetching}
            >
              <RefreshCw /> Try again
            </Button>
          </MessageState>
        )}
      </div>
    );
  }

  const visible = searchHeldOrders(orders.data, query);

  return (
    <>
      <div className="border-b border-border p-4">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by reference, customer or mobile"
            aria-label="Search held orders"
            className="h-12 bg-card pl-11 text-base md:text-base"
          />
        </div>
        {resumeError && !isApiError(resumeError, "session_expired") ? (
          <p
            role="alert"
            className="mt-3 flex gap-2 rounded-lg bg-destructive/10 px-3.5 py-3 text-sm font-medium text-destructive"
          >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>The order couldn't be resumed. {errorMessage(resumeError)}</span>
          </p>
        ) : null}
      </div>

      <div className="min-h-40 flex-1 overflow-y-auto">
        {orders.data.length === 0 ? (
          <div className="flex justify-center p-6">
            <MessageState
              icon={<PauseCircle />}
              title="No held orders"
              description="Orders you put on hold at this branch are listed here."
            />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex justify-center p-6">
            <MessageState
              icon={<Search />}
              title="No matching held orders"
              description={`Nothing matches “${query.trim()}”.`}
            />
          </div>
        ) : (
          <ul aria-label="Held orders" className="divide-y divide-border">
            {visible.map((order) => (
              <li
                key={order.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-3.5"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-baseline gap-x-2.5">
                    <span className="font-bold text-primary tabular-nums">{order.reference}</span>
                    <span className="min-w-0 truncate font-semibold text-foreground">
                      {customerLabel(order.customer)}
                    </span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                    {order.customer.mobile ? (
                      <span className="tabular-nums">{order.customer.mobile}</span>
                    ) : null}
                    <span>Held {heldTime(order.heldAt)}</span>
                  </p>
                </div>
                <div className="flex items-center gap-3 sm:gap-4">
                  <span className="text-lg font-bold text-foreground tabular-nums">
                    {formatMoney(order.total, currency)}
                  </span>
                  <Button
                    className="h-12 min-w-24 px-4"
                    onClick={() => onResume(order)}
                    disabled={resumingId !== null}
                    aria-label={`Resume ${order.reference}`}
                  >
                    {resumingId === order.id ? <Spinner className="size-4" /> : null}
                    Resume
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
