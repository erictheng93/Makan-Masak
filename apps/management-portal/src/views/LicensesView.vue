<script setup lang="ts">
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { ref, onMounted, computed } from "vue";
import { useTenantsStore } from "@/stores/tenants";
import { licensesApi } from "@/services/api";
import { useToast } from "vue-toastification";
import { RouterLink } from "vue-router";
import { KeyIcon, PlusIcon } from "@heroicons/vue/24/outline";
import type { LicenseTier, GenerateLicenseRequest } from "@/types";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";

const { t, locale } = useI18n();
const { confirm } = useConfirmModal();
const isCompact = useIsCompactViewport();
const tenantsStore = useTenantsStore();
const toast = useToast();

// 狀態
const licenses = computed(() =>
  tenantsStore.tenants
    .flatMap((tenant) => {
      if (!tenant.licenseKey || !tenant.licenseTier) return [];
      const expired =
        !!tenant.licenseExpiresAt &&
        Date.parse(tenant.licenseExpiresAt) < Date.now();
      return [
        {
          tenantId: tenant.id,
          tenantName: tenant.businessName,
          licenseKey: tenant.licenseKey,
          tier: tenant.licenseTier,
          expiresAt: tenant.licenseExpiresAt,
          createdAt: tenant.licenseCreatedAt ?? tenant.createdAt,
          valid: tenant.status === "active" && !expired,
          status: expired
            ? "licenses.expired"
            : tenant.status === "active"
              ? "licenses.valid"
              : `tenants.status.${tenant.status}`,
        },
      ];
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
);
const showGenerateModal = ref(false);
const generating = ref(false);

// 生成表單
const generateForm = ref<GenerateLicenseRequest>({
  tenantId: "",
  tier: "standard",
  validityMonths: 12,
});

const closeGenerateModal = async () => {
  if (generating.value) return;
  const dirty =
    generateForm.value.tenantId ||
    generateForm.value.validityMonths !== 12 ||
    generateForm.value.tier !== "standard";
  if (
    dirty &&
    !(await confirm({
      type: "warning",
      title: t("licenses.discardTitle"),
      message: t("licenses.confirmDiscard"),
      confirmLabel: t("licenses.discard"),
    }))
  )
    return;
  showGenerateModal.value = false;
  generateForm.value = { tenantId: "", tier: "standard", validityMonths: 12 };
};

const refresh = async () => {
  try {
    await tenantsStore.fetchTenants();
  } catch {
    // The API interceptor already reported the failure.
  }
};
onMounted(refresh);

const stats = computed(() => {
  const counts = { active: 0, standard: 0, professional: 0, enterprise: 0 };
  for (const license of licenses.value) {
    if (!license.valid) continue;
    counts.active++;
    counts[license.tier]++;
  }
  return counts;
});

const handleGenerate = async () => {
  if (generating.value) return;
  if (!generateForm.value.tenantId) {
    toast.warning(t("licenses.validation.selectTenant"));
    return;
  }
  generating.value = true;
  try {
    await licensesApi.generate(generateForm.value);
    toast.success(t("licenses.toast.generateSuccess"));
    showGenerateModal.value = false;
    generateForm.value = { tenantId: "", tier: "standard", validityMonths: 12 };
  } catch {
    toast.error(t("licenses.toast.generateFailed"));
    return;
  } finally {
    generating.value = false;
  }
  await refresh();
};

const upgrade = async (id: string, name: string, tier: LicenseTier) => {
  const next = tier === "standard" ? "professional" : "enterprise";
  if (
    generating.value ||
    !(await confirm({
      type: "warning",
      title: t("licenses.upgradeTitle"),
      message: t("licenses.confirmUpgrade", {
        name,
        tier: getTierLabel(next),
      }),
      confirmLabel: t("licenses.upgrade"),
    }))
  )
    return;
  generating.value = true;
  try {
    await licensesApi.upgrade(id, next);
    toast.success(t("licenses.toast.upgradeSuccess"));
    await refresh();
  } catch {
    // The API interceptor already reported the failure.
  } finally {
    generating.value = false;
  }
};

// 獲取等級標籤
const getTierLabel = (tier: LicenseTier) => {
  const key = `licenses.tier.${tier}`;
  const label = t(key);
  return label === key ? tier : label;
};

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString(locale.value);
const validity = (expiresAt?: string | null) =>
  expiresAt ? formatDate(expiresAt) : t("licenses.permanent");
</script>

<template>
  <div class="ui-page" data-testid="management-licenses-page">
    <header class="ui-page-heading">
      <h1>{{ t("licenses.title") }}</h1>
      <button
        type="button"
        class="btn-primary"
        data-testid="management-license-generate"
        @click="showGenerateModal = true"
      >
        <PlusIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("licenses.generate") }}
      </button>
      <p>{{ t("licenses.subtitle") }}</p>
    </header>

    <dl class="ui-stat-strip">
      <div class="ui-stat">
        <dt>{{ t("licenses.stats.active") }}</dt>
        <dd class="ui-stat-value">{{ stats.active }}</dd>
      </div>
      <div
        v-for="tier in ['standard', 'professional', 'enterprise'] as const"
        :key="tier"
        class="ui-stat"
      >
        <dt>{{ t(`licenses.tier.${tier}`) }}</dt>
        <dd class="ui-stat-value">{{ stats[tier] }}</dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div
        v-if="tenantsStore.loading && !licenses.length"
        class="space-y-3 p-4"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-12" />
      </div>

      <div
        v-else-if="tenantsStore.error && !licenses.length"
        class="ui-empty-state"
        role="alert"
      >
        <h2>{{ t("common.loadFailed") }}</h2>
        <button type="button" class="btn-secondary mt-2" @click="refresh">
          {{ t("common.retry") }}
        </button>
      </div>

      <div v-else-if="!licenses.length" class="ui-empty-state">
        <KeyIcon aria-hidden="true" />
        <h2>{{ t("licenses.empty") }}</h2>
        <p>{{ t("licenses.emptyHint") }}</p>
      </div>

      <ul v-else-if="isCompact" class="divide-y divide-ios-separator">
        <li v-for="license in licenses" :key="license.tenantId" class="p-4">
          <div class="flex items-center justify-between gap-3">
            <RouterLink
              :to="`/tenants/${license.tenantId}`"
              class="ui-link flex min-h-11 min-w-0 items-center truncate"
            >
              {{ license.tenantName }}
            </RouterLink>
            <span
              :class="
                license.valid ? 'badge badge-success' : 'badge badge-danger'
              "
            >
              {{ t(license.status) }}
            </span>
          </div>
          <p class="font-mono text-xs [overflow-wrap:anywhere]">
            {{ license.licenseKey }}
          </p>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ getTierLabel(license.tier) }} ·
            {{ t("licenses.column.validity") }}:
            {{ validity(license.expiresAt) }}
          </p>
          <button
            v-if="license.tier !== 'enterprise'"
            type="button"
            class="btn-secondary mt-3 w-full"
            :disabled="generating"
            @click="upgrade(license.tenantId, license.tenantName, license.tier)"
          >
            {{ t("licenses.upgrade") }}
          </button>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("licenses.column.tenant") }}</th>
              <th>{{ t("licenses.column.licenseKey") }}</th>
              <th>{{ t("licenses.column.tier") }}</th>
              <th>{{ t("licenses.column.status") }}</th>
              <th>{{ t("licenses.column.validity") }}</th>
              <th>{{ t("licenses.column.createdAt") }}</th>
              <th>
                <span class="sr-only">{{ t("common.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="license in licenses" :key="license.tenantId">
              <td>
                <RouterLink
                  :to="`/tenants/${license.tenantId}`"
                  class="ui-link"
                >
                  {{ license.tenantName }}
                </RouterLink>
              </td>
              <td class="font-mono">{{ license.licenseKey }}</td>
              <td>{{ getTierLabel(license.tier) }}</td>
              <td>
                <span
                  :class="
                    license.valid ? 'badge badge-success' : 'badge badge-danger'
                  "
                >
                  {{ t(license.status) }}
                </span>
              </td>
              <td>{{ validity(license.expiresAt) }}</td>
              <td class="text-ios-secondary">
                {{ formatDate(license.createdAt) }}
              </td>
              <td class="text-end">
                <button
                  v-if="license.tier !== 'enterprise'"
                  type="button"
                  class="btn-ghost btn-sm whitespace-nowrap"
                  :disabled="generating"
                  @click="
                    upgrade(license.tenantId, license.tenantName, license.tier)
                  "
                >
                  {{ t("licenses.upgrade") }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <AppDialog
      :open="showGenerateModal"
      :title="t('licenses.modal.title')"
      size="sm"
      form
      persistent
      @close="closeGenerateModal"
      @submit="handleGenerate"
    >
      <div class="space-y-4">
        <div>
          <label for="license-tenant" class="label">
            {{ t("licenses.modal.selectTenant") }}
          </label>
          <select
            id="license-tenant"
            v-model="generateForm.tenantId"
            class="input"
          >
            <option value="">{{ t("common.pleaseSelect") }}</option>
            <option
              v-for="tenant in tenantsStore.tenants"
              :key="tenant.id"
              :value="tenant.id"
            >
              {{ tenant.businessName }}
            </option>
          </select>
        </div>
        <div>
          <label for="license-tier" class="label">
            {{ t("licenses.modal.tier") }}
          </label>
          <select id="license-tier" v-model="generateForm.tier" class="input">
            <option value="standard">
              {{ t("licenses.modal.tierOption.standard") }}
            </option>
            <option value="professional">
              {{ t("licenses.modal.tierOption.professional") }}
            </option>
            <option value="enterprise">
              {{ t("licenses.modal.tierOption.enterprise") }}
            </option>
          </select>
        </div>
        <div>
          <label for="license-expiry" class="label">
            {{ t("licenses.modal.validityMonths") }}
          </label>
          <input
            id="license-expiry"
            v-model.number="generateForm.validityMonths"
            type="number"
            inputmode="numeric"
            required
            min="1"
            max="36"
            class="input"
            aria-describedby="license-expiry-hint"
          />
          <p id="license-expiry-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("licenses.modal.validityMonthsHint") }}
          </p>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          :disabled="generating"
          @click="closeGenerateModal"
        >
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn-primary" :disabled="generating">
          {{ generating ? t("common.processing") : t("licenses.generate") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>
