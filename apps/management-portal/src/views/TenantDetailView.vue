<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useTenantsStore } from "@/stores/tenants";
import { isSemver } from "@/services/api";
import { useToast } from "vue-toastification";
import {
  ArrowLeftIcon,
  CloudIcon,
  HeartIcon,
  KeyIcon,
  PlayIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import type { ResourceType, TenantResource } from "@/types";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import {
  deploymentStatusBadge,
  deploymentStatusLabel,
  healthStatusBadge,
  healthStatusLabel,
  tenantStatusBadge,
  tenantStatusLabel,
} from "@/utils/status";

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const tenantsStore = useTenantsStore();
const toast = useToast();

const tenantId = computed(() => route.params.id as string);
const activeTab = ref<
  "overview" | "resources" | "deployments" | "health" | "license"
>("overview");

// 載入資料
watch(
  tenantId,
  async (id, _, onCleanup) => {
    if (!id) return;
    activeTab.value = "overview";
    onCleanup(() => tenantsStore.clearCurrentTenant());
    try {
      await tenantsStore.fetchTenant(id);
    } catch {
      toast.error(t("tenantDetail.toast.loadFailed"));
      router.push("/tenants");
    }
  },
  { immediate: true },
);

// 便捷存取
const tenant = computed(() => tenantsStore.currentTenant);
const resources = computed(() => tenantsStore.currentResources);
const deployments = computed(() => tenantsStore.currentDeployments);
const healthChecks = computed(() => tenantsStore.currentHealthChecks);
const licenses = computed(() => tenantsStore.currentLicenses);
const isCompact = useIsCompactViewport();

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString(locale.value);
const domain = computed(() =>
  tenant.value?.subdomain ? `${tenant.value.subdomain}.makanmasak.com` : "",
);

const basicRows = computed(() => {
  const x = tenant.value;
  if (!x) return [];
  return [
    ["businessName", x.businessName],
    ["contactEmail", x.contactEmail],
    ["contactPhone", x.contactPhone || "-"],
    ["subdomain", domain.value || "-"],
    ["customDomain", x.customDomain || "-"],
    ["createdAt", formatDateTime(x.createdAt)],
  ];
});
const deployRows = computed(() => [
  [
    "currentVersion",
    tenant.value?.deployedVersion
      ? `v${tenant.value.deployedVersion}`
      : t("tenantDetail.deployInfo.notDeployed"),
  ],
  [
    "resourceCount",
    `${resources.value.length} ${t("tenantDetail.deployInfo.itemSuffix")}`,
  ],
  [
    "lastDeploy",
    deployments.value[0] ? formatDateTime(deployments.value[0].startedAt) : "-",
  ],
]);

const resourceType = (type: ResourceType) => {
  const key = `tenantDetail.resource.type.${type}`;
  const label = t(key);
  return label === key ? type : label;
};
const RESOURCE_TONES: Record<TenantResource["status"], string> = {
  provisioned: "badge badge-success",
  pending: "badge badge-warning",
  failed: "badge badge-danger",
};

// 配置資源
const provisioning = ref(false);
const handleProvision = async () => {
  provisioning.value = true;
  try {
    const id = tenantId.value;
    await tenantsStore.provisionTenant(id);
    toast.success(t("tenantDetail.toast.provisionSuccess"));
    await tenantsStore.refreshTenant(id);
  } catch (e) {
    toast.error(t("tenantDetail.toast.provisionFailed"));
  } finally {
    provisioning.value = false;
  }
};

// 部署：重新部署沿用現有版本；從未部署過的租戶要先輸入版本
const deploying = ref(false);
const askingVersion = ref(false);
const version = ref("");
const versionError = ref(false);

const deploy = async (target: string, type: "initial" | "update") => {
  deploying.value = true;
  try {
    const id = tenantId.value;
    await tenantsStore.deployTenant(id, target, type);
    askingVersion.value = false;
    toast.success(t("tenantDetail.toast.deployStarted"));
    await tenantsStore.refreshTenant(id);
  } catch (e) {
    toast.error(t("tenantDetail.toast.deployFailed"));
  } finally {
    deploying.value = false;
  }
};

const handleDeploy = () => {
  const deployed = tenant.value?.deployedVersion?.trim();
  if (!deployed) {
    version.value = "";
    versionError.value = false;
    askingVersion.value = true;
  } else if (isSemver(deployed)) {
    void deploy(deployed, "update");
  } else {
    toast.warning(t("deployments.validation.enterVersion"));
  }
};

const submitVersion = () => {
  if (deploying.value) return;
  const target = version.value.trim();
  versionError.value = !isSemver(target);
  if (!versionError.value) void deploy(target, "initial");
};

// 標籤頁
const TABS = [
  "overview",
  "resources",
  "deployments",
  "health",
  "license",
] as const;
</script>

<template>
  <div class="ui-page" data-testid="management-tenant-detail-page">
    <button
      type="button"
      class="btn-ghost -mb-3 -ml-3 self-start"
      @click="router.push('/tenants')"
    >
      <ArrowLeftIcon class="h-4 w-4" aria-hidden="true" />
      {{ t("tenantDetail.backToList") }}
    </button>

    <div
      v-if="!tenant"
      class="space-y-4"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div class="ui-skeleton h-16" />
      <div class="ui-skeleton h-64" />
    </div>

    <template v-else>
      <header class="ui-page-heading">
        <div>
          <h1>{{ tenant.businessName }}</h1>
          <p class="flex flex-wrap items-center gap-2">
            <span :class="tenantStatusBadge(tenant.status)">
              {{ tenantStatusLabel(t, tenant.status) }}
            </span>
            <span v-if="domain">{{ domain }}</span>
          </p>
        </div>
        <div class="flex gap-2 empty:hidden">
          <button
            v-if="tenant.status === 'pending'"
            type="button"
            class="btn-primary"
            :disabled="provisioning || deploying"
            @click="handleProvision"
          >
            {{
              provisioning
                ? t("tenantDetail.provisioning")
                : t("tenantDetail.provisionResources")
            }}
          </button>
          <button
            v-if="tenant.status === 'active' || resources.length > 0"
            type="button"
            class="btn-secondary"
            data-testid="management-tenant-deploy"
            :disabled="provisioning || deploying"
            @click="handleDeploy"
          >
            {{
              deploying
                ? t("tenantDetail.deploying")
                : tenant.deployedVersion
                  ? t("tenantDetail.redeploy")
                  : t("tenantDetail.deploy")
            }}
          </button>
        </div>
      </header>

      <div class="ui-tabs" role="tablist" :aria-label="tenant.businessName">
        <button
          v-for="tab in TABS"
          :key="tab"
          type="button"
          role="tab"
          :data-testid="`management-tenant-tab-${tab}`"
          :aria-selected="activeTab === tab"
          @click="activeTab = tab"
        >
          {{ t(`tenantDetail.tabs.${tab}`) }}
        </button>
      </div>

      <div
        v-if="activeTab === 'overview'"
        data-testid="management-tenant-overview"
        class="grid grid-cols-1 items-start gap-6 lg:grid-cols-2"
      >
        <section
          v-for="group in [
            { key: 'basicInfo', rows: basicRows },
            { key: 'deployInfo', rows: deployRows },
          ]"
          :key="group.key"
          class="ui-panel"
        >
          <h2 class="p-4 text-base font-semibold">
            {{ t(`tenantDetail.${group.key}.title`) }}
          </h2>
          <dl
            class="divide-y divide-ios-separator border-t border-ios-separator text-sm"
          >
            <div
              v-for="[key, value] in group.rows"
              :key="key"
              class="flex justify-between gap-4 px-4 py-3"
            >
              <dt class="shrink-0 text-ios-secondary">
                {{ t(`tenantDetail.${group.key}.${key}`) }}
              </dt>
              <dd class="min-w-0 text-end [overflow-wrap:anywhere]">
                {{ value }}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <section
        v-else-if="activeTab === 'resources'"
        class="ui-panel"
        data-testid="management-tenant-resources"
      >
        <h2 class="p-4 text-base font-semibold">
          {{ t("tenantDetail.resources.title") }}
        </h2>
        <div v-if="!resources.length" class="ui-empty-state">
          <CloudIcon aria-hidden="true" />
          <h3>{{ t("tenantDetail.resources.empty") }}</h3>
        </div>
        <ul
          v-else-if="isCompact"
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li v-for="resource in resources" :key="resource.id" class="p-4">
            <div class="flex items-center justify-between gap-3">
              <span class="text-sm font-medium">
                {{ resourceType(resource.resourceType) }}
              </span>
              <span :class="RESOURCE_TONES[resource.status]">
                {{ t(`tenantDetail.resources.status.${resource.status}`) }}
              </span>
            </div>
            <p class="mt-1 font-mono text-xs [overflow-wrap:anywhere]">
              {{ resource.resourceName }}
            </p>
            <p class="mt-1 text-xs text-ios-secondary [overflow-wrap:anywhere]">
              {{ resource.resourceId || "-" }} ·
              {{ formatDateTime(resource.createdAt) }}
            </p>
          </li>
        </ul>
        <div v-else class="ui-table-scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t("tenantDetail.resources.column.type") }}</th>
                <th>{{ t("tenantDetail.resources.column.name") }}</th>
                <th>{{ t("tenantDetail.resources.column.id") }}</th>
                <th>{{ t("tenantDetail.resources.column.status") }}</th>
                <th>{{ t("tenantDetail.resources.column.createdAt") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="resource in resources" :key="resource.id">
                <td>{{ resourceType(resource.resourceType) }}</td>
                <td class="font-mono">{{ resource.resourceName }}</td>
                <td class="font-mono text-ios-secondary">
                  {{ resource.resourceId || "-" }}
                </td>
                <td>
                  <span :class="RESOURCE_TONES[resource.status]">
                    {{ t(`tenantDetail.resources.status.${resource.status}`) }}
                  </span>
                </td>
                <td class="text-ios-secondary">
                  {{ formatDateTime(resource.createdAt) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        v-else-if="activeTab === 'deployments'"
        class="ui-panel"
        data-testid="management-tenant-deployments"
      >
        <h2 class="p-4 text-base font-semibold">
          {{ t("tenantDetail.deployments.title") }}
        </h2>
        <div v-if="!deployments.length" class="ui-empty-state">
          <PlayIcon aria-hidden="true" />
          <h3>{{ t("tenantDetail.deployments.empty") }}</h3>
        </div>
        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li
            v-for="deployment in deployments"
            :key="deployment.id"
            class="flex items-center justify-between gap-3 px-4 py-3"
          >
            <div class="min-w-0">
              <p class="text-sm font-medium">
                {{
                  t(
                    `tenantDetail.deployments.type.${deployment.deploymentType}`,
                  )
                }}
                <span class="font-normal text-ios-secondary">
                  {{
                    deployment.fromVersion
                      ? `v${deployment.fromVersion} → `
                      : ""
                  }}v{{ deployment.toVersion }}
                </span>
              </p>
              <p class="text-xs text-ios-secondary">
                {{ formatDateTime(deployment.startedAt) }}
              </p>
            </div>
            <span :class="deploymentStatusBadge(deployment.status)">
              {{ deploymentStatusLabel(t, deployment.status) }}
            </span>
          </li>
        </ul>
      </section>

      <section
        v-else-if="activeTab === 'health'"
        class="ui-panel"
        data-testid="management-tenant-health"
      >
        <h2 class="p-4 text-base font-semibold">
          {{ t("tenantDetail.health.title") }}
        </h2>
        <div v-if="!healthChecks.length" class="ui-empty-state">
          <HeartIcon aria-hidden="true" />
          <h3>{{ t("tenantDetail.health.empty") }}</h3>
        </div>
        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li
            v-for="check in healthChecks.slice(0, 10)"
            :key="check.id"
            class="px-4 py-3"
          >
            <div class="flex flex-wrap items-center gap-3 text-sm">
              <span :class="healthStatusBadge(check.status)">
                {{ healthStatusLabel(t, check.status) }}
              </span>
              <span v-if="check.responseTimeMs">
                {{ check.responseTimeMs }} ms
              </span>
              <span class="ml-auto text-xs text-ios-secondary">
                {{
                  check.checkedAt
                    ? formatDateTime(check.checkedAt)
                    : t("common.noData")
                }}
              </span>
            </div>
            <p v-if="check.details" class="mt-2 flex flex-wrap gap-2">
              <span
                v-for="(status, part) in check.details"
                :key="part"
                :class="healthStatusBadge(status!)"
              >
                {{ t(`health.column.${part}`) }}
                {{ healthStatusLabel(t, status!) }}
              </span>
            </p>
          </li>
        </ul>
      </section>

      <section v-else class="ui-panel" data-testid="management-tenant-license">
        <h2 class="p-4 text-base font-semibold">
          {{ t("tenantDetail.license.title") }}
        </h2>
        <div v-if="!licenses.length" class="ui-empty-state">
          <KeyIcon aria-hidden="true" />
          <h3>{{ t("tenantDetail.license.empty") }}</h3>
        </div>
        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li v-for="license in licenses" :key="license.id" class="px-4 py-3">
            <div class="flex items-start justify-between gap-3">
              <p class="min-w-0 font-mono text-sm [overflow-wrap:anywhere]">
                {{ license.licenseKey }}
              </p>
              <span v-if="license.revokedAt" class="badge badge-danger">
                {{ t("licenses.revoked") }}
              </span>
            </div>
            <p class="mt-1 text-xs text-ios-secondary">
              {{ t(`licenses.tier.${license.tier}`) }} ·
              <template v-if="license.expiresAt">
                {{ t("licenses.validUntil") }}
                {{ new Date(license.expiresAt).toLocaleDateString(locale) }}
              </template>
              <template v-else>{{ t("licenses.permanentValid") }}</template>
              <template v-if="license.revokeReason">
                · {{ license.revokeReason }}
              </template>
            </p>
          </li>
        </ul>
      </section>
    </template>

    <AppDialog
      :open="askingVersion"
      :title="t('tenantDetail.deploy')"
      size="sm"
      form
      persistent
      @close="askingVersion = false"
      @submit="submitVersion"
    >
      <label for="tenant-deploy-version" class="label">
        {{ t("deployments.batch.targetVersion") }}
      </label>
      <input
        id="tenant-deploy-version"
        v-model="version"
        class="input"
        autofocus
        autocomplete="off"
        :placeholder="t('deployments.batch.versionPlaceholder')"
        :aria-invalid="versionError || undefined"
        :aria-describedby="versionError ? 'tenant-deploy-error' : undefined"
      />
      <p v-if="versionError" id="tenant-deploy-error" class="ui-field-error">
        {{ t("deployments.validation.enterVersion") }}
      </p>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="askingVersion = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn-primary" :disabled="deploying">
          {{
            deploying ? t("tenantDetail.deploying") : t("tenantDetail.deploy")
          }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>
