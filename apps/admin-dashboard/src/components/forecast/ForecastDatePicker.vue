<template>
  <div class="ui-toolbar">
    <div class="ui-tabs" role="group">
      <button
        v-for="preset in presets"
        :key="preset.key"
        type="button"
        :aria-pressed="selectedPreset === preset.key"
        @click="selectPreset(preset.key)"
      >
        {{ preset.label }}
      </button>
    </div>
    <div
      v-if="selectedPreset === 'custom'"
      class="flex flex-wrap items-center gap-2"
    >
      <input
        v-model="draftStart"
        type="date"
        :aria-label="t('dailyPnl.range.from')"
        @change="applyCustomRange"
      />
      <span class="text-ios-secondary">~</span>
      <input
        v-model="draftEnd"
        type="date"
        :aria-label="t('dailyPnl.range.to')"
        @change="applyCustomRange"
      />
      <p v-if="rangeInvalid" class="ui-field-error w-full" role="alert">
        {{ t("forecast.rangeOrderError") }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "@/i18n";

const props = defineProps<{
  startDate: string;
  endDate: string;
}>();

const emit = defineEmits<{
  "update:startDate": [value: string];
  "update:endDate": [value: string];
}>();

const selectedPreset = ref("tomorrow");
const { t } = useI18n();

// What the inputs hold. Only a complete, ordered range reaches the parent.
const draftStart = ref(props.startDate);
const draftEnd = ref(props.endDate);
const rangeInvalid = ref(false);
watch(
  () => [props.startDate, props.endDate],
  ([start, end]) => {
    draftStart.value = start;
    draftEnd.value = end;
    rangeInvalid.value = false;
  },
);

function applyCustomRange() {
  const start = draftStart.value;
  const end = draftEnd.value;
  // Empty, or a year still being typed ("0002-..").
  if (!(start >= "2000" && end >= "2000")) return;
  rangeInvalid.value = start > end;
  if (rangeInvalid.value) return;
  emit("update:startDate", start);
  emit("update:endDate", end);
}

const presets = computed(() => [
  { key: "tomorrow", label: t("forecast.tomorrow") },
  { key: "week", label: t("forecast.nextSevenDays") },
  { key: "custom", label: t("forecast.customRange") },
]);

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function selectPreset(key: string) {
  selectedPreset.value = key;
  const today = new Date();
  if (key === "tomorrow") {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    emit("update:startDate", formatDate(tomorrow));
    emit("update:endDate", formatDate(tomorrow));
  } else if (key === "week") {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const endOfWeek = new Date(tomorrow);
    endOfWeek.setDate(endOfWeek.getDate() + 6);
    emit("update:startDate", formatDate(tomorrow));
    emit("update:endDate", formatDate(endOfWeek));
  }
}
</script>
