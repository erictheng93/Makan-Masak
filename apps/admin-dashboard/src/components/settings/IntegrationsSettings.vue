<template>
  <div class="ui-page">
    <header v-if="!limited">
      <h2 class="text-base font-semibold">{{ t("integrations.title") }}</h2>
      <p class="mt-1 text-sm text-ios-secondary">
        {{ t("integrations.subtitle") }}
      </p>
    </header>

    <!-- Plan without the integration: only what an existing connection needs. -->
    <h2
      v-if="limited && uberEats.enabled"
      class="text-base font-semibold"
      data-testid="integrations-limited-title"
    >
      {{ t("integrations.limitedTitle") }}
    </h2>

    <section
      v-if="!limited || uberEats.enabled"
      class="ui-panel p-4 sm:p-6"
      data-testid="integration-uber-eats"
    >
      <div class="flex items-start justify-between gap-4">
        <div>
          <h3 class="text-base font-semibold">Uber Eats</h3>
          <p class="text-xs text-ios-secondary">
            {{ t("integrations.deliveryIntegration") }}
          </p>
        </div>
        <span class="badge" :class="{ 'badge-success': uberEats.enabled }">
          {{
            uberEats.enabled
              ? t("integrations.connected")
              : t("integrations.notConnected")
          }}
        </span>
      </div>

      <template v-if="!uberEats.enabled">
        <div v-if="!showConnectForm" class="mt-3">
          <p class="mb-4 text-sm text-ios-secondary">
            {{ t("integrations.connectDescription") }}
          </p>
          <button
            type="button"
            class="btn-primary"
            @click="showConnectForm = true"
          >
            {{ t("integrations.connectUberEats") }}
          </button>
        </div>

        <form v-else class="mt-4 space-y-4" @submit.prevent="connectUberEats">
          <div v-for="field in CONNECT_FIELDS" :key="field.key">
            <label class="label" :for="`uber-${field.key}`">
              {{ field.label }}
            </label>
            <input
              :id="`uber-${field.key}`"
              v-model="connectForm[field.key]"
              :type="field.type"
              autocomplete="off"
              required
              class="w-full"
            />
          </div>
          <div class="flex flex-wrap gap-3">
            <button type="submit" :disabled="isConnecting" class="btn-primary">
              {{
                isConnecting
                  ? t("integrations.connecting")
                  : t("integrations.confirmConnect")
              }}
            </button>
            <button
              type="button"
              class="btn-secondary"
              @click="showConnectForm = false"
            >
              {{ t("common.cancel") }}
            </button>
          </div>
        </form>
      </template>

      <div v-else class="mt-2 divide-y divide-ios-separator">
        <p
          v-if="limited"
          class="py-3 text-sm text-ios-secondary"
          data-testid="integration-orders-continue"
        >
          {{ t("integrations.limitedNotice") }}
        </p>
        <template v-else>
          <SettingSwitch
            :model-value="Boolean(uberEats.config?.autoAcceptOrders)"
            :label="t('integrations.autoAccept')"
            :hint="t('integrations.autoAcceptDesc')"
            data-testid="uber-auto-accept"
            :disabled="switches.isPending('autoAcceptOrders')"
            @update:model-value="(on) => setOption('autoAcceptOrders', on)"
          />
          <SettingSwitch
            :model-value="Boolean(uberEats.config?.menuSyncEnabled)"
            :label="t('integrations.menuSync')"
            :hint="t('integrations.menuSyncDesc')"
            :disabled="switches.isPending('menuSyncEnabled')"
            @update:model-value="(on) => setOption('menuSyncEnabled', on)"
          />
          <div class="flex items-center justify-between gap-4 py-3">
            <div>
              <p class="text-sm font-medium">
                {{ t("integrations.manualSync") }}
              </p>
              <p class="text-xs text-ios-secondary">
                <template v-if="uberEats.lastMenuSyncAt">
                  {{ t("integrations.lastSync") }}:
                  {{ formatShortDateTime(uberEats.lastMenuSyncAt) }}
                  <span
                    v-if="SYNC_STATES.includes(uberEats.menuSyncStatus ?? '')"
                    :class="{
                      'text-ios-red': uberEats.menuSyncStatus === 'error',
                    }"
                  >
                    ({{
                      t(`integrations.syncStatus.${uberEats.menuSyncStatus}`)
                    }})
                  </span>
                </template>
                <template v-else>{{ t("integrations.notSynced") }}</template>
              </p>
            </div>
            <button
              type="button"
              :disabled="isSyncing"
              class="btn-secondary btn-sm shrink-0"
              @click="syncMenu"
            >
              {{
                isSyncing
                  ? t("integrations.syncing")
                  : t("integrations.syncNow")
              }}
            </button>
          </div>
        </template>

        <div class="pt-3">
          <button
            type="button"
            class="btn-ghost text-ios-red"
            :disabled="isDisconnecting"
            @click="disconnectUberEats"
          >
            {{
              isDisconnecting
                ? t("integrations.disconnecting")
                : t("integrations.disconnect")
            }}
          </button>
        </div>
      </div>
    </section>

    <section
      v-if="!limited"
      class="ui-panel flex items-start justify-between gap-4 p-4 sm:p-6"
    >
      <div>
        <h3 class="text-base font-semibold">Foodpanda</h3>
        <p class="text-sm text-ios-secondary">
          {{ t("integrations.foodpandaComingSoon") }}
        </p>
      </div>
      <span class="badge">{{ t("integrations.comingSoon") }}</span>
    </section>

    <section v-if="!limited" class="ui-panel">
      <div class="ui-toolbar justify-between p-4 sm:px-6">
        <h3 class="text-base font-semibold">
          {{ t("integrations.webhookLogs") }}
        </h3>
        <button
          type="button"
          class="btn-ghost"
          :aria-expanded="showLogs"
          @click="toggleLogs"
        >
          {{ showLogs ? t("integrations.collapse") : t("integrations.expand") }}
        </button>
      </div>

      <template v-if="showLogs">
        <p
          v-if="webhookLogs.length === 0"
          class="px-4 pb-4 text-sm text-ios-secondary sm:px-6"
        >
          {{ t("integrations.noWebhookLogs") }}
        </p>
        <ul v-else class="divide-y divide-ios-separator px-4 pb-2 sm:px-6">
          <li v-for="log in webhookLogs" :key="log.id" class="py-3 text-sm">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="break-words font-medium">{{ log.eventType }}</p>
                <p class="text-xs text-ios-secondary">
                  {{ log.platform }} ·
                  {{ formatShortDateTime(log.createdAt) }}
                </p>
              </div>
              <span class="badge" :class="LOG_BADGE[log.status]">
                {{
                  LOG_BADGE[log.status]
                    ? t(`integrations.logStatusText.${log.status}`)
                    : log.status
                }}
              </span>
            </div>
            <p v-if="log.error" class="mt-1 break-words text-ios-red">
              {{ log.error }}
            </p>
          </li>
        </ul>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import { useRowWrites } from "@/composables/useRowWrites";
import { computed, ref, reactive, onMounted } from "vue";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import SettingSwitch from "@/components/settings/SettingSwitch.vue";
import { useModuleAccessStore } from "@makanmasak/shared/stores/moduleAccess";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { apiClient, unwrapApiPayload } from "@/services/api";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const { t } = useI18n();
const { formatShortDateTime } = useDateFormatter();

const authStore = useAuthStore();
const moduleAccess = useModuleAccessStore();
const toast = useToast();
const { confirm } = useConfirmModal();

const SYNC_STATES = ["syncing", "success", "error"];
const LOG_BADGE: Record<string, string> = {
  received: "badge-info",
  processed: "badge-success",
  failed: "badge-danger",
};
const CONNECT_FIELDS = [
  { key: "clientId", label: "Client ID", type: "text" },
  { key: "clientSecret", label: "Client Secret", type: "password" },
  { key: "storeId", label: "Store ID", type: "text" },
] as const;

// Once access has loaded, a plan without delivery-platform integration may
// still hold a connection (orders keep arriving). Offer only to see and cut it:
// the API gates connect, configure, sync and logs.
const limited = computed(
  () =>
    moduleAccess.isLoaded &&
    (moduleAccess.effectiveModules as Record<string, boolean | undefined>)
      .platform_integration !== true,
);

const showConnectForm = ref(false);
const showLogs = ref(false);
const isConnecting = ref(false);
const isSyncing = ref(false);
const isDisconnecting = ref(false);

const connectForm = reactive({
  clientId: "",
  clientSecret: "",
  storeId: "",
});

const uberEats = reactive({
  enabled: false,
  config: null as {
    autoAcceptOrders?: boolean;
    menuSyncEnabled?: boolean;
  } | null,
  lastMenuSyncAt: null as string | null,
  menuSyncStatus: null as string | null,
});

const switches = useRowWrites<"autoAcceptOrders" | "menuSyncEnabled">();

const webhookLogs = ref<
  Array<{
    id: number;
    platform: string;
    eventType: string;
    status: string;
    error?: string;
    createdAt: string;
  }>
>([]);

onMounted(async () => {
  await loadIntegration();
});

async function loadIntegration() {
  try {
    const restaurantId = authStore.restaurantId;
    if (!restaurantId) return;
    const response = await apiClient.get<{
      enabled: boolean;
      config: { autoAcceptOrders?: boolean; menuSyncEnabled?: boolean } | null;
      lastMenuSyncAt: string | null;
      menuSyncStatus: string | null;
    }>(`/integrations/${restaurantId}/uber_eats`);
    if (response.data?.data) {
      // Defensive: handle double-wrapped cache responses
      const raw = response.data.data;
      const data = unwrapApiPayload<{
        enabled: boolean;
        config: {
          autoAcceptOrders?: boolean;
          menuSyncEnabled?: boolean;
        } | null;
        lastMenuSyncAt: string | null;
        menuSyncStatus: string | null;
      }>(raw);
      uberEats.enabled = data.enabled;
      uberEats.config = data.config;
      uberEats.lastMenuSyncAt = data.lastMenuSyncAt;
      uberEats.menuSyncStatus = data.menuSyncStatus;
    }
  } catch {
    // Not connected yet
  }
}

async function connectUberEats() {
  if (
    !connectForm.clientId ||
    !connectForm.clientSecret ||
    !connectForm.storeId
  ) {
    toast.error(t("integrations.alerts.fillAllFields"));
    return;
  }
  isConnecting.value = true;
  try {
    const restaurantId = authStore.restaurantId;
    await apiClient.post(`/integrations/${restaurantId}/uber_eats/connect`, {
      clientId: connectForm.clientId,
      clientSecret: connectForm.clientSecret,
      storeId: connectForm.storeId,
    });
    toast.success(t("integrations.alerts.connectSuccess"));
    showConnectForm.value = false;
    await loadIntegration();
  } catch (err: unknown) {
    toast.error(
      resolveUserFacingError(err, t, {
        fallbackKey: "integrations.alerts.connectFailed",
      }).message,
    );
  } finally {
    isConnecting.value = false;
  }
}

/** Saved at once: show the new value, and put the old one back on failure. */
async function setOption(
  option: "autoAcceptOrders" | "menuSyncEnabled",
  value: boolean,
) {
  await switches.run(option, async () => {
    const config = uberEats.config ?? (uberEats.config = {});
    const previous = config[option];
    config[option] = value;
    try {
      await apiClient.put(`/integrations/${authStore.restaurantId}/uber_eats`, {
        [option]: value,
      });
      toast.success(t("settings.savedSuccess"));
    } catch {
      if (uberEats.config?.[option] === value)
        uberEats.config[option] = previous;
      toast.error(t("integrations.alerts.updateFailed"));
    }
  });
}

async function syncMenu() {
  isSyncing.value = true;
  try {
    const restaurantId = authStore.restaurantId;
    await apiClient.post(`/integrations/${restaurantId}/uber_eats/menu-sync`);
    toast.success(t("integrations.alerts.syncTriggered"));
    await loadIntegration();
  } catch (err: unknown) {
    toast.error(
      resolveUserFacingError(err, t, {
        fallbackKey: "integrations.alerts.syncFailed",
      }).message,
    );
  } finally {
    isSyncing.value = false;
  }
}

async function disconnectUberEats() {
  const confirmed = await confirm({
    type: "danger",
    title: t("integrations.confirmDisconnectTitle"),
    message: t("integrations.confirmDisconnectDesc"),
    confirmLabel: t("integrations.confirmDisconnect"),
  });
  if (!confirmed) return;
  isDisconnecting.value = true;
  try {
    const restaurantId = authStore.restaurantId;
    await apiClient.delete(`/integrations/${restaurantId}/uber_eats`);
    uberEats.enabled = false;
    uberEats.config = null;
    uberEats.lastMenuSyncAt = null;
    uberEats.menuSyncStatus = null;
    toast.success(t("integrations.alerts.disconnectSuccess"));
  } catch {
    toast.error(t("integrations.alerts.disconnectFailed"));
  } finally {
    isDisconnecting.value = false;
  }
}

async function loadWebhookLogs() {
  try {
    const restaurantId = authStore.restaurantId;
    const response = await apiClient.get<typeof webhookLogs.value>(
      `/integrations/${restaurantId}/webhook-logs`,
    );
    webhookLogs.value = response.data?.data || [];
  } catch {
    webhookLogs.value = [];
  }
}

function toggleLogs() {
  showLogs.value = !showLogs.value;
  if (showLogs.value) loadWebhookLogs();
}
</script>
