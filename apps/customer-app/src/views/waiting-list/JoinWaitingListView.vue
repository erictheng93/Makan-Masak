<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('waitingList.join.title')"
      :subtitle="shop?.name"
      @back="goToShop"
    />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <ModuleUnavailable
        v-if="moduleUnavailable"
        :message="t(moduleUnavailableI18nKey('waitingList'))"
      />

      <template v-else>
        <div
          v-if="isLoadingQueue"
          class="ui-skeleton h-20"
          aria-hidden="true"
        />
        <section
          v-else-if="queueStatus || waitEstimate"
          data-testid="queue-summary"
          class="px-1"
          aria-live="polite"
        >
          <p v-if="queueStatus" class="text-3xl font-semibold tabular-nums">
            {{
              tWithParams("waitingList.join.partiesWaiting", {
                count: queueStatus.totalWaiting,
              })
            }}
          </p>
          <p
            v-if="estimateMinutes != null"
            class="mt-1 text-xl text-ios-secondary tabular-nums"
          >
            {{
              tWithParams("waitingList.join.waitAbout", {
                minutes: estimateMinutes,
              })
            }}
          </p>
        </section>

        <form
          class="ui-panel space-y-4 p-4 sm:p-6"
          novalidate
          @submit.prevent="handleJoin"
        >
          <FormField
            id="wait-name"
            v-model="customerName"
            data-testid="customer-name-input"
            :label="t('waitingList.form.name')"
            :error="nameError"
            autocomplete="name"
            required
          />
          <FormField
            id="wait-phone"
            v-model="customerPhone"
            data-testid="customer-phone-input"
            :label="t('waitingList.form.phone')"
            :error="phoneError"
            type="tel"
            autocomplete="tel"
            :placeholder="t('waitingList.form.phonePlaceholder')"
            required
          />

          <fieldset>
            <legend class="label">{{ t("waitingList.form.partySize") }}</legend>
            <div class="grid grid-cols-4 gap-2">
              <button
                v-for="size in partySizes"
                :key="size"
                type="button"
                class="tabular-nums"
                :class="partySize === size ? 'btn-primary' : 'btn-secondary'"
                :data-testid="`party-size-${size}`"
                :aria-pressed="partySize === size"
                :aria-label="
                  tWithParams('waitingList.form.partySizeOption', { size })
                "
                @click="partySize = size"
              >
                {{ size }}
              </button>
            </div>
          </fieldset>

          <FormField
            v-if="showNotes"
            id="wait-notes"
            v-model="notes"
            data-testid="notes-input"
            :label="t('waitingList.form.notes')"
            :placeholder="t('waitingList.form.notesPlaceholder')"
            multiline
            rows="2"
            maxlength="500"
          />
          <button
            v-else
            type="button"
            class="btn-ghost -ml-3"
            data-testid="notes-toggle"
            @click="showNotes = true"
          >
            <PlusIcon class="h-4 w-4" aria-hidden="true" />
            {{ t("waitingList.form.addNotes") }}
          </button>

          <p
            v-if="formMessage"
            data-testid="form-message"
            class="ui-field-error"
            role="alert"
          >
            {{ formMessage }}
          </p>

          <button
            data-testid="join-button"
            class="btn-primary btn-lg w-full"
            type="submit"
            :disabled="isSubmitting"
          >
            {{
              isSubmitting
                ? t("waitingList.join.submitting")
                : t("waitingList.join.submit")
            }}
          </button>

          <!-- Joining silently enrolled the customer in push. While web push is
               unlaunched that enrollment is skipped, so say so rather than let
               them assume a notification is coming. There is no control to grey
               out here -- the opt-in was implicit -- so this is a note, and it
               carries data-disabled but not aria-disabled, which belongs on
               widgets rather than static text. -->
          <p
            v-if="pushUnavailable"
            data-testid="waiting-list-push-unavailable"
            data-disabled="true"
            class="text-xs text-ios-secondary"
          >
            {{ t("waitingList.join.pushUnavailable") }}
          </p>
        </form>

        <div class="flex flex-col items-center">
          <button
            data-testid="history-button"
            class="btn-ghost"
            type="button"
            @click="handleHistory"
          >
            {{ t("waitingList.join.history") }}
          </button>
          <button
            data-testid="lookup-button"
            class="btn-ghost"
            type="button"
            :disabled="isSubmitting"
            @click="handleLookup"
          >
            {{ t("waitingList.join.lookup") }}
          </button>
        </div>
      </template>
    </main>
  </div>
</template>
<script setup lang="ts">
import AppBar from "@/components/AppBar.vue";
import FormField from "@/components/FormField.vue";
import ModuleUnavailable from "@/components/ModuleUnavailable.vue";
import {
  isModuleNotEnabled,
  moduleUnavailableI18nKey,
} from "@/utils/module-unavailable";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { PlusIcon } from "@heroicons/vue/24/outline";
import { useShopInfo } from "@/composables/useShopInfo";
import { useI18n } from "@/composables/useI18n";
import {
  isTerminalWaitingStatus,
  WAITING_LIST_LAST_TICKET_KEY,
  type LastWaitingTicket,
} from "@/composables/useWaitingTicket";
import { waitingListApi } from "@/services/waitingListApi";
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import customerPushService from "@/utils/push-notifications";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import type {
  JoinWaitingListRequest,
  QueueStatus,
  WaitingListResponse,
  WaitTimeEstimateResult,
} from "@makanmasak/shared-types";

const props = defineProps<{
  restaurantId: string;
}>();

const router = useRouter();
const { t, tWithParams } = useI18n();
const { isDisabled } = useFeatureAvailability();

const pushUnavailable = computed(() => isDisabled("customerWebPush"));

const shop = useShopInfo(props.restaurantId);
const customerName = ref("");
const customerPhone = ref("");
const partySize = ref(2);
const notes = ref("");
const showNotes = ref(false);
const nameError = ref("");
const phoneError = ref("");
const isLoadingQueue = ref(true);
const queueStatus = ref<QueueStatus | null>(null);
const waitEstimate = ref<WaitTimeEstimateResult | null>(null);
const formMessage = ref("");
const moduleUnavailable = ref(false);
const isSubmitting = ref(false);

const partySizes = [1, 2, 3, 4, 5, 6, 7, 8];

const normalizedPhone = computed(() =>
  customerPhone.value.replace(/[-\s]/g, ""),
);

const estimateMinutes = computed(
  () =>
    waitEstimate.value?.estimatedWaitMinutes ??
    queueStatus.value?.averageWaitMinutes,
);

const ticketPath = (ticketId: string) =>
  `/r/${props.restaurantId}/wait-list/${ticketId}`;

const persistTicket = (ticket: WaitingListResponse) => {
  const lastTicket: LastWaitingTicket = {
    ticketId: ticket.id,
    restaurantId: ticket.restaurantId,
    customerPhone: ticket.customerPhone,
  };
  localStorage.setItem(
    WAITING_LIST_LAST_TICKET_KEY,
    JSON.stringify(lastTicket),
  );
};

const routeToTicket = (ticket: WaitingListResponse) => {
  persistTicket(ticket);
  void router.push(ticketPath(ticket.id));
};

const enrollWaitingListPush = async () => {
  // Web push is built but unlaunched. Joining must not raise a permission
  // prompt or send a subscribe request for notifications the API cannot
  // deliver; the note above the buttons is what tells the customer instead.
  if (pushUnavailable.value || !hasCustomerAccessToken()) {
    return;
  }

  try {
    const permission = await customerPushService.requestPermission();
    if (permission === "granted") {
      await customerPushService.subscribe();
    }
  } catch (error) {
    console.warn("Waiting-list push enrollment failed:", error);
  }
};

// Says what is wrong at each field and puts the cursor on the first one.
const validate = (needsName: boolean) => {
  formMessage.value = "";
  nameError.value =
    needsName && !customerName.value.trim()
      ? t("waitingList.errors.nameRequired")
      : "";
  phoneError.value = /^09\d{8}$/.test(normalizedPhone.value)
    ? ""
    : t("waitingList.errors.invalidPhone");
  if (!nameError.value && !phoneError.value) return true;
  const first = nameError.value ? "wait-name" : "wait-phone";
  void nextTick(() => document.getElementById(first)?.focus());
  return false;
};

const handleJoin = async () => {
  if (isSubmitting.value || !validate(true)) {
    return;
  }

  isSubmitting.value = true;
  formMessage.value = "";

  try {
    const request: JoinWaitingListRequest = {
      restaurantId: props.restaurantId,
      customerName: customerName.value.trim(),
      customerPhone: normalizedPhone.value,
      partySize: partySize.value,
      notes: notes.value.trim() || undefined,
    };
    const ticket = await waitingListApi.join(request);
    // The ticket first: awaiting enrollment left a diner who had not answered
    // the browser's permission prompt on a disabled form, with the number they
    // had just taken neither shown nor saved.
    routeToTicket(ticket);
    void enrollWaitingListPush();
  } catch (error) {
    if (isModuleNotEnabled(error)) {
      moduleUnavailable.value = true;
      return;
    }
    const code = (error as { code?: unknown })?.code;
    formMessage.value = t(
      code === "WAITING_LIST_RATE_LIMITED"
        ? "waitingList.errors.rateLimited"
        : code === "DEMO_RESTAURANT"
          ? "demoShop.noticeTitle"
          : "waitingList.errors.joinFailed",
    );
  } finally {
    isSubmitting.value = false;
  }
};

const handleLookup = async () => {
  if (!validate(false)) {
    return;
  }

  if (!hasCustomerAccessToken()) {
    void router.push({
      path: "/login",
      query: {
        redirect: `/r/${props.restaurantId}/wait-list`,
        phone: normalizedPhone.value,
        mode: "otp",
      },
    });
    return;
  }
  isSubmitting.value = true;
  formMessage.value = "";

  try {
    const ticket = await waitingListApi.lookup(
      props.restaurantId,
      normalizedPhone.value,
    );
    routeToTicket(ticket);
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
          redirect: `/r/${props.restaurantId}/wait-list`,
          phone: normalizedPhone.value,
          mode: "otp",
        },
      });
    }
    formMessage.value = t("waitingList.errors.lookupFailed");
  } finally {
    isSubmitting.value = false;
  }
};

const goToShop = () => {
  void router.push({
    name: "ShopMenu",
    params: { restaurantId: props.restaurantId },
  });
};

const handleHistory = () => {
  void router.push(`/r/${props.restaurantId}/wait-list/history`);
};

const loadQueueSnapshot = async () => {
  try {
    queueStatus.value = await waitingListApi.getQueueStatus(props.restaurantId);
    waitEstimate.value = await waitingListApi.estimateWait(
      props.restaurantId,
      partySize.value,
    );
  } catch (error) {
    // The shop does not offer a waiting list: one calm state, not a rejection
    // nobody catches. Other failures leave the summary out, as before.
    if (isModuleNotEnabled(error)) moduleUnavailable.value = true;
  }
};

const restoreLastTicket = async (): Promise<boolean> => {
  const raw = localStorage.getItem(WAITING_LIST_LAST_TICKET_KEY);
  if (!raw) {
    return false;
  }

  try {
    const parsed = JSON.parse(raw) as LastWaitingTicket;
    if (parsed.restaurantId !== props.restaurantId) {
      return false;
    }

    const ticket = await waitingListApi.getById(parsed.ticketId);
    if (isTerminalWaitingStatus(ticket.status)) {
      localStorage.removeItem(WAITING_LIST_LAST_TICKET_KEY);
      return false;
    }

    await router.replace(ticketPath(ticket.id));
    return true;
  } catch {
    localStorage.removeItem(WAITING_LIST_LAST_TICKET_KEY);
    return false;
  }
};

watch(partySize, () => {
  void waitingListApi
    .estimateWait(props.restaurantId, partySize.value)
    .then((estimate) => {
      waitEstimate.value = estimate;
      formMessage.value = "";
    })
    .catch((error) => {
      waitEstimate.value = null;
      if (isModuleNotEnabled(error)) {
        moduleUnavailable.value = true;
        return;
      }
      formMessage.value = t("waitingList.errors.estimateFailed");
    });
});

onMounted(async () => {
  const restored = await restoreLastTicket();
  if (!restored) {
    await loadQueueSnapshot();
  }
  isLoadingQueue.value = false;
});
</script>
