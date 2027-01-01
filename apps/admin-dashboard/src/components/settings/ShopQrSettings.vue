<template>
  <div class="ui-page">
    <div
      v-if="loadState === 'loading'"
      class="ui-skeleton h-20"
      aria-busy="true"
    />
    <LoadError
      v-else-if="loadState === 'error'"
      class="ui-panel"
      :title="t('settings.loadFailed')"
      @retry="loadShopQRInfo"
    />
    <template v-else>
      <section class="ui-panel px-4 py-2 sm:px-6">
        <SettingSwitch
          v-model="shopQR.enabled"
          :label="t('settings.qrcode.enableShopMode')"
          :hint="t('settings.qrcode.enableShopModeDesc')"
          data-testid="shop-mode-switch"
          :disabled="isSavingShopSettings"
          @change="handleToggleShopMode"
        />
      </section>

      <form
        v-if="shopQR.enabled"
        class="ui-panel space-y-4 p-4 sm:p-6"
        @submit.prevent="saveShopSettings"
      >
        <header>
          <h2 class="text-base font-semibold">
            {{ t("settings.qrcode.shopTitle") }}
          </h2>
          <p class="mt-1 text-sm text-ios-secondary">
            {{ t("settings.qrcode.shopDesc") }}
          </p>
        </header>
        <div>
          <label class="label" for="shop-qr-name">
            {{ t("settings.qrcode.displayName") }}
          </label>
          <input
            id="shop-qr-name"
            v-model="shopQR.settings.displayName"
            type="text"
            maxlength="50"
            :placeholder="t('settings.qrcode.displayNameExample')"
            class="w-full"
            :aria-invalid="!!fieldErrors['settings.displayName']"
          />
          <p v-if="fieldErrors['settings.displayName']" class="ui-field-error">
            {{ fieldErrors["settings.displayName"] }}
          </p>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("settings.qrcode.displayNameHint") }}
          </p>
        </div>
        <div>
          <label class="label" for="shop-qr-instructions">
            {{ t("settings.qrcode.instructions") }}
          </label>
          <textarea
            id="shop-qr-instructions"
            v-model="shopQR.settings.instructions"
            rows="2"
            maxlength="100"
            :placeholder="t('settings.qrcode.instructionsExample')"
            class="w-full"
            :aria-invalid="!!fieldErrors['settings.instructions']"
          />
          <p v-if="fieldErrors['settings.instructions']" class="ui-field-error">
            {{ fieldErrors["settings.instructions"] }}
          </p>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("settings.qrcode.instructionsHint") }}
          </p>
        </div>
        <div class="flex justify-end">
          <button
            type="submit"
            class="btn-primary"
            data-testid="shop-qr-save"
            :disabled="!isDirty || isSavingShopSettings"
          >
            {{
              isSavingShopSettings
                ? t("settings.qrcode.saving")
                : t("settings.qrcode.saveSettings")
            }}
          </button>
        </div>
      </form>

      <section v-if="shopQR.enabled" class="ui-panel p-4 sm:p-6">
        <h2 class="text-base font-semibold">
          {{ t("settings.qrcode.management") }}
        </h2>

        <div v-if="!shopQR.qrCode" class="ui-empty-state">
          <QrCodeIcon aria-hidden="true" />
          <p>{{ t("settings.qrcode.notGenerated") }}</p>
          <button
            type="button"
            class="btn-primary"
            :disabled="isGeneratingQR"
            @click="generateShopQR"
          >
            {{
              isGeneratingQR
                ? t("settings.qrcode.generating")
                : t("settings.qrcode.generateQR")
            }}
          </button>
        </div>

        <div v-else class="mt-4 space-y-4">
          <div
            class="flex flex-col items-center gap-4 sm:flex-row sm:items-start"
          >
            <div class="ui-qr grid h-56 w-56 shrink-0 place-items-center">
              <img
                v-if="shopQrPreviewUrl"
                :src="shopQrPreviewUrl"
                :alt="t('settings.qrcode.previewAlt')"
                class="max-h-full max-w-full"
              />
              <QrCodeIcon
                v-else-if="previewFailed"
                class="h-10 w-10 text-gray-400"
                aria-hidden="true"
              />
              <div v-else class="ui-skeleton h-full w-full" />
            </div>
            <div class="w-full min-w-0 space-y-3">
              <div>
                <p class="label">{{ t("settings.qrcode.payload") }}</p>
                <div class="flex items-center gap-2">
                  <code class="min-w-0 flex-1 break-all text-sm">
                    {{ shopQrPayload }}
                  </code>
                  <button
                    type="button"
                    class="btn-secondary btn-icon"
                    :title="t('settings.qrcode.copy')"
                    :aria-label="t('settings.qrcode.copy')"
                    @click="copyQRCode"
                  >
                    <ClipboardIcon class="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
                <p class="text-xs text-ios-secondary">
                  {{ t("settings.qrcode.version") }} v{{ shopQR.version }}
                </p>
              </div>
              <p class="text-sm leading-6 text-ios-secondary">
                {{ t("settings.qrcode.usageGuideText") }}
              </p>
              <div class="flex flex-wrap gap-3">
                <button
                  type="button"
                  data-testid="shop-qr-download"
                  class="btn-secondary"
                  @click="downloadQRCode"
                >
                  <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
                  {{ t("settings.qrcode.downloadQR") }}
                </button>
                <button
                  type="button"
                  data-testid="shop-qr-print"
                  class="btn-secondary"
                  @click="printShopQRCode"
                >
                  <PrinterIcon class="h-4 w-4" aria-hidden="true" />
                  {{ t("settings.qrcode.printQR") }}
                </button>
              </div>
            </div>
          </div>

          <div
            class="flex flex-col gap-3 border-t border-ios-separator pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p class="text-xs leading-5 text-ios-secondary">
              {{ t("settings.qrcode.warningText") }}
            </p>
            <button
              type="button"
              class="btn-secondary shrink-0 text-ios-red"
              :disabled="isRegeneratingQR"
              @click="regenerateShopQR"
            >
              {{
                isRegeneratingQR
                  ? t("settings.qrcode.regenerating")
                  : t("settings.qrcode.regenerate")
              }}
            </button>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useToast } from "vue-toastification";
import {
  ArrowDownTrayIcon,
  ClipboardIcon,
  PrinterIcon,
  QrCodeIcon,
} from "@heroicons/vue/24/outline";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import SettingSwitch from "@/components/settings/SettingSwitch.vue";
import { useI18n } from "@/i18n";
import { api } from "@/services/api";
import { parseApiError } from "@/composables/useAsyncAction";
import { printQRCodeSheet, toPrintableDataUrl } from "@/utils/qrPrintSheet";

const props = defineProps<{
  restaurantId?: string | null;
  /** Shop mode needs at least one way to be served. */
  canEnable: boolean;
}>();
const emit = defineEmits<{
  change: [shop: { enabled: boolean; qrCode: string }];
}>();

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();

// Shop QR 狀態
interface ShopQrSettings {
  displayName: string;
  instructions: string;
}

interface ShopQrCodeInfo {
  enabled: boolean;
  qrCode: string | null;
  qrUrl: string | null;
  qrCodeImageUrl: string | null;
  version: number;
  settings: Partial<ShopQrSettings>;
}

type ShopQrCodeMutation = Pick<
  ShopQrCodeInfo,
  "qrCode" | "qrUrl" | "qrCodeImageUrl" | "version"
>;

const shopQR = reactive({
  enabled: false,
  qrCode: "",
  qrUrl: "",
  qrCodeImageUrl: "",
  version: 1,
  settings: {
    displayName: "",
    instructions: "",
  },
});

/** Until this is known, an "off" switch would be a guess. */
const loadState = ref<"loading" | "ready" | "error">("loading");
const generatedShopQrDataUrl = ref("");
const previewFailed = ref(false);
const shopQrPreviewUrl = computed(
  () => shopQR.qrCodeImageUrl || generatedShopQrDataUrl.value,
);
/**
 * What the QR bitmap actually encodes. The API returns `qrUrl` — a real https://
 * link a phone camera can open — while `qrCode` is only the lookup key. Older
 * API builds omit `qrUrl`, so fall back rather than printing a blank sticker.
 */
const shopQrPayload = computed(() => shopQR.qrUrl || shopQR.qrCode);

const fieldErrors = ref<Record<string, string>>({});
const isGeneratingQR = ref(false);
const isRegeneratingQR = ref(false);
const isSavingShopSettings = ref(false);
const savedSettings = ref(JSON.stringify(shopQR.settings));
const isDirty = computed(
  () => JSON.stringify(shopQR.settings) !== savedSettings.value,
);
defineExpose({ isDirty });

watch(
  () => ({ enabled: shopQR.enabled, qrCode: shopQR.qrCode }),
  (shop) => emit("change", shop),
  { immediate: true },
);

watch(
  () => [shopQrPayload.value, shopQR.qrCodeImageUrl] as const,
  async ([payload, qrCodeImageUrl]) => {
    if (!payload || qrCodeImageUrl) {
      generatedShopQrDataUrl.value = "";
      return;
    }

    previewFailed.value = false;
    try {
      generatedShopQrDataUrl.value = await toPrintableDataUrl(payload);
    } catch (error) {
      console.error("Failed to prepare shop QR image:", error);
      generatedShopQrDataUrl.value = "";
      previewFailed.value = true;
      toast.error(t("settings.alerts.generateFailed"));
    }
  },
);

// Shop QR 方法
const loadShopQRInfo = async () => {
  if (loadState.value === "error") loadState.value = "loading";
  try {
    const restaurantId = props.restaurantId;
    if (!restaurantId) return;
    const response = await api.get<ShopQrCodeInfo>(
      `/restaurants/${restaurantId}/qr/shop`,
    );

    const data = response.data.data;
    if (data) {
      shopQR.enabled = data.enabled || false;
      shopQR.qrCode = data.qrCode || "";
      shopQR.qrUrl = data.qrUrl || "";
      shopQR.qrCodeImageUrl = data.qrCodeImageUrl || "";
      shopQR.version = data.version || 1;
      if (data.settings) {
        // Text typed but not saved survives the reload.
        const draft = isDirty.value ? { ...shopQR.settings } : null;
        shopQR.settings = { ...shopQR.settings, ...data.settings };
        savedSettings.value = JSON.stringify(shopQR.settings);
        if (draft) shopQR.settings = draft;
      }
    }
    loadState.value = "ready";
  } catch (error) {
    // silent-catch-ok: the section shows the failure with a retry button
    console.error("Failed to load shop QR info:", error);
    if (loadState.value !== "ready") loadState.value = "error";
  }
};

const handleToggleShopMode = async () => {
  const restaurantId = props.restaurantId;
  // The switch is disabled while saving, so the old value is the opposite.
  const enabled = shopQR.enabled;
  if (!restaurantId) return;
  if (enabled && !props.canEnable) {
    shopQR.enabled = false;
    toast.error(t("settings.alerts.fulfillmentRequired"));
    return;
  }
  isSavingShopSettings.value = true;
  try {
    await api.put(`/restaurants/${restaurantId}/shop-mode`, {
      enabled,
      // Unsaved text waits for its own Save button.
      settings: JSON.parse(savedSettings.value),
    });
    toast.success(
      enabled
        ? t("settings.alerts.shopModeEnabled")
        : t("settings.alerts.shopModeDisabled"),
    );
    await loadShopQRInfo();
  } catch (error) {
    console.error("Failed to toggle shop mode:", error);
    toast.error(t("settings.alerts.operationFailed"));
    shopQR.enabled = !enabled;
  } finally {
    isSavingShopSettings.value = false;
  }
};

const saveShopSettings = async () => {
  try {
    isSavingShopSettings.value = true;
    const restaurantId = props.restaurantId;
    if (!restaurantId) return;
    if (shopQR.enabled && !props.canEnable) {
      toast.error(t("settings.alerts.fulfillmentRequired"));
      return;
    }
    fieldErrors.value = {};
    const sent = JSON.stringify(shopQR.settings);
    await api.put(`/restaurants/${restaurantId}/shop-mode`, {
      enabled: shopQR.enabled,
      settings: JSON.parse(sent),
    });

    savedSettings.value = sent;
    toast.success(t("settings.alerts.settingsSaved"));
  } catch (error) {
    console.error("Failed to save shop settings:", error);
    fieldErrors.value = parseApiError(error).fieldErrors;
    toast.error(t("settings.alerts.saveFailed"));
  } finally {
    isSavingShopSettings.value = false;
  }
};

const generateShopQR = async () => {
  try {
    isGeneratingQR.value = true;
    const restaurantId = props.restaurantId;
    if (!restaurantId) return;
    const response = await api.post<ShopQrCodeMutation>(
      `/restaurants/${restaurantId}/qr/shop/generate`,
    );

    const data = response.data.data;
    if (data) {
      shopQR.qrCode = data.qrCode ?? "";
      shopQR.qrUrl = data.qrUrl || "";
      shopQR.qrCodeImageUrl = data.qrCodeImageUrl ?? "";
      shopQR.version = data.version ?? 1;
    }
    toast.success(t("settings.alerts.qrGenerated"));
  } catch (error) {
    console.error("Failed to generate shop QR:", error);
    toast.error(t("settings.alerts.generateFailed"));
  } finally {
    isGeneratingQR.value = false;
  }
};

const regenerateShopQR = async () => {
  const confirmed = await confirmModal({
    type: "warning",
    title: t("settings.confirms.regenerateQRTitle"),
    message: t("settings.confirms.regenerateQR"),
    confirmLabel: t("settings.confirms.regenerateQRAction"),
  });
  if (!confirmed) return;

  try {
    isRegeneratingQR.value = true;
    const restaurantId = props.restaurantId;
    if (!restaurantId) return;
    const response = await api.post<ShopQrCodeMutation>(
      `/restaurants/${restaurantId}/qr/shop/regenerate`,
    );

    const data = response.data.data;
    if (data) {
      shopQR.qrCode = data.qrCode ?? "";
      shopQR.qrUrl = data.qrUrl || "";
      shopQR.qrCodeImageUrl = data.qrCodeImageUrl ?? "";
      shopQR.version = data.version ?? 1;
      toast.success(
        t("settings.alerts.qrRegenerated", { version: data.version }),
      );
    }
  } catch (error) {
    console.error("Failed to regenerate shop QR:", error);
    toast.error(t("settings.alerts.regenerateFailed"));
  } finally {
    isRegeneratingQR.value = false;
  }
};

const copyQRCode = () => {
  if (navigator.clipboard) {
    // Copy what the sticker encodes, not the internal lookup key — an owner
    // pasting this into a LINE post or bio needs an openable link.
    navigator.clipboard.writeText(shopQrPayload.value).then(() => {
      toast.success(t("settings.alerts.copied"));
    });
  }
};

const resolveShopQRCodeDataUrl = async () => {
  if (shopQR.qrCodeImageUrl) return shopQR.qrCodeImageUrl;
  if (generatedShopQrDataUrl.value) return generatedShopQrDataUrl.value;
  if (!shopQrPayload.value) return "";

  generatedShopQrDataUrl.value = await toPrintableDataUrl(shopQrPayload.value);
  return generatedShopQrDataUrl.value;
};

const downloadQRCode = async () => {
  try {
    const dataUrl = await resolveShopQRCodeDataUrl();
    if (!dataUrl) {
      toast.error(t("settings.alerts.downloadFailed"));
      return;
    }

    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `shop-qr-${shopQR.qrCode}.png`;
    link.click();
  } catch (error) {
    console.error("Failed to download shop QR:", error);
    toast.error(t("settings.alerts.downloadFailed"));
  }
};

const printShopQRCode = async () => {
  try {
    const dataUrl = await resolveShopQRCodeDataUrl();
    const label = t("settings.qrcode.printTitle");
    if (!dataUrl || !printQRCodeSheet(label, [{ label, dataUrl }])) {
      toast.error(t("settings.alerts.printFailed"));
    }
  } catch (error) {
    console.error("Failed to print shop QR:", error);
    toast.error(t("settings.alerts.printFailed"));
  }
};

onMounted(loadShopQRInfo);
</script>
