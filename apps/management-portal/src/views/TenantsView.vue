<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { useTenantsStore } from "@/stores/tenants";
import { RouterLink } from "vue-router";
import { useToast } from "vue-toastification";
import {
  PlusIcon,
  MagnifyingGlassIcon,
  BuildingStorefrontIcon,
} from "@heroicons/vue/24/outline";
import CreateTenantModal from "@/components/tenants/CreateTenantModal.vue";
import type { TenantStatus } from "@/types";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { tenantStatusBadge, tenantStatusLabel } from "@/utils/status";

const { t, locale } = useI18n();
const isCompact = useIsCompactViewport();
const tenantsStore = useTenantsStore();
const toast = useToast();

// 狀態
const showCreateModal = ref(false);
const searchQuery = ref("");
const statusFilter = ref<TenantStatus | "all">("all");

// 載入資料；失敗時由 store.error 顯示重試
const load = () => tenantsStore.fetchTenants().catch(() => {});
onMounted(load);

const hasFilters = computed(
  () => searchQuery.value !== "" || statusFilter.value !== "all",
);
const clearFilters = () => {
  searchQuery.value = "";
  statusFilter.value = "all";
};
const formatDate = (value: string) =>
  new Date(value).toLocaleDateString(locale.value);

// 過濾後的租戶列表
const filteredTenants = computed(() => {
  let result = tenantsStore.tenants;

  // 搜索過濾
  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase();
    result = result.filter(
      (t) =>
        t.businessName.toLowerCase().includes(query) ||
        t.contactEmail.toLowerCase().includes(query) ||
        t.subdomain?.toLowerCase().includes(query),
    );
  }

  // 狀態過濾
  if (statusFilter.value !== "all") {
    result = result.filter((t) => t.status === statusFilter.value);
  }

  return result;
});

const STATUSES: TenantStatus[] = [
  "active",
  "pending",
  "provisioning",
  "suspended",
  "terminated",
];

// 處理創建成功
const handleCreateSuccess = () => {
  showCreateModal.value = false;
  toast.success(t("tenants.toast.createSuccess"));
};
</script>

<template>
  <div class="ui-page" data-testid="management-tenants-page">
    <header class="ui-page-heading">
      <h1>{{ t("tenants.title") }}</h1>
      <button
        type="button"
        data-testid="management-tenant-create-open"
        class="btn-primary"
        @click="showCreateModal = true"
      >
        <PlusIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("tenants.create") }}
      </button>
      <p>{{ t("tenants.subtitle") }}</p>
    </header>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="relative min-w-60 flex-1">
          <MagnifyingGlassIcon
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            id="tenant-search"
            v-model="searchQuery"
            type="search"
            :placeholder="t('tenants.filter.searchPlaceholder')"
            :aria-label="t('tenants.filter.searchPlaceholder')"
            class="w-full pl-10"
          />
        </div>
        <select
          id="tenant-status"
          v-model="statusFilter"
          :aria-label="t('tenants.column.status')"
        >
          <option value="all">{{ t("tenants.filter.allStatuses") }}</option>
          <option v-for="status in STATUSES" :key="status" :value="status">
            {{ tenantStatusLabel(t, status) }}
          </option>
        </select>
      </div>

      <div
        v-if="tenantsStore.loading && !tenantsStore.tenants.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-12" />
      </div>

      <div
        v-else-if="tenantsStore.error && !tenantsStore.tenants.length"
        class="ui-empty-state"
        role="alert"
      >
        <h2>{{ t("common.loadFailed") }}</h2>
        <button type="button" class="btn-secondary mt-2" @click="load">
          {{ t("common.retry") }}
        </button>
      </div>

      <div v-else-if="!filteredTenants.length" class="ui-empty-state">
        <BuildingStorefrontIcon aria-hidden="true" />
        <h2>
          {{
            hasFilters ? t("tenants.empty.noResults") : t("tenants.empty.none")
          }}
        </h2>
        <p>
          {{
            hasFilters
              ? t("tenants.empty.tryAdjust")
              : t("tenants.empty.createFirst")
          }}
        </p>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary mt-2"
          @click="clearFilters"
        >
          {{ t("common.clearFilters") }}
        </button>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="tenant in filteredTenants"
          :key="tenant.id"
          data-testid="management-tenant-row"
          :data-tenant-id="tenant.id"
          class="p-4"
        >
          <div class="flex items-center justify-between gap-3">
            <RouterLink
              :to="`/tenants/${tenant.id}`"
              class="ui-link flex min-h-11 min-w-0 items-center truncate"
            >
              {{ tenant.businessName }}
            </RouterLink>
            <span :class="tenantStatusBadge(tenant.status)">
              {{ tenantStatusLabel(t, tenant.status) }}
            </span>
          </div>
          <p class="truncate text-sm">{{ tenant.contactEmail }}</p>
          <p class="mt-1 text-xs text-ios-secondary [overflow-wrap:anywhere]">
            {{ formatDate(tenant.createdAt) }}
            <template v-if="tenant.subdomain">
              · {{ tenant.subdomain }}.makanmasak.com
            </template>
          </p>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("tenants.column.businessName") }}</th>
              <th>{{ t("tenants.column.status") }}</th>
              <th>{{ t("tenants.column.contactEmail") }}</th>
              <th>{{ t("tenants.column.subdomain") }}</th>
              <th class="hidden 2xl:table-cell">
                {{ t("tenants.column.deployedVersion") }}
              </th>
              <th>{{ t("tenants.column.createdAt") }}</th>
              <th>
                <span class="sr-only">{{ t("common.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="tenant in filteredTenants"
              :key="tenant.id"
              data-testid="management-tenant-row"
              :data-tenant-id="tenant.id"
            >
              <td class="font-medium">
                {{ tenant.businessName }}
                <span
                  v-if="tenant.customDomain"
                  class="block text-xs font-normal text-ios-secondary"
                >
                  {{ tenant.customDomain }}
                </span>
              </td>
              <td>
                <span :class="tenantStatusBadge(tenant.status)">
                  {{ tenantStatusLabel(t, tenant.status) }}
                </span>
              </td>
              <!-- Capped so every column fits a 1440px screen; the full
                   value is in the tooltip. -->
              <td>
                <span
                  class="block max-w-[12rem] truncate"
                  :title="tenant.contactEmail"
                >
                  {{ tenant.contactEmail }}
                </span>
              </td>
              <td class="text-ios-secondary">
                <span
                  class="block max-w-[14rem] truncate"
                  :title="
                    tenant.subdomain && `${tenant.subdomain}.makanmasak.com`
                  "
                >
                  {{
                    tenant.subdomain
                      ? `${tenant.subdomain}.makanmasak.com`
                      : "-"
                  }}
                </span>
              </td>
              <!-- Also on the tenant detail page; dropped below 2xl so status
                   and actions fit a 1440px screen. -->
              <td class="hidden text-ios-secondary 2xl:table-cell">
                {{
                  tenant.deployedVersion ? `v${tenant.deployedVersion}` : "-"
                }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ formatDate(tenant.createdAt) }}
              </td>
              <td class="text-end">
                <RouterLink
                  :to="`/tenants/${tenant.id}`"
                  class="btn-ghost btn-sm"
                >
                  {{ t("common.manage") }}
                </RouterLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <CreateTenantModal
      :show="showCreateModal"
      @close="showCreateModal = false"
      @success="handleCreateSuccess"
    />
  </div>
</template>
