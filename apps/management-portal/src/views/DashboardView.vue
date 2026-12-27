<script setup lang="ts">
import { onMounted, computed, ref } from "vue";
import { useTenantsStore } from "@/stores/tenants";
import { useHealthStore } from "@/stores/health";
import { RouterLink } from "vue-router";
import {
  BuildingStorefrontIcon,
  ExclamationTriangleIcon,
} from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { tenantStatusBadge, tenantStatusLabel } from "@/utils/status";

const { t, locale } = useI18n();
const tenantsStore = useTenantsStore();
const healthStore = useHealthStore();
const tenantsFailed = ref(false);
const healthFailed = ref(false);

const load = async () => {
  const [tenants, health] = await Promise.allSettled([
    tenantsStore.fetchTenants(),
    healthStore.fetchAllHealthChecks(),
  ]);
  tenantsFailed.value = tenants.status === "rejected";
  healthFailed.value = health.status === "rejected";
};
onMounted(load);
// Never loaded is not the same as none: a dash, not a zero.
const tenantsUnknown = computed(
  () =>
    !tenantsStore.tenants.length &&
    (tenantsFailed.value || tenantsStore.loading),
);
const healthUnknown = computed(() => healthStore.lastUpdated === null);

const stats = computed(() => [
  {
    key: "totalTenants",
    value: tenantsStore.totalTenants,
    unknown: tenantsUnknown.value,
  },
  {
    key: "active",
    value: tenantsStore.statusCounts.active,
    unknown: tenantsUnknown.value,
  },
  {
    key: "pending",
    unknown: tenantsUnknown.value,
    value:
      tenantsStore.statusCounts.pending +
      tenantsStore.statusCounts.provisioning,
    tone: "text-ios-orange",
  },
  {
    key: "unhealthy",
    unknown: healthUnknown.value,
    value: healthStore.degradedCount + healthStore.downCount,
    tone: "text-ios-red",
  },
]);

const recentIssues = computed(() =>
  [
    ...healthStore.groupedByStatus.down,
    ...healthStore.groupedByStatus.degraded,
  ].slice(0, 5),
);

const healthRows = computed(() => [
  { status: "healthy", count: healthStore.healthyCount },
  { status: "degraded", count: healthStore.degradedCount },
  { status: "down", count: healthStore.downCount },
]);
</script>

<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("dashboard.title") }}</h1>
      <p>{{ t("dashboard.subtitle") }}</p>
    </header>

    <div
      v-if="tenantsFailed || healthFailed"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
      role="alert"
    >
      <p class="text-sm">{{ t("common.loadFailed") }}</p>
      <button type="button" class="btn-secondary" @click="load">
        {{ t("common.retry") }}
      </button>
    </div>

    <dl class="ui-stat-strip">
      <div v-for="stat in stats" :key="stat.key" class="ui-stat">
        <dt>{{ t(`dashboard.stats.${stat.key}`) }}</dt>
        <dd class="ui-stat-value" :class="stat.value > 0 && stat.tone">
          {{ stat.unknown ? "–" : stat.value }}
        </dd>
      </div>
    </dl>

    <section
      v-if="tenantsStore.pendingTenants.length || recentIssues.length"
      class="ui-panel"
    >
      <h2 class="p-4 text-base font-semibold">
        {{ t("dashboard.pending.title") }}
      </h2>
      <ul class="divide-y divide-ios-separator border-t border-ios-separator">
        <li
          v-for="tenant in tenantsStore.pendingTenants.slice(0, 3)"
          :key="tenant.id"
          class="flex items-center justify-between gap-3 px-4 py-2"
        >
          <div class="min-w-0">
            <p class="truncate text-sm font-medium">
              {{ tenant.businessName }}
            </p>
            <p class="text-xs text-ios-secondary">
              {{ t("dashboard.pending.waitingProvision") }}
            </p>
          </div>
          <RouterLink
            :to="`/tenants/${tenant.id}`"
            class="btn-secondary btn-sm shrink-0"
          >
            {{ t("dashboard.pending.handle") }}
          </RouterLink>
        </li>
        <li
          v-for="issue in recentIssues"
          :key="issue.id"
          class="flex items-center justify-between gap-3 px-4 py-2"
        >
          <div class="flex min-w-0 items-center gap-3">
            <ExclamationTriangleIcon
              class="h-5 w-5 shrink-0"
              :class="
                issue.status === 'down' ? 'text-ios-red' : 'text-ios-orange'
              "
              aria-hidden="true"
            />
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">
                {{ issue.tenantName || issue.tenantId }}
              </p>
              <p class="text-xs text-ios-secondary">
                {{
                  issue.status === "down"
                    ? t("dashboard.pending.serviceDown")
                    : t("dashboard.pending.serviceDegraded")
                }}
              </p>
            </div>
          </div>
          <RouterLink
            :to="`/tenants/${issue.tenantId}`"
            class="btn-secondary btn-sm shrink-0"
          >
            {{ t("common.view") }}
          </RouterLink>
        </li>
      </ul>
    </section>

    <div class="grid items-start gap-6 lg:grid-cols-3">
      <section class="ui-panel lg:col-span-2">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("dashboard.recentTenants.title") }}
          </h2>
          <RouterLink to="/tenants" class="ui-link">
            {{ t("common.viewAll") }}
          </RouterLink>
        </div>

        <div
          v-if="tenantsStore.loading && !tenantsStore.tenants.length"
          class="space-y-3 p-4 pt-0"
          role="status"
          :aria-label="t('common.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
        </div>
        <p
          v-else-if="tenantsUnknown"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("common.loadFailed") }}
        </p>
        <div v-else-if="!tenantsStore.tenants.length" class="ui-empty-state">
          <BuildingStorefrontIcon aria-hidden="true" />
          <h3>{{ t("tenants.empty.none") }}</h3>
          <RouterLink to="/tenants" class="btn-secondary mt-2">
            {{ t("tenants.create") }}
          </RouterLink>
        </div>
        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li
            v-for="tenant in tenantsStore.tenants.slice(0, 5)"
            :key="tenant.id"
          >
            <RouterLink
              :to="`/tenants/${tenant.id}`"
              class="flex min-h-14 items-center justify-between gap-3 px-4 py-2"
            >
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium">
                  {{ tenant.businessName }}
                </span>
                <span class="block text-xs text-ios-secondary">
                  {{ new Date(tenant.createdAt).toLocaleDateString(locale) }}
                  <template v-if="tenant.deployedVersion">
                    · v{{ tenant.deployedVersion }}
                  </template>
                </span>
              </span>
              <span :class="tenantStatusBadge(tenant.status)">
                {{ tenantStatusLabel(t, tenant.status) }}
              </span>
            </RouterLink>
          </li>
        </ul>
      </section>

      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("dashboard.health.title") }}
          </h2>
          <RouterLink to="/health" class="ui-link">
            {{ t("common.viewAll") }}
          </RouterLink>
        </div>
        <div
          v-if="healthUnknown && !healthFailed"
          class="ui-skeleton mx-4 mb-4 h-11"
          role="status"
          :aria-label="t('common.loading')"
        />
        <p
          v-else-if="!healthRows.some((row) => row.count)"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ healthUnknown ? t("common.loadFailed") : t("common.noData") }}
        </p>
        <dl
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator text-sm"
        >
          <div
            v-for="row in healthRows"
            :key="row.status"
            class="flex justify-between px-4 py-3"
          >
            <dt>{{ t(`health.status.${row.status}`) }}</dt>
            <dd class="font-semibold tabular-nums">{{ row.count }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </div>
</template>
