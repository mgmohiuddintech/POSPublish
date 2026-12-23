import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { isApiError, posApi, type Session } from "@/integrations/beanz";
import { keepQueuedSale, listQueuedSales, onQueueChange, removeQueuedSale, type QueuedSale } from "@/pos/offline-queue";

const RETRY_MS = 30_000;

/**
 * The sales this device made without internet. They are sent by themselves when the till opens, when the
 * internet returns and every half minute while any wait; one the server has is removed from the device.
 */
export function useOfflineSales(session: Session) {
  const queryClient = useQueryClient();
  const [queue, setQueue] = useState<QueuedSale[]>([]);
  const [online, setOnline] = useState(true);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    try {
      setQueue(await listQueuedSales());
    } catch {
      // A device that can't keep sales has none waiting.
      setQueue([]);
    }
  }, []);

  const send = useCallback(async () => {
    if (busy.current || navigator.onLine === false) return;
    busy.current = true;
    setSending(true);
    let sent = 0;
    try {
      for (const entry of await listQueuedSales()) {
        try {
          await posApi.syncOfflineSale(session, entry.companyId, entry.branchId, entry.sale);
          await removeQueuedSale(entry.requestId);
          sent += 1;
        } catch (error) {
          // No internet yet, or the sign-in has ended: everything keeps waiting.
          if (isApiError(error, "network") || isApiError(error, "session_expired")) break;
          const problem = isApiError(error) ? error.kind : "server";
          if (entry.problem !== problem) await keepQueuedSale({ ...entry, problem });
        }
      }
    } catch {
      // The device's storage could not be read; the next round tries again.
    } finally {
      busy.current = false;
      setSending(false);
      if (sent > 0) {
        void queryClient.invalidateQueries({ queryKey: ["products"] });
        void queryClient.invalidateQueries({ queryKey: ["sales-report"] });
      }
    }
  }, [queryClient, session]);

  useEffect(() => {
    setOnline(navigator.onLine !== false);
    void refresh().then(send);
    const stop = onQueueChange(() => void refresh());
    const up = () => {
      setOnline(true);
      void send();
    };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      stop();
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, [refresh, send]);

  const waiting = queue.length;
  useEffect(() => {
    if (waiting === 0) return;
    const timer = window.setInterval(() => void send(), RETRY_MS);
    return () => window.clearInterval(timer);
  }, [waiting, send]);

  return {
    online,
    sending,
    waiting,
    /** Sales the server refused; they stay on the device until it accepts them. */
    refused: queue.filter((entry) => entry.problem !== undefined).length,
    send,
  };
}
