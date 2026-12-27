import { onBeforeUnmount, ref, watch } from "vue";
import { RealtimeEventType } from "@makanmasak/shared-types";
import { useWebSocketService } from "@/services/websocketService";

const ORDER_EVENTS = [
  RealtimeEventType.NEW_ORDER,
  RealtimeEventType.ORDER_STATUS_UPDATE,
  RealtimeEventType.ORDER_ITEM_STATUS_UPDATE,
  RealtimeEventType.ORDER_CANCELLED,
];
const DEBOUNCE_MS = 1_000;
const SOCKET_WAIT_MS = 1_000;

/**
 * Refetches when the realtime socket says an order changed, so a view does not
 * have to poll while the socket is up. Pass `isLive` to the view's poller.
 *
 * Also refetches whenever the socket (re)connects: events sent while it was
 * down are gone, and the server drops the event that hits an expired token.
 *
 * Make the view's first fetch through `load`: while the socket is still
 * connecting it waits (up to a second, with `waiting` true) so that one fetch,
 * made after subscribing, is enough.
 */
export function useLiveOrderRefresh(refresh: () => unknown) {
  const ws = useWebSocketService();
  let timer: ReturnType<typeof setTimeout> | null = null;

  // Debounced: one order moving through the kitchen emits a burst of events.
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      // A hidden tab fetches nothing; the view's poller catches up when the
      // tab comes back to the foreground.
      if (document.hidden) return;
      void refresh();
    }, DEBOUNCE_MS);
  };

  const status = ws.status;
  const subscriptionId = ws.subscribe(ORDER_EVENTS, schedule);

  const waiting = ref(false);
  let firstLoad: (() => unknown) | null = null;
  let fallback: ReturnType<typeof setTimeout> | undefined;

  const runFirstLoad = () => {
    clearTimeout(fallback);
    const run = firstLoad;
    firstLoad = null;
    waiting.value = false;
    void run?.();
  };

  const load = (first: () => unknown) => {
    firstLoad = first;
    if (status.value !== "connecting") return runFirstLoad();
    waiting.value = true;
    fallback = setTimeout(runFirstLoad, SOCKET_WAIT_MS);
  };

  const stopWatch = watch(status, (value) => {
    if (firstLoad) {
      if (value !== "connecting") runFirstLoad();
    } else if (value === "connected") {
      schedule();
    }
  });

  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer);
    clearTimeout(fallback);
    firstLoad = null;
    ws.unsubscribe(subscriptionId);
    stopWatch();
  });

  return {
    isLive: () => status.value === "connected",
    load,
    waiting,
    /** The same debounced refetch, for an event only one view cares about. */
    refreshSoon: schedule,
  };
}
