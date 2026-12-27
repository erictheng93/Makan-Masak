<template>
  <div class="flex flex-wrap items-center gap-x-1">
    <button
      type="button"
      :data-testid="`market-details-${market.id}`"
      class="btn-ghost btn-sm"
      @click="emit('details')"
    >
      {{ t("platformMarkets.table.details") }}
    </button>
    <button type="button" class="btn-ghost btn-sm" @click="emit('edit')">
      {{ t("platformMarkets.table.edit") }}
    </button>
    <button
      type="button"
      :data-testid="`download-market-qr-${market.id}`"
      class="btn-ghost btn-sm"
      :disabled="busy"
      @click="emit('qr')"
    >
      {{
        busy ? t("platformMarkets.table.qrBusy") : t("platformMarkets.table.qr")
      }}
    </button>
    <button
      type="button"
      :data-testid="`print-market-qr-poster-${market.id}`"
      class="btn-ghost btn-sm"
      :disabled="busy"
      @click="emit('poster')"
    >
      {{ t("platformMarkets.table.poster") }}
    </button>
    <button
      type="button"
      :data-testid="`broadcast-market-${market.id}`"
      class="btn-ghost btn-sm"
      @click="emit('broadcast')"
    >
      {{ t("platformMarkets.table.broadcast") }}
    </button>
  </div>
</template>

<script setup lang="ts">
import type { MarketListItem } from "@/services/marketsService";
import { useI18n } from "@/i18n";

defineProps<{ market: MarketListItem; busy: boolean }>();
const emit = defineEmits<{
  details: [];
  edit: [];
  qr: [];
  poster: [];
  broadcast: [];
}>();
const { t } = useI18n();
</script>
