<template>
  <section data-testid="provider-status" class="ui-panel px-4 pt-4">
    <h2
      class="text-base font-semibold"
      :class="status.readiness !== 'ready' && 'text-ios-orange'"
    >
      {{ t(`platformCheckouts.provider.${status.readiness}`) }}
    </h2>
    <details class="mt-1">
      <summary class="ui-link inline-flex min-h-11 cursor-pointer items-center">
        {{ t("platformCheckouts.provider.details") }}
      </summary>
      <div class="space-y-3 pt-2 text-sm">
        <p class="text-ios-secondary">
          {{
            status.splitMode === "provider_split"
              ? t("platformCheckouts.provider.modeSplit")
              : t("platformCheckouts.provider.modeChild")
          }}
          ·
          {{
            status.providerKind === "http_provider_split"
              ? t("platformCheckouts.provider.kindHttp")
              : t("platformCheckouts.provider.kindInternal")
          }}
        </p>
        <p
          v-if="status.missingConfiguration.length"
          class="break-all text-ios-red"
        >
          {{
            t("platformCheckouts.provider.missing", {
              list: status.missingConfiguration.join(", "),
            })
          }}
        </p>
        <dl class="max-w-xl divide-y divide-ios-separator">
          <div
            v-for="item in checks"
            :key="item.label"
            class="flex items-center justify-between gap-3 py-2"
          >
            <dt>{{ item.label }}</dt>
            <dd :class="item.configured ? '' : 'text-ios-orange'">
              {{
                item.configured
                  ? t("platformCheckouts.provider.configured")
                  : t("platformCheckouts.provider.unset")
              }}
            </dd>
          </div>
        </dl>
        <p v-for="note in status.notes" :key="note" class="text-ios-secondary">
          {{ note }}
        </p>
        <p
          v-if="status.capabilities.length"
          class="break-all text-xs text-ios-secondary"
        >
          {{ status.capabilities.join(" · ") }}
        </p>
        <button
          type="button"
          data-testid="check-provider-connectivity"
          class="btn-secondary btn-sm"
          :disabled="isChecking"
          @click="check"
        >
          {{
            isChecking
              ? t("platformCheckouts.provider.checking")
              : t("platformCheckouts.provider.check")
          }}
        </button>
        <p v-if="error" role="alert" class="text-ios-red">{{ error }}</p>
        <div v-if="result" data-testid="provider-connectivity-check">
          <p
            class="font-semibold"
            :class="result.status === 'failed' && 'text-ios-red'"
          >
            {{ t(`platformCheckouts.provider.${result.status}`) }}
          </p>
          <p>{{ result.message }}</p>
          <p class="text-xs text-ios-secondary">
            {{ date(result.checkedAt) }}
            <span v-if="result.responseStatus">
              · HTTP {{ result.responseStatus }}
            </span>
          </p>
        </div>
      </div>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import {
  marketCheckoutsService,
  type MarketCheckoutPaymentProviderConnectivityCheck,
  type MarketCheckoutPaymentProviderStatus,
} from "@/services/marketCheckoutsService";
import { useCheckoutFormat } from "./checkoutFormat";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const props = defineProps<{ status: MarketCheckoutPaymentProviderStatus }>();
const { t, date } = useCheckoutFormat();

const result = ref<MarketCheckoutPaymentProviderConnectivityCheck | null>(null);
const isChecking = ref(false);
const error = ref("");

const checks = computed(() => [
  {
    label: "Provider gateway URL",
    configured: props.status.providerSplitUrlConfigured,
  },
  {
    label: t("platformCheckouts.provider.webhookSecret"),
    configured: props.status.providerWebhookSecretConfigured,
  },
  {
    label: "Provider status lookup URL",
    configured: props.status.providerStatusUrlConfigured,
  },
  {
    label: "Provider refund URL",
    configured: props.status.providerRefundUrlConfigured,
  },
  {
    label: "Request signing secret",
    configured: props.status.providerSplitSigningConfigured,
  },
  {
    label: "Health check URL",
    configured: props.status.providerSplitHealthUrlConfigured,
  },
]);

async function check() {
  isChecking.value = true;
  error.value = "";
  try {
    result.value = await marketCheckoutsService.checkProviderConnectivity();
  } catch (checkError) {
    error.value = resolveUserFacingError(checkError, t, {
      fallbackKey: "platformCheckouts.errors.connectivity",
    }).message;
  } finally {
    isChecking.value = false;
  }
}
</script>
