<template>
  <AppDialog
    :open="shop !== null"
    :title="shop ? t('shopManagement.delete.title', { name: shop.name }) : ''"
    data-testid="permanent-delete-modal"
    aria-describedby="permanent-delete-warning"
    form
    persistent
    @close="close"
    @submit="submit"
  >
    <div v-if="shop" class="space-y-4">
      <p
        id="permanent-delete-warning"
        role="alert"
        class="text-sm font-medium text-ios-red"
      >
        {{ t("shopManagement.delete.warning") }}
      </p>

      <div
        v-if="loading"
        data-testid="permanent-delete-loading"
        class="space-y-2"
        role="status"
        :aria-label="t('shopManagement.delete.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-8" />
      </div>

      <template v-else-if="preview">
        <p
          v-if="blockerMessage"
          data-testid="permanent-delete-blocker"
          class="text-sm text-ios-red"
        >
          {{ blockerMessage }}
        </p>

        <div>
          <p class="text-sm font-semibold" data-testid="permanent-delete-total">
            {{
              t("shopManagement.delete.totalRows", {
                count: preview.totalRows,
              })
            }}
          </p>
          <ul
            tabindex="0"
            :aria-label="t('shopManagement.delete.tableList')"
            class="mt-1 max-h-40 divide-y divide-ios-separator overflow-y-auto text-xs"
          >
            <li
              v-for="entry in preview.tables"
              :key="entry.table"
              class="flex justify-between gap-3 py-1"
            >
              <span class="font-mono">{{ entry.table }}</span>
              <span class="tabular-nums">{{ entry.rows }}</span>
            </li>
          </ul>
        </div>

        <label
          v-if="preview.hasFinancialRecords"
          class="flex items-start gap-2 text-sm"
        >
          <input
            v-model="acknowledged"
            data-testid="permanent-delete-ack"
            type="checkbox"
          />
          <span>{{ t("shopManagement.delete.acknowledge") }}</span>
        </label>

        <div>
          <label for="permanent-delete-name" class="label">
            {{ t("shopManagement.delete.typeName", { name: shop.name }) }}
          </label>
          <input
            id="permanent-delete-name"
            v-model="typedName"
            data-testid="permanent-delete-name"
            type="text"
            autocomplete="off"
            class="w-full"
          />
        </div>
      </template>

      <p
        v-if="error"
        role="alert"
        data-testid="permanent-delete-error"
        class="ui-field-error"
      >
        {{ error }}
      </p>
    </div>

    <template #footer>
      <button
        type="button"
        data-testid="permanent-delete-cancel"
        class="btn-secondary"
        :disabled="deleting"
        @click="close"
      >
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        data-testid="permanent-delete-confirm"
        :disabled="!canConfirm"
        class="btn-danger"
      >
        {{
          deleting
            ? t("shopManagement.delete.deleting")
            : t("shopManagement.delete.confirm")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { api } from "@/services/api";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

interface DeletionPreview {
  restaurant: { id: string; name: string };
  tables: Array<{ table: string; rows: number }>;
  totalRows: number;
  hasFinancialRecords: boolean;
  blockers: string[];
}

const props = defineProps<{ shop: { id: string; name: string } | null }>();
const emit = defineEmits<{ close: []; deleted: [id: string] }>();

const { t } = useI18n();
const toast = useToast();

const preview = ref<DeletionPreview | null>(null);
const loading = ref(false);
const deleting = ref(false);
const typedName = ref("");
const acknowledged = ref(false);
const error = ref("");

const ERROR_KEYS: Record<string, string> = {
  RESTAURANT_STILL_ACTIVE: "shopManagement.delete.errors.stillActive",
  DEMO_RESTAURANT: "shopManagement.delete.errors.demo",
  CONFIRMATION_MISMATCH: "shopManagement.delete.errors.mismatch",
  FINANCIAL_RECORDS_NOT_ACKNOWLEDGED:
    "shopManagement.delete.errors.financialNotAcknowledged",
  ADMINISTRATOR_REQUIRED: "shopManagement.delete.errors.administratorRequired",
};

const blockerMessage = computed(() => {
  const code = preview.value?.blockers[0];
  return code && ERROR_KEYS[code] ? t(ERROR_KEYS[code]) : "";
});

// Exact match on purpose: the API compares the same string.
const canConfirm = computed(
  () =>
    !!props.shop &&
    !!preview.value &&
    !loading.value &&
    !deleting.value &&
    preview.value.blockers.length === 0 &&
    typedName.value === props.shop.name &&
    (!preview.value.hasFinancialRecords || acknowledged.value),
);

function fail(e: unknown, fallbackKey: string) {
  return resolveUserFacingError(e, t, { codeKeys: ERROR_KEYS, fallbackKey })
    .message;
}

watch(
  () => props.shop,
  async (shop) => {
    preview.value = null;
    typedName.value = "";
    acknowledged.value = false;
    error.value = "";
    if (!shop) return;
    loading.value = true;
    try {
      const res = await api.get(`/restaurants/${shop.id}/deletion-preview`);
      if (props.shop?.id !== shop.id) return;
      preview.value = res.data.data as DeletionPreview;
    } catch (e) {
      error.value = fail(e, "shopManagement.delete.errors.previewFailed");
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

function close() {
  if (!deleting.value) emit("close");
}

async function submit() {
  if (!props.shop || !preview.value || !canConfirm.value) return;
  const shop = props.shop;
  deleting.value = true;
  error.value = "";
  try {
    const res = await api.delete<{ totalRows: number }>(
      `/restaurants/${shop.id}/permanent`,
      {
        confirmName: typedName.value,
        acknowledgeFinancialRecords: acknowledged.value,
      },
    );
    toast.success(
      t("shopManagement.delete.success", {
        count: res.data.data?.totalRows ?? 0,
      }),
    );
    emit("deleted", shop.id);
  } catch (e) {
    error.value = fail(e, "shopManagement.delete.errors.failed");
  } finally {
    deleting.value = false;
  }
}
</script>
