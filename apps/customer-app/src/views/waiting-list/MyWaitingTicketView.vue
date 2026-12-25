<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('waitingList.ticket.title')"
      :subtitle="shop?.name"
      @back="goToShop"
    />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="!ticket && !error" aria-busy="true">
        <p class="sr-only">{{ t("waitingList.ticket.loading") }}</p>
        <div class="ui-skeleton h-72" />
      </div>

      <div v-else-if="!ticket" class="ui-panel ui-empty-state" role="alert">
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2>{{ t("waitingList.errors.ticketLoadFailed") }}</h2>
        <p>{{ t("waitingList.errors.ticketLoadHint") }}</p>
        <button
          type="button"
          class="btn-primary"
          :disabled="isLoading"
          @click="retry"
        >
          {{ t("common.retry") }}
        </button>
        <RouterLink
          :to="`/r/${props.restaurantId}/wait-list`"
          class="ui-link inline-flex min-h-11 items-center"
        >
          {{ t("waitingList.join.lookup") }}
        </RouterLink>
      </div>

      <template v-else>
        <section class="ui-panel overflow-hidden text-center">
          <div aria-live="polite">
            <div
              v-if="isCalled"
              data-testid="called-notice"
              class="bg-primary-600 px-4 py-6 text-white"
            >
              <BellAlertIcon class="mx-auto h-10 w-10" aria-hidden="true" />
              <h2 class="mt-2 text-4xl font-bold">
                {{ t("waitingList.ticket.calledTitle") }}
              </h2>
              <p v-if="ticket.table" class="mt-2 text-2xl font-semibold">
                {{
                  tWithParams("waitingList.ticket.calledTable", {
                    table: ticket.table.number,
                  })
                }}
              </p>
              <p v-if="calledUntil" class="mt-1 text-base">
                {{
                  tWithParams("waitingList.ticket.calledUntil", {
                    time: calledUntil,
                  })
                }}
              </p>
            </div>
          </div>

          <div class="space-y-4 p-4 sm:p-6">
            <span
              data-testid="ticket-status"
              role="status"
              :class="statusBadge"
              >{{ statusLabel }}</span
            >
            <div>
              <p class="text-sm text-ios-secondary">
                {{ t("waitingList.ticket.queueNumber") }}
              </p>
              <p
                data-testid="queue-number"
                class="text-7xl font-bold tabular-nums"
              >
                {{ ticket.queueDisplay }}
              </p>
            </div>

            <div v-if="isWaiting" aria-live="polite">
              <p data-testid="parties-ahead" class="text-3xl font-semibold">
                {{
                  ticket.partiesAhead > 0
                    ? tWithParams("waitingList.ticket.aheadCount", {
                        count: ticket.partiesAhead,
                      })
                    : t("waitingList.ticket.nextUp")
                }}
              </p>
              <p
                v-if="ticket.estimatedWaitMinutes != null"
                class="mt-1 text-lg text-ios-secondary"
              >
                {{
                  tWithParams("waitingList.join.waitAbout", {
                    minutes: ticket.estimatedWaitMinutes,
                  })
                }}
              </p>
            </div>

            <p
              v-if="isConfirmed && ticket.table"
              class="text-3xl font-semibold"
            >
              {{
                tWithParams("waitingList.ticket.calledTable", {
                  table: ticket.table.number,
                })
              }}
            </p>

            <p v-if="sentence" class="text-base">{{ sentence }}</p>

            <p class="text-sm text-ios-secondary">
              {{ ticket.customerName }} ·
              {{
                tWithParams("waitingList.form.partySizeOption", {
                  size: ticket.partySize,
                })
              }}
            </p>
          </div>
        </section>

        <p v-if="error" role="status" class="text-sm text-ios-orange">
          {{ t("waitingList.errors.refreshFailed") }}
        </p>

        <p
          v-if="showPaidPreOrderNotice"
          data-testid="paid-preorder-notice"
          role="status"
          class="rounded-2xl bg-ios-orange-soft p-4 text-sm text-ios-orange-deep"
        >
          {{ t("waitingList.ticket.paidPreOrderNotice") }}
        </p>

        <p
          v-if="actionMessage"
          data-testid="action-message"
          role="alert"
          class="ui-field-error text-center"
        >
          {{ actionMessage }}
        </p>

        <div class="flex flex-col gap-3">
          <button
            v-if="isCalled"
            data-testid="confirm-arrival-button"
            class="btn-primary btn-lg w-full"
            type="button"
            :disabled="isActing"
            @click="handleConfirmArrival"
          >
            {{ t("waitingList.ticket.confirmArrival") }}
          </button>
          <template v-if="!isTerminal">
            <button
              data-testid="preorder-button"
              class="btn-secondary btn-lg w-full"
              type="button"
              :disabled="isActing"
              @click="handlePreOrder"
            >
              {{ t("waitingList.ticket.preOrder") }}
            </button>
            <button
              data-testid="cancel-ticket-button"
              class="btn-ghost text-ios-red self-center"
              type="button"
              :disabled="isActing"
              @click="handleCancel"
            >
              {{ t("waitingList.ticket.cancel") }}
            </button>
          </template>
          <template v-else>
            <button
              data-testid="rejoin-queue-button"
              class="btn-lg w-full"
              :class="isSeated ? 'btn-secondary' : 'btn-primary'"
              type="button"
              @click="handleRejoin"
            >
              {{ t("waitingList.ticket.rejoin") }}
            </button>
            <button
              data-testid="back-home-button"
              class="btn-lg w-full"
              :class="isSeated ? 'btn-primary' : 'btn-secondary'"
              type="button"
              @click="handleBackHome"
            >
              {{ t("waitingList.ticket.backHome") }}
            </button>
          </template>
        </div>
      </template>
    </main>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import {
  BellAlertIcon,
  ExclamationTriangleIcon,
} from "@heroicons/vue/24/outline";
import AppBar from "@/components/AppBar.vue";
import { useShopInfo } from "@/composables/useShopInfo";
import { formatShopTime } from "@/utils/shop-time";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useI18n } from "@/composables/useI18n";
import {
  isTerminalWaitingStatus,
  useWaitingTicket,
  WAITING_LIST_LAST_TICKET_KEY,
} from "@/composables/useWaitingTicket";
import { waitingListApi } from "@/services/waitingListApi";
import { WaitingStatus } from "@makanmasak/shared-types";

const props = defineProps<{
  restaurantId: string;
  ticketId: string;
}>();

const router = useRouter();
const { t, tWithParams, currentLanguage } = useI18n();
const shop = useShopInfo(props.restaurantId);
const { confirm: confirmModal } = useConfirmModal();
const { ticket, isLoading, error, isTerminal, refetch } = useWaitingTicket(
  props.ticketId,
);
const actionMessage = ref("");
const isActing = ref(false);

const statusLabel = computed(() =>
  ticket.value?.status
    ? t(`waitingList.status.${ticket.value.status}`)
    : t("waitingList.status.unknown"),
);

const status = computed(() => ticket.value?.status);
const isWaiting = computed(() => status.value === WaitingStatus.WAITING);
const isCalled = computed(() => status.value === WaitingStatus.CALLED);
const isConfirmed = computed(() => status.value === WaitingStatus.CONFIRMED);
const isSeated = computed(() => status.value === WaitingStatus.SEATED);

const statusBadge = computed(() => {
  switch (status.value) {
    case WaitingStatus.CALLED:
    case WaitingStatus.CONFIRMED:
      return "badge badge-info";
    case WaitingStatus.SEATED:
      return "badge badge-success";
    case WaitingStatus.EXPIRED:
    case WaitingStatus.NO_SHOW:
      return "badge badge-danger";
    default:
      return "badge";
  }
});

// What happens next, or what the ended ticket means.
const sentence = computed(() => {
  if (isWaiting.value) {
    return tWithParams("waitingList.ticket.smsHint", {
      phone: ticket.value?.customerPhone,
    });
  }
  if (status.value === WaitingStatus.CONFIRMED) {
    return t("waitingList.ticket.confirmedHint");
  }
  return isTerminal.value ? t(`waitingList.ticket.ended.${status.value}`) : "";
});

const calledUntil = computed(() =>
  ticket.value?.timeoutAt
    ? formatShopTime(
        ticket.value.timeoutAt,
        currentLanguage?.value ?? "zh-TW",
        shop.value?.timezone,
      )
    : "",
);

const retry = () => void refetch().catch(() => undefined);

// The ticket ended but the paid pre-order did not.
const showPaidPreOrderNotice = computed(
  () =>
    !!ticket.value?.hasPaidPreOrder &&
    isTerminal.value &&
    ticket.value.status !== WaitingStatus.SEATED,
);

const handleCancel = async () => {
  if (!ticket.value) {
    return;
  }

  const confirmed = await confirmModal({
    type: "danger",
    title: t("waitingList.ticket.cancel"),
    message: ticket.value.hasPaidPreOrder
      ? t("waitingList.ticket.paidPreOrderNotice")
      : t("waitingList.ticket.cancelMessage"),
    confirmLabel: t("waitingList.ticket.cancelAnyway"),
    cancelLabel: t("waitingList.ticket.keep"),
  });
  if (!confirmed) {
    return;
  }

  isActing.value = true;
  actionMessage.value = "";

  try {
    ticket.value = await waitingListApi.cancel(
      props.ticketId,
      ticket.value.customerPhone,
    );
    localStorage.removeItem(WAITING_LIST_LAST_TICKET_KEY);
  } catch {
    actionMessage.value = t("waitingList.errors.cancelFailed");
  } finally {
    isActing.value = false;
  }
};

const handleConfirmArrival = async () => {
  if (!ticket.value) {
    return;
  }

  isActing.value = true;
  actionMessage.value = "";

  try {
    ticket.value = await waitingListApi.confirmArrival(
      props.ticketId,
      ticket.value.customerPhone,
    );
    await refetch();
  } catch {
    actionMessage.value = t("waitingList.errors.confirmFailed");
  } finally {
    isActing.value = false;
  }
};

const handleRejoin = () => {
  void router.push(`/r/${props.restaurantId}/wait-list`);
};

const goToShop = () => {
  void router.push({
    name: "ShopMenu",
    params: { restaurantId: props.restaurantId },
  });
};

const handleBackHome = () => {
  void router.push("/");
};

const handlePreOrder = () => {
  if (!ticket.value) {
    return;
  }

  void router.push({
    name: "ShopMenu",
    params: { restaurantId: props.restaurantId },
    query: {
      waitingTicketId: props.ticketId,
      phone: ticket.value.customerPhone.slice(-3),
    },
  });
};
</script>
