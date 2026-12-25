<template>
  <fieldset>
    <legend class="label">{{ t("shiftTemplates.form.colorLabel") }}</legend>
    <div class="flex flex-wrap gap-1">
      <label
        v-for="swatch in swatches"
        :key="swatch.value"
        class="relative flex h-11 w-11 cursor-pointer items-center justify-center"
        :title="t(`shiftTemplates.colors.${swatch.name}`)"
      >
        <input
          v-model="color"
          type="radio"
          class="peer sr-only"
          :name="group"
          :value="swatch.value"
        />
        <span
          class="h-7 w-7 rounded-full ring-ios-text ring-offset-2 ring-offset-ios-raised peer-checked:ring-2 peer-focus-visible:ring-4"
          :style="{ backgroundColor: swatch.value }"
          aria-hidden="true"
        />
        <span class="sr-only">
          {{ t(`shiftTemplates.colors.${swatch.name}`) }}
        </span>
      </label>
    </div>
  </fieldset>
</template>

<script setup lang="ts">
import { computed, useId } from "vue";
import { useI18n } from "@/i18n";
import {
  CHART_NEUTRAL_COLOR,
  chartSeriesColor,
} from "@makanmasak/shared/utils/chart-palette";

const color = defineModel<string>({ required: true });
const { t } = useI18n();
const group = useId();

const PRESETS = [
  ...["blue", "green", "orange", "cyan", "red"].map((name, index) => ({
    name,
    value: chartSeriesColor(index),
  })),
  { name: "gray", value: CHART_NEUTRAL_COLOR as string },
];

// A colour saved before these presets stays selectable.
const original = color.value;
const swatches = computed(() => {
  const known = PRESETS.map((preset) =>
    preset.value.toLowerCase() === color.value.toLowerCase()
      ? { ...preset, value: color.value }
      : preset,
  );
  const custom = [original, color.value].find(
    (value) =>
      !PRESETS.some((p) => p.value.toLowerCase() === value.toLowerCase()),
  );
  return custom ? [...known, { name: "custom", value: custom }] : known;
});
</script>
