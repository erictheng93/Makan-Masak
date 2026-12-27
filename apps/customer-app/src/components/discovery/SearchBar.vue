<template>
  <div class="space-y-3">
    <div class="relative">
      <MagnifyingGlassIcon
        class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ios-secondary"
        aria-hidden="true"
      />
      <input
        v-model="query"
        type="text"
        inputmode="search"
        enterkeyhint="search"
        :aria-label="t('discovery.searchPlaceholder')"
        :placeholder="t('discovery.searchPlaceholder')"
        class="w-full !pl-10 !pr-12"
        @input="onInput"
        @keyup.enter="onSearch"
      />
      <button
        v-if="query"
        type="button"
        class="btn-ghost btn-icon absolute right-0 top-1/2 -translate-y-1/2"
        :aria-label="t('common.clear')"
        @click="clearQuery"
      >
        <XMarkIcon aria-hidden="true" />
      </button>
    </div>
    <div v-if="keywords.length > 0 && !query" class="flex flex-wrap gap-2">
      <button
        v-for="keyword in keywords"
        :key="keyword"
        type="button"
        class="btn-secondary btn-sm"
        @click="selectKeyword(keyword)"
      >
        {{ keyword }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";

const { t } = useI18n();

const props = defineProps<{
  modelValue: string;
  keywords: string[];
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string];
  search: [query: string];
  clear: [];
}>();

const query = ref(props.modelValue);

let debounceTimer: ReturnType<typeof setTimeout>;
onBeforeUnmount(() => clearTimeout(debounceTimer));

watch(
  () => props.modelValue,
  (val) => {
    query.value = val;
  },
);

function onInput() {
  emit("update:modelValue", query.value);
  clearTimeout(debounceTimer);
  if (!query.value) {
    emit("clear");
    return;
  }
  debounceTimer = setTimeout(() => emit("search", query.value), 300);
}

function onSearch() {
  clearTimeout(debounceTimer);
  if (query.value) emit("search", query.value);
}

function selectKeyword(keyword: string) {
  clearTimeout(debounceTimer);
  query.value = keyword;
  emit("update:modelValue", keyword);
  emit("search", keyword);
}

function clearQuery() {
  clearTimeout(debounceTimer);
  query.value = "";
  emit("update:modelValue", "");
  emit("clear");
}
</script>
