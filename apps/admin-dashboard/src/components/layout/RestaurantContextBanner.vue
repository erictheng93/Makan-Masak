<template>
  <div
    v-if="authStore.isAdminRole && authStore.hasRestaurantContext"
    class="mx-4 mt-2 flex items-center justify-between gap-3 rounded-2xl bg-ios-orange-soft py-1 pl-4 pr-1 text-sm font-medium text-ios-orange-deep sm:mx-6"
  >
    <span class="flex min-w-0 items-center gap-2">
      <Store class="h-4 w-4 shrink-0" />
      <span class="truncate">
        {{
          t("nav.managingRestaurant", {
            name: authStore.selectedRestaurantName ?? "",
          })
        }}
      </span>
    </span>
    <button
      type="button"
      class="shrink-0 rounded-full px-4 font-semibold"
      @click="exitRestaurant"
    >
      {{ t("nav.exitRestaurant") }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { useI18n } from "@/i18n";
import { Store } from "lucide-vue-next";

const router = useRouter();
const authStore = useAuthStore();
const { t } = useI18n();

const exitRestaurant = () => {
  authStore.clearRestaurant();
  router.push("/dashboard/platform");
};
</script>
