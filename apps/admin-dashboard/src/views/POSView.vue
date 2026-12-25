<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("nav.pos") }}</h1>
      <nav class="ui-tabs">
        <!-- router-link marks the open tab with aria-current itself. -->
        <router-link v-for="tab in tabs" :key="tab.path" :to="tab.path">
          <component :is="tab.icon" class="h-4 w-4" aria-hidden="true" />
          {{ tab.label }}
        </router-link>
      </nav>
    </header>

    <router-view />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { ShoppingCart, Settings2 } from "lucide-vue-next";

const { t } = useI18n();

const tabs = computed(() => [
  {
    label: t("pos.tabs.checkout"),
    path: "/dashboard/pos/checkout",
    icon: ShoppingCart,
  },
  {
    label: t("pos.tabs.management"),
    path: "/dashboard/pos/management",
    icon: Settings2,
  },
]);
</script>
