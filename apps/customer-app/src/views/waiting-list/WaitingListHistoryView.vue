<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('waitingList.history.title')"
      :subtitle="shop?.name"
      @back="router.push(`/r/${props.restaurantId}/wait-list`)"
    />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <form
        class="ui-panel space-y-4 p-4 sm:p-6"
        novalidate
        @submit.prevent="loadHistory"
      >
        <FormField
          id="history-phone"
          v-model="customerPhone"
          data-testid="history-phone-input"
          :label="t('waitingList.form.phone')"
          :error="phoneError"
          type="tel"
          autocomplete="tel"
          :placeholder="t('waitingList.form.phonePlaceholder')"
          required
        />

        <p
          v-if="message"
          data-testid="history-message"
          class="ui-field-error"
          role="alert"
        >
          {{ message }}
        </p>

        <button
          data-testid="load-history-button"
          class="btn-primary btn-lg w-full"
          type="submit"
          :disabled="isLoading"
        >
          {{
            isLoading
              ? t("waitingList.history.loading")
              : t("waitingList.history.submit")
          }}
        </button>
      </form>

      <div v-if="isLoading && !history.length" class="ui-skeleton h-40" />

      <ul
        v-else-if="history.length > 0"
        class="ui-panel divide-y divide-ios-separator"
      >
        <li
          v-for="ticket in history"
          :key="ticket.id"
          class="relative flex items-center gap-3 p-4"
        >
          <div class="min-w-0 flex-1">
            <p class="text-xl font-semibold tabular-nums">
              {{ ticket.queueDisplay }}
            </p>
            <p class="text-sm text-ios-secondary">
              {{ formatDate(ticket) }} ·
              {{
                tWithParams("waitingList.history.partySummary", {
                  size: ticket.partySize,
                })
              }}
            </p>
          </div>
          <span :class="statusBadge(ticket.status)">
            {{ t(`waitingList.status.${ticket.status}`) }}
          </span>
          <template v-if="!isTerminalWaitingStatus(ticket.status)">
            <ChevronRightIcon
              class="h-5 w-5 text-ios-secondary"
              aria-hidden="true"
            />
            <button
              type="button"
              class="absolute inset-0"
              :aria-label="`${t('waitingList.history.openTicket')} ${ticket.queueDisplay}`"
              @click="openTicket(ticket.id)"
            />
          </template>
        </li>
      </ul>

      <div v-else-if="hasSearched && !message" class="ui-panel ui-empty-state">
        <ClockIcon aria-hidden="true" />
        <h2>{{ t("waitingList.history.empty") }}</h2>
        <p>{{ t("waitingList.history.emptyHint") }}</p>
        <RouterLink
          :to="`/r/${props.restaurantId}/wait-list`"
          class="btn-secondary"
        >
          {{ t("waitingList.join.title") }}
        </RouterLink>
      </div>
    </main>
  </div>
</template>
<script setup lang="ts">
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import { ref } from "vue";
import { useRouter } from "vue-router";
import { ChevronRightIcon, ClockIcon } from "@heroicons/vue/24/outline";
import AppBar from "@/components/AppBar.vue";
import FormField from "@/components/FormField.vue";
import { useShopInfo } from "@/composables/useShopInfo";
import { useI18n } from "@/composables/useI18n";
import { isTerminalWaitingStatus } from "@/composables/useWaitingTicket";
import { waitingListApi } from "@/services/waitingListApi";
import {
  WaitingStatus,
  type WaitingListResponse,
} from "@makanmasak/shared-types";

const props = defineProps<{
  restaurantId: string;
}>();

const router = useRouter();
const { t, tWithParams, currentLanguage } = useI18n();

const shop = useShopInfo(props.restaurantId);
const customerPhone = ref("");
const phoneError = ref("");
const history = ref<WaitingListResponse[]>([]);
const message = ref("");
const isLoading = ref(false);
const hasSearched = ref(false);

const normalizedPhone = () => customerPhone.value.replace(/[-\s]/g, "");

const loadHistory = async () => {
  const phone = normalizedPhone();
  phoneError.value = /^09\d{8}$/.test(phone)
    ? ""
    : t("waitingList.errors.invalidPhone");
  if (phoneError.value) {
    document.getElementById("history-phone")?.focus();
    return;
  }

  if (!hasCustomerAccessToken()) {
    void router.push({
      path: "/login",
      query: {
        redirect: `/r/${props.restaurantId}/wait-list/history`,
        phone,
        mode: "otp",
      },
    });
    return;
  }
  isLoading.value = true;
  hasSearched.value = true;
  message.value = "";

  try {
    history.value = await waitingListApi.history(props.restaurantId, phone);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      error.status === 403
    ) {
      void router.push({
        path: "/login",
        query: {
          redirect: `/r/${props.restaurantId}/wait-list/history`,
          phone,
          mode: "otp",
        },
      });
    }
    history.value = [];
    message.value = t("waitingList.history.loadFailed");
  } finally {
    isLoading.value = false;
  }
};

const openTicket = (ticketId: string) => {
  void router.push(`/r/${props.restaurantId}/wait-list/${ticketId}`);
};

const formatDate = (ticket: WaitingListResponse) =>
  new Date(ticket.createdAt).toLocaleString(currentLanguage.value, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: shop.value?.timezone,
  });

const statusBadge = (status: WaitingStatus) => {
  if (status === WaitingStatus.SEATED) return "badge badge-success";
  if (status === WaitingStatus.EXPIRED || status === WaitingStatus.NO_SHOW) {
    return "badge badge-danger";
  }
  if (status === WaitingStatus.CALLED || status === WaitingStatus.CONFIRMED) {
    return "badge badge-info";
  }
  return "badge";
};
</script>
