<template>
  <div>
    <label class="label" :for="`${prefix}-stall-${id}`">
      {{ t("platformMarkets.placement.stall") }}
    </label>
    <input
      :id="`${prefix}-stall-${id}`"
      v-model="stall"
      type="text"
      class="w-full"
      :data-testid="`${prefix}-stall-${id}`"
    />
  </div>
  <div>
    <label class="label" :for="`${prefix}-location-${id}`">
      {{ t("platformMarkets.placement.location") }}
    </label>
    <input
      :id="`${prefix}-location-${id}`"
      v-model="location"
      type="text"
      class="w-full"
      :data-testid="`${prefix}-location-${id}`"
    />
  </div>
  <label
    class="flex min-h-11 items-center gap-2 self-end text-sm"
    :class="primaryClass"
  >
    <input
      v-model="primary"
      type="checkbox"
      :data-testid="`${prefix}-primary-${id}`"
    />
    {{ t("platformMarkets.placement.primary") }}
  </label>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";

defineProps<{
  prefix: string;
  id: string | number;
  primaryClass?: string;
}>();
const stall = defineModel<string>("stall");
const location = defineModel<string>("location");
const primary = defineModel<boolean>("primary");
const { t } = useI18n();
</script>
