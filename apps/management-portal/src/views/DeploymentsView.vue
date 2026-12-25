<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { useTenantsStore } from "@/stores/tenants";
import { deploymentsApi, isSemver } from "@/services/api";
import { useToast } from "vue-toastification";
import { RouterLink } from "vue-router";
import { RocketLaunchIcon } from "@heroicons/vue/24/outline";
import type { DeploymentLog } from "@/types";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useI18n } from "@/i18n";
import { deploymentStatusBadge, deploymentStatusLabel } from "@/utils/status";

const { t, locale } = useI18n();
const tenantsStore = useTenantsStore();
const toast = useToast();

// 狀態
const selectedTenants = ref<string[]>([]);
const targetVersion = ref("");
const deploying = ref(false);
const recentDeployments = ref<(DeploymentLog & { tenantName?: string })[]>([]);

// 載入資料；租戶清單失敗時由 store.error 顯示重試
const loadingHistory = ref(true);
const historyFailed = ref(false);
/** 租戶清單從未載入：沒有清單就不能部署，也不能說「沒有」 */
const tenantsUnknown = computed(
  () => !!tenantsStore.error && !tenantsStore.tenants.length,
);
const load = async () => {
  loadingHistory.value = true;
  try {
    await tenantsStore.fetchTenants();
    await loadRecentDeployments();
  } catch {
    // store.error 已記錄
  } finally {
    loadingHistory.value = false;
  }
};
onMounted(load);

// 載入最近部署
const loadRecentDeployments = async () => {
  const deployments: (DeploymentLog & { tenantName?: string })[] = [];
  let failed = false;
  for (const tenant of tenantsStore.activeTenants.slice(0, 10)) {
    try {
      const history = await deploymentsApi.getHistory(tenant.id);
      if (history.length > 0) {
        deployments.push({
          ...history[0],
          tenantName: tenant.businessName,
        });
      }
    } catch {
      failed = true;
    }
  }
  historyFailed.value = failed;
  recentDeployments.value = deployments.sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  );
};

// 可部署的租戶
const deployableTenants = computed(() =>
  tenantsStore.tenants.filter((t) => t.status === "active"),
);

// 全選/取消全選
const allSelected = computed({
  get: () =>
    deployableTenants.value.length > 0 &&
    selectedTenants.value.length === deployableTenants.value.length,
  set: (val) => {
    selectedTenants.value = val ? deployableTenants.value.map((t) => t.id) : [];
  },
});

// 批量部署
const handleBatchDeploy = async () => {
  if (selectedTenants.value.length === 0) {
    toast.warning(t("deployments.validation.selectTenant"));
    return;
  }
  const version = targetVersion.value.trim();
  if (!isSemver(version)) {
    toast.warning(t("deployments.validation.enterVersion"));
    return;
  }

  deploying.value = true;
  try {
    const result = await deploymentsApi.batchDeploy({
      tenantIds: selectedTenants.value,
      targetVersion: version,
    });
    toast.success(t("deployments.toast.queuedCount", { count: result.queued }));
    if (result.failed.length > 0) {
      toast.warning(
        t("deployments.toast.failedCount", { count: result.failed.length }),
      );
    }
    selectedTenants.value = [];
    await loadRecentDeployments();
  } catch (e) {
    toast.error(t("deployments.toast.batchFailed"));
  } finally {
    deploying.value = false;
  }
};
</script>

<template>
  <div class="ui-page" data-testid="management-deployments-page">
    <header class="ui-page-heading">
      <h1>{{ t("deployments.title") }}</h1>
      <p>{{ t("deployments.subtitle") }}</p>
    </header>

    <LoadError
      v-if="tenantsUnknown"
      class="ui-panel"
      :title="t('common.loadFailed')"
      :busy="loadingHistory"
      @retry="load"
    />
    <div
      v-else-if="tenantsStore.error || historyFailed"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
      role="alert"
    >
      <p class="text-sm">{{ t("common.loadFailed") }}</p>
      <button type="button" class="btn-secondary" @click="load">
        {{ t("common.retry") }}
      </button>
    </div>

    <form
      v-if="!tenantsUnknown"
      class="ui-panel"
      @submit.prevent="handleBatchDeploy"
    >
      <div class="p-4">
        <h2 class="text-base font-semibold">
          {{ t("deployments.batch.title") }}
        </h2>
        <label for="deployment-target-version" class="label mt-4">
          {{ t("deployments.batch.targetVersion") }}
        </label>
        <input
          id="deployment-target-version"
          v-model="targetVersion"
          type="text"
          autocomplete="off"
          class="w-full sm:max-w-xs"
          :placeholder="t('deployments.batch.versionPlaceholder')"
        />
      </div>

      <div
        class="flex items-center justify-between gap-3 border-t border-ios-separator px-4"
      >
        <h3 class="text-sm font-semibold">
          {{ t("deployments.batch.selectTenants") }}
        </h3>
        <label class="flex min-h-11 items-center gap-2 text-sm">
          {{ t("common.selectAll") }}
          <input
            v-model="allSelected"
            type="checkbox"
            :disabled="!deployableTenants.length"
          />
        </label>
      </div>
      <ul
        class="max-h-80 divide-y divide-ios-separator overflow-y-auto border-t border-ios-separator"
      >
        <li v-for="tenant in deployableTenants" :key="tenant.id">
          <label class="flex min-h-14 cursor-pointer items-center gap-3 px-4">
            <input
              :id="tenant.id"
              v-model="selectedTenants"
              type="checkbox"
              :value="tenant.id"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium">
                {{ tenant.businessName }}
              </span>
              <span class="block text-xs text-ios-secondary">
                {{ t("deployments.batch.currentVersionLabel")
                }}{{
                  tenant.deployedVersion || t("deployments.batch.notDeployed")
                }}
              </span>
            </span>
          </label>
        </li>
        <li
          v-if="!deployableTenants.length"
          class="px-4 py-3 text-sm text-ios-secondary"
        >
          {{ t("deployments.batch.noTenants") }}
        </li>
      </ul>

      <div class="flex justify-end border-t border-ios-separator p-4">
        <button
          type="submit"
          class="btn-primary w-full sm:w-auto"
          :disabled="deploying || selectedTenants.length === 0"
        >
          <RocketLaunchIcon class="h-4 w-4" aria-hidden="true" />
          {{
            deploying
              ? t("deployments.batch.deploying")
              : t("deployments.batch.deployWithCount", {
                  count: selectedTenants.length,
                })
          }}
        </button>
      </div>
    </form>

    <section
      v-if="!tenantsUnknown && (recentDeployments.length || !historyFailed)"
      class="ui-panel"
    >
      <h2 class="p-4 text-base font-semibold">
        {{ t("deployments.recent.title") }}
      </h2>
      <div
        v-if="loadingHistory && !recentDeployments.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-12" />
      </div>
      <div v-else-if="!recentDeployments.length" class="ui-empty-state">
        <RocketLaunchIcon aria-hidden="true" />
        <h3>{{ t("deployments.recent.empty") }}</h3>
        <p>{{ t("deployments.recent.emptyHint") }}</p>
      </div>
      <ul
        v-else
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="deployment in recentDeployments"
          :key="deployment.id"
          class="flex items-center justify-between gap-3 px-4 py-2"
        >
          <div class="min-w-0">
            <RouterLink
              :to="`/tenants/${deployment.tenantId}`"
              class="ui-link flex min-h-11 items-center truncate"
            >
              {{ deployment.tenantName }}
            </RouterLink>
            <p class="text-xs text-ios-secondary">
              {{
                deployment.fromVersion ? `v${deployment.fromVersion} → ` : ""
              }}v{{ deployment.toVersion }} ·
              {{ new Date(deployment.startedAt).toLocaleString(locale) }}
            </p>
          </div>
          <span :class="deploymentStatusBadge(deployment.status)">
            {{ deploymentStatusLabel(t, deployment.status) }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
