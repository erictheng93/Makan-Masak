<template>
  <nav
    v-if="pages > 1"
    class="ui-toolbar justify-between px-4 py-3 text-sm text-ios-secondary"
    :aria-label="t('common.pagination.label')"
  >
    <span>{{ t("common.pagination.summary", { total, page, pages }) }}</span>
    <div class="flex gap-2">
      <button
        type="button"
        class="btn-secondary btn-sm"
        :disabled="page <= 1"
        :data-testid="testId && `${testId}-previous-page`"
        @click="emit('change', page - 1)"
      >
        {{ t("common.previousPage") }}
      </button>
      <button
        type="button"
        class="btn-secondary btn-sm"
        :disabled="page >= pages"
        :data-testid="testId && `${testId}-next-page`"
        @click="emit('change', page + 1)"
      >
        {{ t("common.nextPage") }}
      </button>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";

defineProps<{ page: number; pages: number; total: number; testId?: string }>();
const emit = defineEmits<{ change: [page: number] }>();
const { t } = useI18n();
</script>
