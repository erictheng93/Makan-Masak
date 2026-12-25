<template>
  <section class="ui-page" data-testid="shop-wallet-settings">
    <header>
      <h2 class="text-base font-semibold">
        {{ t("shopWallet.title") }}
      </h2>
      <p class="mt-1 text-sm leading-6 text-ios-secondary">
        {{ t("shopWallet.subtitle") }}
      </p>
    </header>

    <!-- Only MYR shops: neither wallet settles any other currency, so offering
         the form to a TWD or VND shop would only produce a server rejection. -->
    <div
      v-if="!isSupportedCurrency"
      data-testid="shop-wallet-unavailable"
      class="ui-panel p-4 text-sm leading-6 text-ios-orange sm:p-6"
    >
      {{ t("shopWallet.unavailableCurrency", { currency: currencyCode }) }}
    </div>

    <div
      v-else-if="!restaurantId"
      data-testid="shop-wallet-no-restaurant"
      class="ui-panel p-4 text-sm text-ios-orange sm:p-6"
    >
      {{ t("shopWallet.selectRestaurant") }}
    </div>

    <template v-else>
      <p
        class="text-sm leading-6 text-ios-secondary"
        data-testid="shop-wallet-payout-note"
      >
        {{ t("shopWallet.payoutNote", { example: payoutExample }) }}
      </p>

      <div
        v-if="loadError"
        data-testid="shop-wallet-error"
        role="alert"
        class="ui-panel p-4 text-sm text-ios-red sm:p-6"
      >
        {{ loadError }}
      </div>
      <button
        v-if="loadError"
        type="button"
        class="btn-secondary self-start"
        @click="load"
      >
        {{ t("settings.retry") }}
      </button>

      <div
        v-if="isLoading && credentials.length === 0"
        data-testid="shop-wallet-loading"
        class="ui-panel space-y-3 p-4"
        aria-busy="true"
      >
        <div v-for="i in 3" :key="i" class="ui-skeleton h-11" />
      </div>

      <article
        v-for="provider in providers"
        v-else
        :key="provider"
        :data-testid="`shop-wallet-card-${provider}`"
        :data-status="statusOf(provider)"
        class="ui-panel p-4 sm:p-6"
      >
        <div
          class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
        >
          <div class="space-y-1">
            <h3 class="text-base font-semibold">
              {{ t(`shopWallet.providers.${provider}.name`) }}
            </h3>
            <p class="text-sm text-ios-secondary">
              {{ t(`shopWallet.providers.${provider}.description`) }}
            </p>
          </div>
          <span
            :data-testid="`shop-wallet-status-${provider}`"
            class="badge self-start"
            :class="{
              'badge-success': statusOf(provider) === 'connected',
              'badge-warning': statusOf(provider) === 'disabled',
            }"
          >
            {{ t(`shopWallet.status.${statusOf(provider)}`) }}
          </span>
        </div>

        <dl
          v-if="credentialOf(provider)"
          class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3"
          :data-testid="`shop-wallet-summary-${provider}`"
        >
          <div>
            <dt class="text-xs font-medium text-ios-secondary">
              {{ t("shopWallet.fields.merchantId") }}
            </dt>
            <dd
              class="mt-1 font-mono text-sm text-ios-text"
              :data-testid="`shop-wallet-merchant-${provider}`"
            >
              {{ credentialOf(provider)?.merchantIdMasked }}
            </dd>
          </div>
          <div>
            <dt class="text-xs font-medium text-ios-secondary">
              {{ t("shopWallet.fields.environment") }}
            </dt>
            <dd class="mt-1 text-sm text-ios-text">
              {{
                t(
                  `shopWallet.environments.${credentialOf(provider)?.environment}`,
                )
              }}
            </dd>
          </div>
          <div>
            <dt class="text-xs font-medium text-ios-secondary">
              {{ t("shopWallet.fields.secretUpdated") }}
            </dt>
            <dd class="mt-1 text-sm text-ios-text">
              {{ formatDate(credentialOf(provider)?.secretUpdatedAtMs) }}
            </dd>
          </div>
        </dl>

        <form
          v-if="openForm === provider"
          class="mt-5 space-y-4"
          :data-testid="`shop-wallet-form-${provider}`"
          @submit.prevent="submit(provider)"
        >
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label class="block">
              <span class="label">
                {{ t("shopWallet.fields.merchantId") }}
              </span>
              <input
                v-model.trim="form.merchantId"
                :data-testid="`shop-wallet-merchant-input-${provider}`"
                type="text"
                required
                maxlength="128"
                class="w-full"
              />
            </label>
            <label class="block">
              <span class="label">
                {{ t("shopWallet.fields.displayName") }}
              </span>
              <input
                v-model.trim="form.displayName"
                type="text"
                maxlength="128"
                class="w-full"
              />
            </label>
            <label class="block">
              <span class="label">
                {{ t("shopWallet.fields.merchantKey") }}
              </span>
              <input
                v-model.trim="form.merchantKey"
                :data-testid="`shop-wallet-key-input-${provider}`"
                type="password"
                autocomplete="off"
                maxlength="512"
                :placeholder="
                  credentialOf(provider)
                    ? t('shopWallet.fields.secretKeepPlaceholder')
                    : ''
                "
                class="w-full"
              />
            </label>
            <label class="block">
              <span class="label">
                {{ t("shopWallet.fields.webhookSecret") }}
              </span>
              <input
                v-model.trim="form.webhookSecret"
                type="password"
                autocomplete="off"
                maxlength="512"
                class="w-full"
              />
            </label>
            <label class="block sm:col-span-2">
              <span class="label">
                {{ t("shopWallet.fields.environment") }}
              </span>
              <select v-model="form.environment" class="w-full">
                <option value="sandbox">
                  {{ t("shopWallet.environments.sandbox") }}
                </option>
                <option value="production">
                  {{ t("shopWallet.environments.production") }}
                </option>
              </select>
            </label>
          </div>

          <p class="text-xs leading-5 text-ios-secondary">
            {{ t("shopWallet.secretsNeverShown") }}
          </p>

          <div class="flex flex-wrap gap-3">
            <button
              type="submit"
              :disabled="isSaving"
              :data-testid="`shop-wallet-save-${provider}`"
              class="btn-primary"
            >
              {{
                isSaving
                  ? t("shopWallet.actions.saving")
                  : t("shopWallet.actions.save")
              }}
            </button>
            <button type="button" class="btn-secondary" @click="closeForm">
              {{ t("shopWallet.actions.cancel") }}
            </button>
          </div>
        </form>

        <div v-else class="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            :data-testid="`shop-wallet-connect-${provider}`"
            class="btn-primary"
            @click="openFormFor(provider)"
          >
            {{
              credentialOf(provider)
                ? t("shopWallet.actions.update")
                : t("shopWallet.actions.connect")
            }}
          </button>
          <button
            v-if="credentialOf(provider)"
            type="button"
            :data-testid="`shop-wallet-disconnect-${provider}`"
            :disabled="isSaving"
            class="btn-ghost text-ios-red"
            @click="disconnect(provider)"
          >
            {{ t("shopWallet.actions.disconnect") }}
          </button>
        </div>
      </article>
    </template>
  </section>
</template>

<script setup lang="ts">
/**
 * Where an owner connects their own Touch 'n Go eWallet or GrabPay merchant
 * account.
 *
 * Two things this component is careful about:
 *
 * - **It never displays a secret**, because the API never returns one. The
 *   secret inputs are always blank on open; leaving them blank on an update
 *   keeps whatever is stored.
 * - **It is only shown to MYR shops.** Both wallets settle MYR alone, so the
 *   currency check here is the same one the server makes — shown early so the
 *   owner reads an explanation rather than a rejection.
 */
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useCurrency } from "@/composables/useCurrency";
import { useAuthStore } from "@/stores/auth";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import {
  shopPaymentsService,
  type ShopPaymentCredential,
  type ShopPaymentEnvironment,
  type ShopPaymentProvider,
} from "@/services/shopPaymentsService";

const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();
const authStore = useAuthStore();
const { currencyCode, formatCents } = useCurrency();

/** The wallets this UI knows how to render, in display order. */
const providers: ShopPaymentProvider[] = ["tng", "grabpay"];

const restaurantId = computed(() => authStore.restaurantId);
const isSupportedCurrency = computed(() => currencyCode.value === "MYR");

const credentials = ref<ShopPaymentCredential[]>([]);
const isLoading = ref(false);
const isSaving = ref(false);
const loadError = ref("");
const openForm = ref<ShopPaymentProvider | null>(null);

const form = reactive({
  merchantId: "",
  displayName: "",
  merchantKey: "",
  webhookSecret: "",
  environment: "sandbox" as ShopPaymentEnvironment,
});

/** A worked example in the shop's own currency, so "your account" is concrete. */
const payoutExample = computed(() => formatCents(1250));

function credentialOf(
  provider: ShopPaymentProvider,
): ShopPaymentCredential | undefined {
  return credentials.value.find((c) => c.provider === provider);
}

function statusOf(provider: ShopPaymentProvider): string {
  return credentialOf(provider)?.status ?? "notConnected";
}

function formatDate(ms?: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString();
}

function openFormFor(provider: ShopPaymentProvider): void {
  const existing = credentialOf(provider);
  openForm.value = provider;
  form.merchantId = "";
  form.displayName = existing?.displayName ?? "";
  // Always blank: there is nothing stored on the client to prefill them with,
  // and a masked placeholder in a password field reads as a real value.
  form.merchantKey = "";
  form.webhookSecret = "";
  form.environment = existing?.environment ?? "sandbox";
}

function closeForm(): void {
  openForm.value = null;
}

async function load(): Promise<void> {
  const id = restaurantId.value;
  if (!id || !isSupportedCurrency.value) return;
  isLoading.value = true;
  loadError.value = "";
  try {
    const payload = await shopPaymentsService.list(id);
    credentials.value = payload.credentials;
  } catch (error) {
    loadError.value = resolveUserFacingError(error, t, {
      fallbackKey: "shopWallet.alerts.loadFailed",
    }).message;
  } finally {
    isLoading.value = false;
  }
}

async function submit(provider: ShopPaymentProvider): Promise<void> {
  const id = restaurantId.value;
  if (!id) return;
  const existing = credentialOf(provider);
  const secret = {
    ...(form.merchantKey ? { merchantKey: form.merchantKey } : {}),
    ...(form.webhookSecret ? { webhookSecret: form.webhookSecret } : {}),
  };
  if (!existing && Object.keys(secret).length === 0) {
    toast.error(t("shopWallet.alerts.secretRequired"));
    return;
  }

  isSaving.value = true;
  try {
    if (existing) {
      await shopPaymentsService.update(id, provider, {
        ...(form.merchantId ? { merchantId: form.merchantId } : {}),
        displayName: form.displayName || null,
        environment: form.environment,
        ...(Object.keys(secret).length > 0 ? { secret } : {}),
      });
    } else {
      await shopPaymentsService.connect(id, provider, {
        merchantId: form.merchantId,
        displayName: form.displayName || null,
        environment: form.environment,
        secret,
      });
    }
    toast.success(t("shopWallet.alerts.saved"));
    closeForm();
    await load();
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "shopWallet.alerts.saveFailed",
      }).message,
    );
  } finally {
    isSaving.value = false;
  }
}

async function disconnect(provider: ShopPaymentProvider): Promise<void> {
  const id = restaurantId.value;
  if (!id) return;
  const confirmed = await confirm({
    type: "danger",
    title: t("shopWallet.disconnectTitle", {
      name: t(`shopWallet.providers.${provider}.name`),
    }),
    message: t("shopWallet.disconnectMessage"),
    confirmLabel: t("shopWallet.actions.disconnect"),
  });
  if (!confirmed) return;
  isSaving.value = true;
  try {
    await shopPaymentsService.disconnect(id, provider);
    toast.success(t("shopWallet.alerts.disconnected"));
    await load();
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "shopWallet.alerts.disconnectFailed",
      }).message,
    );
  } finally {
    isSaving.value = false;
  }
}

onMounted(load);
watch([restaurantId, isSupportedCurrency], load);
</script>
