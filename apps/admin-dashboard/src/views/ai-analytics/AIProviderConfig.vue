<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { useAIAnalytics } from "@/composables/useAIAnalytics";
import type { LLMProvider } from "@makanmasak/ai-analytics";

import { useToast } from "vue-toastification";
import { CheckCircleIcon, XCircleIcon } from "@heroicons/vue/24/outline";
import AiHeader from "./AiHeader.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();
const { getConfig, saveConfig, testProvider, getAvailableModels } =
  useAIAnalytics();

// Form state
const form = ref({
  provider: "anthropic" as LLMProvider,
  apiKey: "",
  model: "",
  customBaseUrl: "",
});

const availableModels = ref<string[]>([]);
const testResult = ref<{
  success: boolean;
  latencyMs?: number;
  error?: string;
} | null>(null);
const isTesting = ref(false);
const isSaving = ref(false);
const showKey = ref(false);
const saveError = ref<string | null>(null);

const restaurantId = computed(() => authStore.restaurantId || "");

// Provider options with descriptions
const providers = computed(() => [
  {
    value: "anthropic",
    label: "Anthropic Claude",
    description: t("aiConfig.providerAnthropicDesc"),
  },
  {
    value: "openai",
    label: "OpenAI GPT",
    description: t("aiConfig.providerOpenaiDesc"),
  },
  {
    value: "google",
    label: "Google Gemini",
    description: t("aiConfig.providerGoogleDesc"),
  },
  {
    value: "deepseek",
    label: "DeepSeek",
    description: t("aiConfig.providerDeepseekDesc"),
  },
  {
    value: "custom",
    label: t("aiConfig.providerCustom"),
    description: t("aiConfig.providerCustomDesc"),
  },
]);

const isLoading = ref(true);
const loadFailed = ref(false);

const load = async () => {
  isLoading.value = true;
  const config = await getConfig(restaurantId.value);
  // null is a failed read; a shop without a provider answers with no config.
  loadFailed.value = config === null;
  if (config?.config) {
    form.value.provider = config.config.provider;
    form.value.model = config.config.model || "";
    form.value.customBaseUrl = config.config.custom_base_url || "";
    // Don't load API key for security
  }
  isLoading.value = false;
  if (config) await loadAvailableModels();
};
onMounted(load);

// Load available models when provider changes
const onProviderChange = async () => {
  form.value.model = "";
  await loadAvailableModels();
};

const loadAvailableModels = async () => {
  const models = await getAvailableModels(form.value.provider);
  availableModels.value = models;
  if (models.length > 0 && !form.value.model) {
    form.value.model = models[0];
  }
};

// Test connection
const handleTestConnection = async () => {
  if (!form.value.apiKey) {
    testResult.value = {
      success: false,
      error: t("aiConfig.pleaseEnterApiKey"),
    };
    return;
  }

  isTesting.value = true;
  testResult.value = null;

  const result = await testProvider({
    provider: form.value.provider,
    apiKey: form.value.apiKey,
    model: form.value.model || undefined,
    baseUrl: form.value.customBaseUrl || undefined,
  });

  testResult.value = result;
  isTesting.value = false;
};

// Save configuration
const handleSaveConfig = async () => {
  if (!form.value.apiKey) {
    saveError.value = t("aiConfig.pleaseEnterApiKey");
    return;
  }

  isSaving.value = true;
  saveError.value = null;

  try {
    const result = await saveConfig({
      restaurantId: restaurantId.value,
      provider: form.value.provider,
      apiKey: form.value.apiKey,
      model: form.value.model || undefined,
      customBaseUrl: form.value.customBaseUrl || undefined,
    });

    if (result.success) {
      toast.success(t("aiConfig.saveSuccess"));
    } else {
      saveError.value = result.message || t("aiConfig.saveFailed");
    }
  } catch (err) {
    console.error("Save config error:", err);
    saveError.value = t("aiConfig.saveError");
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <div class="ui-page">
    <AiHeader :subtitle="t('aiConfig.subtitle')" />

    <div
      v-if="isLoading"
      class="ui-skeleton h-96 max-w-3xl"
      role="status"
      :aria-label="t('common.loading')"
    />
    <LoadError
      v-else-if="loadFailed"
      class="ui-panel max-w-3xl"
      :title="t('aiConfig.loadFailed')"
      @retry="load"
    />
    <form
      v-else
      class="ui-panel max-w-3xl p-4 sm:p-6"
      @submit.prevent="handleSaveConfig"
    >
      <div class="space-y-5">
        <fieldset>
          <legend class="label">{{ t("aiConfig.selectProvider") }}</legend>
          <div class="divide-y divide-ios-separator">
            <label
              v-for="provider in providers"
              :key="provider.value"
              class="flex min-h-11 items-center gap-3 py-2 text-sm"
            >
              <input
                v-model="form.provider"
                type="radio"
                name="ai-provider"
                :value="provider.value"
                @change="onProviderChange"
              />
              <span>
                <span class="block font-medium">{{ provider.label }}</span>
                <span class="text-xs text-ios-secondary">
                  {{ provider.description }}
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div>
          <label for="ai-provider-key" class="label">API Key</label>
          <div class="flex gap-2">
            <input
              id="ai-provider-key"
              v-model="form.apiKey"
              :type="showKey ? 'text' : 'password'"
              autocomplete="off"
              spellcheck="false"
              aria-describedby="ai-key-hint"
              :placeholder="t('aiConfig.enterApiKey')"
              class="min-w-0 flex-1"
            />
            <button
              type="button"
              class="btn-secondary"
              aria-controls="ai-provider-key"
              @click="showKey = !showKey"
            >
              {{ showKey ? t("aiConfig.hideKey") : t("aiConfig.showKey") }}
            </button>
          </div>
          <p id="ai-key-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("aiConfig.apiKeyEncrypted") }}
          </p>
        </div>

        <div>
          <label for="ai-provider-model" class="label">
            {{ t("aiConfig.modelSelection") }}
          </label>
          <input
            id="ai-provider-model"
            v-model="form.model"
            type="text"
            :list="`models-${form.provider}`"
            aria-describedby="ai-model-hint"
            :placeholder="t('aiConfig.modelPlaceholder')"
            class="w-full"
          />
          <datalist :id="`models-${form.provider}`">
            <option
              v-for="model in availableModels"
              :key="model"
              :value="model"
            />
          </datalist>
          <p id="ai-model-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("aiConfig.modelHint") }}
          </p>
        </div>

        <div v-if="form.provider === 'custom'">
          <label for="ai-provider-url" class="label">Base URL</label>
          <input
            id="ai-provider-url"
            v-model="form.customBaseUrl"
            type="url"
            placeholder="https://your-api-endpoint.com"
            class="w-full"
          />
        </div>

        <div v-if="testResult" role="status" class="flex gap-2 text-sm">
          <component
            :is="testResult.success ? CheckCircleIcon : XCircleIcon"
            class="h-5 w-5 shrink-0"
            :class="testResult.success ? 'text-ios-green' : 'text-ios-red'"
            aria-hidden="true"
          />
          <p>
            <span class="font-semibold">
              {{
                testResult.success
                  ? t("aiConfig.connectionSuccess")
                  : t("aiConfig.connectionFailed")
              }}
            </span>
            <span class="block text-ios-secondary">
              {{
                testResult.success
                  ? t("aiConfig.responseLatency", {
                      ms: testResult.latencyMs ?? 0,
                    })
                  : testResult.error || t("aiConfig.checkApiKeyAndNetwork")
              }}
            </span>
          </p>
        </div>

        <p v-if="saveError" role="alert" class="ui-field-error">
          {{ t("aiConfig.saveFailed") }}: {{ saveError }}
        </p>

        <div class="flex flex-wrap justify-end gap-3">
          <button
            type="button"
            class="btn-secondary"
            :disabled="isTesting || !form.apiKey"
            @click="handleTestConnection"
          >
            {{
              isTesting ? t("aiConfig.testing") : t("aiConfig.testConnection")
            }}
          </button>
          <button
            type="submit"
            class="btn-primary"
            :disabled="isSaving || !form.apiKey"
          >
            {{ isSaving ? t("aiConfig.saving") : t("aiConfig.saveConfig") }}
          </button>
        </div>
      </div>
    </form>

    <dl class="max-w-3xl space-y-3 text-sm">
      <div
        v-for="key in ['infoEncryption', 'infoTracking', 'infoCaching']"
        :key="key"
      >
        <dt class="font-semibold">{{ t(`aiConfig.${key}`) }}</dt>
        <dd class="text-ios-secondary">{{ t(`aiConfig.${key}Desc`) }}</dd>
      </div>
    </dl>
  </div>
</template>
