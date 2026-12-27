import { onMounted, ref } from "vue";
import type { Restaurant } from "@makanmasak/shared-types";
import { menuApi } from "@/services/menuApi";

/** Name and time zone of a shop, for headings. The page works without them. */
export function useShopInfo(restaurantId: string) {
  const shop = ref<Restaurant | null>(null);
  onMounted(async () => {
    try {
      shop.value = (await menuApi.getRestaurant(restaurantId)) ?? null;
    } catch {
      shop.value = null;
    }
  });
  return shop;
}
