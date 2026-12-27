<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useHealthStore } from "@/stores/health";
import { RouterLink } from "vue-router";
import { ArrowPathIcon, HeartIcon } from "@heroicons/vue/24/outline";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { healthStatusBadge, healthStatusLabel } from "@/utils/status";
import type { HealthCheck } from "@/types";

const { t, locale } = useI18n();
const healthStore = useHealthStore();
const isCompact = useIsCompactViewport();
const refreshing = ref(false);
const failed = ref(false);

const COMPONENTS = ["api", "database", "cache", "storage"] as const;

const load = async () => {
  refreshing.value = true;
  try {
    await healthStore.fetchAllHealthChecks();
    failed.value = false;
  } catch {
    failed.value = true;
  } finally {
    refreshing.value = false;
  }
};
onMounted(load);

/** Something has been measured; until then a figure is a dash, not a zero. */
const known = computed(() => healthStore.lastUpdated !== null);

/** Problems first, so nobody has to look for them. */
const rank = { down: 0, degraded: 1, unknown: 2, healthy: 3 };
const checks = computed(() =>
  [...healthStore.healthChecks].sort((a, b) => rank[a.status] - rank[b.status]),
);
const measured = computed(() =>
  healthStore.healthChecks.some((check) => check.responseTimeMs !== undefined),
);
const everChecked = computed(() =>
  healthStore.healthChecks.some((check) => check.checkedAt),
);
const hasDetails = computed(() =>
  healthStore.healthChecks.some((check) => check.details),
);

const counts = computed(() => [
  { status: "healthy", value: healthStore.healthyCount, tone: "" },
  {
    status: "degraded",
    value: healthStore.degradedCount,
    tone: "text-ios-orange",
  },
  { status: "down", value: healthStore.downCount, tone: "text-ios-red" },
]);

const responseTime = (check: HealthCheck) =>
  check.responseTimeMs !== undefined
    ? `${check.responseTimeMs} ms`
    : t("common.noData");
const checkedAt = (check: HealthCheck) =>
  check.checkedAt
    ? new Date(check.checkedAt).toLocaleString(locale.value)
    : t("common.noData");
</script>

<template>
  <div class="ui-page" data-testid="management-health-page">
    <header class="ui-page-heading">
      <h1>{{ t("health.title") }}</h1>
      <button
        type="button"
        class="btn-secondary"
        :disabled="refreshing"
        @click="load"
      >
        <ArrowPathIcon
          class="h-4 w-4"
          :class="{ 'animate-spin': refreshing }"
          aria-hidden="true"
        />
        {{ refreshing ? t("health.refreshing") : t("health.refresh") }}
      </button>
      <p>
        {{ t("health.subtitle") }}
        <template v-if="healthStore.lastUpdated">
          · {{ t("health.lastUpdated") }}
          {{ healthStore.lastUpdated.toLocaleTimeString(locale) }}
        </template>
      </p>
    </header>

    <LoadError
      v-if="failed && !known"
      class="ui-panel"
      :title="t('common.loadFailed')"
      :busy="refreshing"
      @retry="load"
    />
    <div
      v-else-if="failed"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
      role="alert"
    >
      <p class="text-sm">{{ t("common.loadFailed") }}</p>
      <button type="button" class="btn-secondary" @click="load">
        {{ t("common.retry") }}
      </button>
    </div>

    <dl v-if="!failed || known" class="ui-stat-strip">
      <div v-for="count in counts" :key="count.status" class="ui-stat">
        <dt>{{ t(`health.status.${count.status}`) }}</dt>
        <dd class="ui-stat-value" :class="count.value > 0 && count.tone">
          {{ known ? count.value : "–" }}
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("health.avgResponseTime") }}</dt>
        <dd v-if="measured" class="ui-stat-value">
          {{ healthStore.averageResponseTime }} ms
        </dd>
        <dd v-else class="ui-stat-value text-ios-secondary">
          {{ known ? t("common.noData") : "–" }}
        </dd>
      </div>
    </dl>

    <section v-if="!failed || known" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">{{ t("health.all.title") }}</h2>

      <div
        v-if="healthStore.loading && !checks.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-12" />
      </div>

      <div v-else-if="!checks.length" class="ui-empty-state">
        <HeartIcon aria-hidden="true" />
        <h3>{{ t("health.all.empty") }}</h3>
        <p>{{ t("health.all.emptyHint") }}</p>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li v-for="check in checks" :key="check.id" class="p-4">
          <div class="flex items-center justify-between gap-3">
            <RouterLink
              :to="`/tenants/${check.tenantId}`"
              class="ui-link flex min-h-11 min-w-0 items-center truncate"
            >
              {{ check.tenantName || check.tenantId }}
            </RouterLink>
            <span :class="healthStatusBadge(check.status)">
              {{ healthStatusLabel(t, check.status) }}
            </span>
          </div>
          <p v-if="check.checkedAt" class="text-xs text-ios-secondary">
            {{ t("health.column.responseTime") }}: {{ responseTime(check) }} ·
            {{ t("health.column.checkedAt") }}: {{ checkedAt(check) }}
          </p>
          <p v-if="check.details" class="mt-2 flex flex-wrap gap-2">
            <template v-for="part in COMPONENTS" :key="part">
              <span
                v-if="check.details[part]"
                :class="healthStatusBadge(check.details[part]!)"
              >
                {{ t(`health.column.${part}`) }}
                {{ healthStatusLabel(t, check.details[part]!) }}
              </span>
            </template>
          </p>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("health.column.tenant") }}</th>
              <th>{{ t("health.column.status") }}</th>
              <th v-if="measured" class="text-end">
                {{ t("health.column.responseTime") }}
              </th>
              <template v-if="hasDetails">
                <th v-for="part in COMPONENTS" :key="part">
                  {{ t(`health.column.${part}`) }}
                </th>
              </template>
              <th v-if="everChecked">{{ t("health.column.checkedAt") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="check in checks" :key="check.id">
              <td>
                <RouterLink :to="`/tenants/${check.tenantId}`" class="ui-link">
                  {{ check.tenantName || check.tenantId }}
                </RouterLink>
              </td>
              <td>
                <span :class="healthStatusBadge(check.status)">
                  {{ healthStatusLabel(t, check.status) }}
                </span>
              </td>
              <td v-if="measured" class="text-end">
                {{ responseTime(check) }}
              </td>
              <template v-if="hasDetails">
                <td v-for="part in COMPONENTS" :key="part">
                  <span
                    v-if="check.details?.[part]"
                    :class="healthStatusBadge(check.details[part]!)"
                  >
                    {{ healthStatusLabel(t, check.details[part]!) }}
                  </span>
                  <span v-else class="text-ios-tertiary">-</span>
                </td>
              </template>
              <td v-if="everChecked" class="text-ios-secondary">
                {{ checkedAt(check) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
