<template>
  <Teleport to="body">
    <div
      v-dialog-focus
      data-testid="deleted-items-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deleted-items-title"
      tabindex="-1"
      class="fixed inset-0 z-50 overflow-y-auto"
      @keydown.esc.stop.prevent="emit('close')"
    >
      <div class="flex min-h-screen items-center justify-center px-4 py-6">
        <div
          class="fixed inset-0 bg-black/30 backdrop-blur-sm"
          @click="emit('close')"
        />
        <div
          class="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
        >
          <h3
            id="deleted-items-title"
            class="text-[17px] font-bold text-ios-text"
          >
            {{ title }}
          </h3>
          <p class="mt-1 text-[13px] text-ios-secondary">{{ hint }}</p>

          <div class="mt-4" aria-live="polite">
            <p
              v-if="isLoading"
              class="py-10 text-center text-[14px] text-ios-secondary"
            >
              {{ t("common.loading") }}
            </p>
            <p
              v-else-if="loadFailed"
              role="alert"
              data-testid="deleted-items-error"
              class="py-10 text-center text-[14px] text-ios-red-deep"
            >
              {{ t("deletedItems.loadFailed") }}
            </p>
            <p
              v-else-if="rows.length === 0"
              data-testid="deleted-items-empty"
              class="py-10 text-center text-[14px] text-ios-secondary"
            >
              {{ t("deletedItems.empty") }}
            </p>
            <ul v-else class="space-y-2">
              <li
                v-for="row in rows"
                :key="row.id"
                :data-testid="`deleted-item-${row.id}`"
                class="flex items-center justify-between gap-3 rounded-xl bg-ios-bg px-4 py-3"
              >
                <div class="min-w-0">
                  <p
                    class="break-words text-[15px] font-semibold text-ios-text"
                  >
                    {{ describe(row).name }}
                  </p>
                  <p class="text-[13px] text-ios-secondary">
                    {{ describe(row).detail }}
                  </p>
                  <p class="text-[12px] text-ios-secondary">
                    {{
                      t("deletedItems.deletedOn", {
                        date: formatDate(row.deletedAt),
                      })
                    }}
                  </p>
                </div>
                <button
                  type="button"
                  :data-testid="`restore-item-${row.id}`"
                  :disabled="restoringId !== null"
                  :aria-label="`${t('deletedItems.restore')} ${describe(row).name}`"
                  class="shrink-0 rounded-full bg-primary-700 px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-primary-800 disabled:opacity-50"
                  @click="restore(row)"
                >
                  {{ t("deletedItems.restore") }}
                </button>
              </li>
            </ul>
          </div>

          <div class="mt-5 flex justify-end">
            <button
              type="button"
              data-testid="deleted-items-close"
              class="rounded-full bg-ios-bg px-5 py-2.5 text-[14px] font-semibold text-ios-text transition-colors hover:bg-ios-separator"
              @click="emit('close')"
            >
              {{ t("common.close") }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts" generic="T extends { id: number; deletedAt: string }">
import { onMounted, ref, type Ref } from "vue";
import { useToast } from "vue-toastification";
import { getApiErrorCode } from "@makanmasak/shared/utils/unknown";
import { useI18n } from "@/i18n";
import { api } from "@/services/api";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { vDialogFocus } from "@/utils/dialog-focus";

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
const loadFailed = ref(false);
const restoringId = ref<number | null>(null);

onMounted(async () => {
  try {
    const response = await api.get<T[]>(props.listUrl);
    rows.value = response.data?.data ?? [];
  } catch (error) {
    console.error("Failed to load deleted items:", error);
    loadFailed.value = true;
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
