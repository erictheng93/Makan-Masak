import type { LocationQuery, Router } from "vue-router";
import { menuApi } from "./menuApi";
import { queryClient } from "./queryClient";
import { shopQrApi } from "./shopQrApi";

/**
 * Ask for what a menu page shows before its code has arrived. The page's own
 * queries have the same keys, so they take over these requests instead of
 * sending their own.
 */
function prefetchMenu(restaurantId: string, tableId?: number) {
  void queryClient.prefetchQuery({
    queryKey: ["restaurant", restaurantId],
    queryFn: () => menuApi.getRestaurant(restaurantId),
  });
  void queryClient.prefetchQuery({
    queryKey: tableId
      ? ["menu", restaurantId, tableId]
      : ["menu", restaurantId],
    queryFn: () => menuApi.getMenu(restaurantId, tableId),
  });
  if (tableId)
    void queryClient.prefetchQuery({
      queryKey: ["table-validation", restaurantId, tableId],
      queryFn: () => menuApi.validateTable(restaurantId, tableId),
      retry: false,
    });
}

/**
 * The shop, and whether the `?qr=` of the link is still its current sticker.
 * Always the server's answer, but one from a moment ago will do: the router
 * asks while the page is downloading, then the page itself asks here.
 */
export function loadShopEntry(restaurantId: string, qr: LocationQuery[string]) {
  const qrCode = Array.isArray(qr) ? qr[0] : qr;
  const options = {
    staleTime: 10 * 1000,
    retry: false,
    // Offline, fail like any request; the default waits for a connection.
    networkMode: "always",
  } as const;
  return Promise.all([
    queryClient.fetchQuery({
      queryKey: ["restaurant", restaurantId],
      queryFn: () => menuApi.getRestaurant(restaurantId),
      ...options,
    }),
    qrCode
      ? queryClient.fetchQuery({
          queryKey: ["shop-qr-verify", qrCode],
          queryFn: () => shopQrApi.verify(qrCode),
          ...options,
        })
      : null,
  ]);
}

/** On a screen that leads to a menu: its data, and the page's code as well. */
export function prepareMenu(restaurantId: string, tableId?: number) {
  prefetchMenu(restaurantId, tableId);
  const page = tableId
    ? import("@/views/MenuView.vue")
    : import("@/views/ShopMenuView.vue");
  // Only a head start: the router asks for the page again and reports it then.
  page.catch(() => {});
}

export function prefetchMenuOnNavigation(router: Router) {
  router.beforeEach(({ name, params, query }) => {
    const restaurantId = String(params.restaurantId);
    if (name === "RestaurantMenu" || name === "ShopMenu")
      prefetchMenu(restaurantId, Number(params.tableId) || undefined);
    else if (name === "OrderTypeLanding")
      loadShopEntry(restaurantId, query.qr).catch(() => {});
  });
}
