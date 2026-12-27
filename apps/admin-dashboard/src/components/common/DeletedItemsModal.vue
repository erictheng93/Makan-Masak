<template>
  <AppDialog
    open
    :title="title"
    data-testid="deleted-items-modal"
    @close="emit('close')"
  >
    <p class="text-sm text-ios-secondary">{{ hint }}</p>

    <div class="mt-4" aria-live="polite">
      <div
        v-if="isLoading"
        class="space-y-3"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-14" />
      </div>
      <p
        v-else-if="loadError"
        role="alert"
        data-testid="deleted-items-error"
        class="py-8 text-center text-sm text-ios-red"
      >
        {{ t("deletedItems.loadFailed") }}
      </p>
      <p
        v-else-if="rows.length === 0"
        data-testid="deleted-items-empty"
        class="py-8 text-center text-sm text-ios-secondary"
      >
        {{ t("deletedItems.empty") }}
      </p>
      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="row in rows"
          :key="row.id"
          :data-testid="`deleted-item-${row.id}`"
          class="flex items-center justify-between gap-3 py-3"
        >
          <div class="min-w-0">
            <p class="break-words text-sm font-semibold">
              {{ describe(row).name }}
            </p>
            <p class="text-sm text-ios-secondary">{{ describe(row).detail }}</p>
            <p class="text-xs text-ios-secondary">
              {{
                t("deletedItems.deletedOn", { date: formatDate(row.deletedAt) })
              }}
            </p>
          </div>
          <button
            type="button"
            :data-testid="`restore-item-${row.id}`"
            :disabled="restoringId !== null"
            :aria-label="`${t('deletedItems.restore')} ${describe(row).name}`"
            class="btn-secondary btn-sm shrink-0"
            @click="restore(row)"
          >
            {{ t("deletedItems.restore") }}
          </button>
        </li>
      </ul>
    </div>

    <template #footer>
      <button
        type="button"
        data-testid="deleted-items-close"
        class="btn-secondary"
        @click="emit('close')"
      >
        {{ t("common.close") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts" generic="T extends { id: number; deletedAt: string }">
import { onMounted, ref, type Ref } from "vue";
import { useToast } from "vue-toastification";
import { getApiErrorCode } from "@makanmasak/shared/utils/unknown";
import { useI18n } from "@/i18n";
import { api } from "@/services/api";
import { useDateFormatter } from "@/composables/useDateFormatter";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";

const props = defineProps<{
  title: string;
  hint: string;
  listUrl: string;
  /** Rows are restored with POST `${itemUrl}/${id}/restore`. */
  itemUrl: string;
  describe: (row: T) => { name: string; detail: string };
}>();
const emit = defineEmits<{ close: []; restored: [] }>();

const { t } = useI18n();
const toast = useToast();
const { formatDate } = useDateFormatter();

const rows = ref([]) as Ref<T[]>;
const isLoading = ref(true);
const loadError = ref(false);
const restoringId = ref<number | null>(null);

onMounted(async () => {
  try {
    const response = await api.get<T[]>(props.listUrl);
    rows.value = response.data?.data ?? [];
  } catch (error) {
    console.error("Failed to load deleted items:", error);
    loadError.value = true;
  } finally {
    isLoading.value = false;
  }
});

async function restore(row: T) {
  if (restoringId.value !== null) return;
  restoringId.value = row.id;
  const { name } = props.describe(row);
  try {
    await api.post(`${props.itemUrl}/${row.id}/restore`);
    rows.value = rows.value.filter((candidate) => candidate.id !== row.id);
    toast.success(t("deletedItems.restored", { name }));
    emit("restored");
  } catch (error) {
    console.error("Failed to restore item:", error);
    toast.error(
      getApiErrorCode(error) === "TABLE_NUMBER_TAKEN"
        ? t("deletedItems.numberTaken", { name })
        : t("deletedItems.restoreFailed"),
    );
  } finally {
    restoringId.value = null;
  }
}
</script>
