<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("pages.platformTenants") }}</h1>
      <p>{{ t("platformTenants.subtitle") }}</p>
    </header>

    <section class="ui-panel" :aria-busy="loading">
      <div class="ui-toolbar p-4">
        <div class="relative min-w-60 flex-1">
          <MagnifyingGlassIcon
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model.trim="search"
            type="search"
            data-testid="tenant-search"
            :placeholder="t('platformTenants.searchPlaceholder')"
            :aria-label="t('platformTenants.search')"
            class="w-full pl-10"
            @input="debouncedReload"
          />
        </div>
        <select
          v-model="status"
          data-testid="tenant-status-filter"
          :aria-label="t('platformTenants.columns.status')"
          @change="load(1)"
        >
          <option value="">{{ t("platformTenants.allStatuses") }}</option>
          <option v-for="value in TENANT_STATUSES" :key="value" :value="value">
            {{ t(`platformTenants.status.${value}`) }}
          </option>
        </select>
      </div>

      <LoadError
        v-if="loadError"
        data-testid="tenant-load-error"
        :title="t('platformTenants.loadFailed')"
        @retry="load(page)"
      />
      <div
        v-else-if="loading && !tenants.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>
      <div
        v-else-if="!tenants.length"
        class="ui-empty-state"
        data-testid="tenant-empty"
      >
        <BuildingStorefrontIcon aria-hidden="true" />
        <h2>{{ t("platformTenants.empty") }}</h2>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="tenant in tenants"
          :key="tenant.id"
          :data-testid="`tenant-row-${tenant.id}`"
          :data-status="tenant.status"
          class="p-4 text-sm"
        >
          <div class="flex items-center justify-between gap-3">
            <p class="min-w-0 truncate font-medium">
              {{ tenant.businessName }}
            </p>
            <span :class="statusBadge(tenant.status)">
              {{ t(`platformTenants.status.${tenant.status}`) }}
            </span>
          </div>
          <p class="truncate text-ios-secondary">{{ tenant.contactEmail }}</p>
          <div class="flex items-center justify-between gap-3">
            <p class="text-xs text-ios-secondary">
              {{ tenant.ownerUsername || "—" }} ·
              {{ formatDate(tenant.createdAt) }}
            </p>
            <button
              v-if="tenant.platformRestaurantId"
              type="button"
              :data-testid="`tenant-manage-${tenant.id}`"
              class="btn-ghost btn-sm"
              @click="manage(tenant)"
            >
              {{ t("platform.manage") }}
            </button>
          </div>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("platformTenants.columns.business") }}</th>
              <th>{{ t("platformTenants.columns.contact") }}</th>
              <th>{{ t("platformTenants.columns.owner") }}</th>
              <th>{{ t("platformTenants.columns.status") }}</th>
              <th>{{ t("platformTenants.columns.createdAt") }}</th>
              <th>
                <span class="sr-only">{{ t("platform.manage") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="tenant in tenants"
              :key="tenant.id"
              :data-testid="`tenant-row-${tenant.id}`"
              :data-status="tenant.status"
            >
              <td class="font-medium">{{ tenant.businessName }}</td>
              <td class="text-ios-secondary">
                <div>{{ tenant.contactEmail }}</div>
                <div>{{ tenant.contactPhone || "—" }}</div>
              </td>
              <td class="text-ios-secondary">
                {{ tenant.ownerUsername || "—" }}
              </td>
              <td>
                <span :class="statusBadge(tenant.status)">
                  {{ t(`platformTenants.status.${tenant.status}`) }}
                </span>
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ formatDate(tenant.createdAt) }}
              </td>
              <td class="text-end">
                <button
                  v-if="tenant.platformRestaurantId"
                  type="button"
                  :data-testid="`tenant-manage-${tenant.id}`"
                  class="btn-ghost btn-sm"
                  @click="manage(tenant)"
                >
                  {{ t("platform.manage") }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        v-if="!loadError"
        class="border-t border-ios-separator"
        :page="page"
        :pages="totalPages"
        :total="total"
        test-id="tenant"
        @change="load"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import {
  BuildingStorefrontIcon,
  MagnifyingGlassIcon,
} from "@heroicons/vue/24/outline";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useI18n } from "@/i18n";
import {
  platformTenantsService,
  TENANT_STATUSES,
  type PlatformTenant,
  type TenantStatus,
} from "@/services/platformTenantsService";
import { useAuthStore } from "@/stores/auth";
import { markErrorHandled } from "@/utils/errorHandler";

const PAGE_SIZE = 20;

const { t } = useI18n();
const { formatDate } = useDateFormatter();
const isCompact = useIsCompactViewport();
const router = useRouter();
const authStore = useAuthStore();

const tenants = ref<PlatformTenant[]>([]);
const search = ref("");
const status = ref<TenantStatus | "">("");
const page = ref(1);
const total = ref(0);
const totalPages = ref(1);
const loading = ref(true);
const loadError = ref(false);

let latestRequest = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

async function load(nextPage: number) {
  clearTimeout(searchTimer);
  const request = ++latestRequest;
  page.value = nextPage;
  loading.value = true;
  loadError.value = false;
  try {
    const result = await platformTenantsService.list({
      page: nextPage,
      limit: PAGE_SIZE,
      search: search.value || undefined,
      status: status.value || undefined,
    });
    if (request !== latestRequest) return;
    tenants.value = result.tenants;
    total.value = result.total;
    totalPages.value = result.totalPages;
  } catch (error) {
    if (request !== latestRequest) return;
    // The page itself shows the failure, so skip the client's toast.
    markErrorHandled(error);
    loadError.value = true;
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function debouncedReload() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => load(1), 300);
}

function statusBadge(value: TenantStatus) {
  if (value === "active") return "badge badge-success";
  if (value === "suspended" || value === "terminated")
    return "badge badge-danger";
  return "badge badge-warning";
}

function manage(tenant: PlatformTenant) {
  if (!tenant.platformRestaurantId) return;
  authStore.selectRestaurant(tenant.platformRestaurantId, tenant.businessName);
  router.push("/dashboard");
}

onMounted(() => load(1));
onBeforeUnmount(() => clearTimeout(searchTimer));
</script>
