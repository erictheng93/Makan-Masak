<template>
  <div>
    <fieldset class="m-0 border-0 p-0">
      <legend class="label">{{ t("qrMode.label") }}</legend>
      <div class="divide-y divide-ios-separator">
        <label
          v-for="mode in MODES"
          :key="mode"
          class="flex min-h-11 cursor-pointer items-start gap-3 py-2"
        >
          <input
            :checked="modelValue === mode"
            class="mt-0.5"
            name="qr-mode"
            required
            type="radio"
            :value="mode"
            @change="emit('update:modelValue', mode)"
          />
          <span>
            <span class="block text-sm font-medium">
              {{ t(`qrMode.${mode}Mode`) }}
            </span>
            <span class="block text-xs text-ios-secondary">
              {{ t(`qrMode.${mode}ModeDesc`) }}
            </span>
          </span>
        </label>
      </div>
    </fieldset>
    <p class="mt-1 text-xs text-ios-secondary">
      {{ t("qrMode.noticeItem3") }}
    </p>

    <div v-if="modelValue === 'seat'" class="mt-4 grid gap-4 sm:grid-cols-2">
      <div>
        <label class="label" for="qr-seat-count">{{
          t("qrMode.seatCount")
        }}</label>
        <input
          id="qr-seat-count"
          :value="seatConfig.count"
          type="number"
          min="1"
          :max="maxSeatCount"
          :readonly="seatCountReadOnly"
          aria-describedby="qr-seat-count-help"
          class="input"
          @input="updateSeatCount"
        />
        <p id="qr-seat-count-help" class="mt-1 text-xs text-ios-secondary">
          {{
            seatCountReadOnly
              ? t("qrMode.seatCountManaged")
              : t("qrMode.willCreate", { count: seatConfig.count })
          }}
        </p>
      </div>
      <div>
        <label class="label" for="qr-numbering">{{
          t("qrMode.numberingStyle")
        }}</label>
        <select
          id="qr-numbering"
          :value="seatConfig.numberingStyle"
          class="input"
          @change="updateNumberingStyle"
        >
          <option value="numeric">{{ t("qrMode.numeric") }}</option>
          <option value="alphabetic">{{ t("qrMode.alphabetic") }}</option>
        </select>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";

const { t } = useI18n();

interface SeatConfig {
  count: number;
  numberingStyle: "numeric" | "alphabetic";
}

interface Props {
  modelValue: "table" | "seat";
  seatConfig: SeatConfig;
  maxSeatCount?: number;
  seatCountReadOnly?: boolean;
}

interface Emits {
  (e: "update:modelValue", value: "table" | "seat"): void;
  (e: "update:seatConfig", value: SeatConfig): void;
}

const props = withDefaults(defineProps<Props>(), {
  maxSeatCount: 100,
  seatCountReadOnly: false,
});
const emit = defineEmits<Emits>();

const MODES = ["table", "seat"] as const;

// 更新座位數量
const updateSeatCount = (event: Event) => {
  if (props.seatCountReadOnly) return;
  const target = event.target as HTMLInputElement;
  const count = Math.min(parseInt(target.value) || 1, props.maxSeatCount);
  emit("update:seatConfig", {
    ...props.seatConfig,
    count,
  });
};

// 更新編號風格
const updateNumberingStyle = (event: Event) => {
  const target = event.target as HTMLSelectElement;
  const numberingStyle = target.value as "numeric" | "alphabetic";
  emit("update:seatConfig", {
    ...props.seatConfig,
    numberingStyle,
  });
};
</script>
