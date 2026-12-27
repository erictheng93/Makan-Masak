<template>
  <div ref="containerRef" :style="{ minHeight }">
    <div
      v-if="!state.shouldLoad"
      class="ui-skeleton"
      :style="{ height: minHeight }"
    />
    <slot v-else />
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import {
  useLazyComponent,
  CHART_LAZY_CONFIG,
} from "@/composables/useLazyComponent";

withDefaults(defineProps<{ minHeight?: string }>(), { minHeight: "14rem" });

const containerRef = ref<HTMLElement | null>(null);
const { state } = useLazyComponent(containerRef, CHART_LAZY_CONFIG);
</script>
