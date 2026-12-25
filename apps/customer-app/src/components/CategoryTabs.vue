<template>
  <div ref="strip" class="ui-tabs mb-2 scroll-smooth">
    <button
      v-for="category in categories"
      :key="category.id"
      type="button"
      :aria-pressed="category.id === current"
      @click="$emit('select', category.id)"
    >
      {{ category.label }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";

const props = defineProps<{
  categories: { id: number; label: string }[];
  /** The category on screen; null until the page has been scrolled. */
  activeId: number | null;
}>();
defineEmits<{ select: [id: number] }>();

const strip = ref<HTMLElement>();
const current = computed(() => props.activeId ?? props.categories[0]?.id);

// Scrolling the menu moves the selection past the edge of the strip.
watch(
  current,
  () => {
    const el = strip.value;
    const tab = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !tab) return;
    el.scrollLeft +=
      tab.getBoundingClientRect().left -
      el.getBoundingClientRect().left -
      (el.clientWidth - tab.offsetWidth) / 2;
  },
  { flush: "post" },
);
</script>
