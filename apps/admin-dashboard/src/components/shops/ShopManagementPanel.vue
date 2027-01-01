<template>
  <section class="ui-panel" data-testid="shop-management-panel">
    <div class="p-4">
      <h2 class="text-base font-semibold">{{ t("shopManagement.title") }}</h2>
      <p class="mt-1 text-sm text-ios-secondary">
        {{ t("shopManagement.description") }}
      </p>
    </div>

    <LoadError
      v-if="loadError"
      :title="t('shopManagement.loadFailed')"
      @retry="load"
    />
    <div
      v-else-if="loading"
      class="space-y-3 p-4 pt-0"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 3" :key="n" class="ui-skeleton h-12" />
    </div>
    <ul
      v-else
      class="divide-y divide-ios-separator border-t border-ios-separator"
    >
      <li
        v-for="shop in shops"
        :key="shop.id"
        :data-testid="`shop-row-${shop.id}`"
        :data-status="shop.isActive === false ? 'inactive' : 'active'"
        class="flex items-center gap-3 p-4"
      >
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-semibold [overflow-wrap:anywhere]">
              {{ shop.name }}
            </span>
            <span
              class="badge"
              :class="shop.isActive !== false && 'badge-success'"
            >
              {{
                shop.isActive === false
                  ? t("shopManagement.deactivated")
                  : t("shopManagement.active")
              }}
            </span>
            <span v-if="shop.isDemo" class="badge badge-warning">
              {{ t("shopManagement.demo") }}
            </span>
          </div>
          <p class="text-xs text-ios-secondary [overflow-wrap:anywhere]">
            {{ t("shopManagement.slug") }} {{ shop.loginSlug || "—" }}
          </p>
        </div>
        <template v-if="canManage && !shop.isDemo">
          <button
            v-if="shop.isActive !== false"
            type="button"
            :data-testid="`shop-deactivate-${shop.id}`"
            class="btn-secondary btn-sm shrink-0"
            :disabled="writes.isPending(shop.id)"
            @click="deactivate(shop)"
          >
            {{
              writes.isPending(shop.id)
                ? t("common.processing")
                : t("shopManagement.deactivate")
            }}
          </button>
          <button
            v-else
            type="button"
            :data-testid="`shop-delete-${shop.id}`"
            class="btn-secondary btn-sm shrink-0 text-ios-red"
            @click="deleteTarget = shop"
          >
            {{ t("shopManagement.deletePermanently") }}
          </button>
        </template>
      </li>
    </ul>

    <PermanentDeleteShopModal
      v-if="canManage"
      :shop="deleteTarget"
      @close="deleteTarget = null"
      @deleted="onDeleted"
    />
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { api, unwrapApiList } from "@/services/api";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useRowWrites } from "@/composables/useRowWrites";
import { markErrorHandled } from "@/utils/errorHandler";
import PermanentDeleteShopModal from "./PermanentDeleteShopModal.vue";

interface Shop {
  id: string;
  name: string;
  loginSlug?: string | null;
  isActive?: boolean;
  isDemo?: boolean;
}

// canManage mirrors the API's administrator-tier check; the API still enforces it.
defineProps<{ canManage: boolean }>();

const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();

const shops = ref<Shop[]>([]);
const deleteTarget = ref<Shop | null>(null);

const writes = useRowWrites<string>();
const loading = ref(true);
const loadError = ref(false);

async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    const res = await api.get<Shop[]>("/restaurants", {
      params: { includeInactive: true, limit: 100 },
    });
    shops.value = unwrapApiList<Shop>(res.data?.data);
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

onMounted(load);

async function deactivate(shop: Shop) {
  const ok = await confirm({
    type: "danger",
    title: t("shopManagement.deactivateConfirmTitle", { name: shop.name }),
    message: t("shopManagement.deactivateConfirmMessage"),
    confirmLabel: t("shopManagement.deactivate"),
  });
  if (!ok) return;
  await writes.run(shop.id, async () => {
    try {
      await api.delete(`/restaurants/${shop.id}`);
      shop.isActive = false;
      toast.success(t("shopManagement.deactivated"));
    } catch (e) {
      markErrorHandled(e);
      toast.error(
        resolveUserFacingError(e, t, {
          fallbackKey: "shopManagement.deactivateFailed",
        }).message,
      );
    }
  });
}

function onDeleted(id: string) {
  shops.value = shops.value.filter((s) => s.id !== id);
  deleteTarget.value = null;
}
</script>
