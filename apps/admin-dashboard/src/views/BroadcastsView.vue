<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("broadcasts.title") }}</h1>
      <p>{{ t("broadcasts.description") }}</p>
    </header>

    <div
      v-if="!restaurantId"
      data-testid="broadcast-no-restaurant"
      class="ui-panel ui-empty-state"
    >
      <h2>{{ t("broadcasts.errors.noRestaurant") }}</h2>
      <p>{{ t("nav.restaurantContextHint") }}</p>
    </div>

    <BroadcastComposer
      v-else
      scope-type="restaurant"
      :scope-id="restaurantId"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import BroadcastComposer from "@/components/broadcasts/BroadcastComposer.vue";

/**
 * 推播訊息（#335 商圈 Phase 4），店家 scope。
 *
 * 這頁只負責「哪一家店」與頁面外框；撰寫、確認、結果與發送紀錄都在
 * BroadcastComposer，平台端的市場推播共用同一個元件（PlatformMarketsView）。
 */

const { t } = useI18n();
const authStore = useAuthStore();

const restaurantId = computed(() => authStore.restaurantId);
</script>
