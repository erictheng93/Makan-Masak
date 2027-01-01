<template>
  <section data-testid="notification-settings" class="ui-panel p-4">
    <h2 class="text-base font-semibold">{{ t("notifications.title") }}</h2>
    <p class="mt-1 text-sm text-ios-secondary">
      {{ t("notifications.subtitle") }}
    </p>

    <div class="mt-2 divide-y divide-ios-separator">
      <label class="flex items-center justify-between gap-4 py-3">
        <span class="min-w-0">
          <span class="block text-sm font-medium">
            {{ t("notifications.marketingLabel") }}
          </span>
          <span class="block text-xs text-ios-secondary">
            {{ t("notifications.marketingHint") }}
          </span>
        </span>
        <input
          data-testid="marketing-toggle"
          type="checkbox"
          role="switch"
          class="ui-switch shrink-0"
          :checked="marketingOn"
          :disabled="saving"
          @change="onMarketingChange"
        />
      </label>

      <label class="flex items-center justify-between gap-4 py-3">
        <span class="min-w-0">
          <span class="block text-sm font-medium">
            {{ t("notifications.followedOnlyLabel") }}
          </span>
          <span class="block text-xs text-ios-secondary">
            {{ t("notifications.followedOnlyHint") }}
          </span>
        </span>
        <input
          data-testid="followed-only-toggle"
          type="checkbox"
          role="switch"
          class="ui-switch shrink-0"
          :checked="preferences.followedOnly"
          :disabled="saving"
          @change="onFollowedOnlyChange"
        />
      </label>

      <fieldset class="py-3">
        <legend class="float-left w-full text-sm font-medium">
          {{ t("notifications.quietHoursTitle") }}
        </legend>
        <p class="clear-left text-xs text-ios-secondary">
          {{ t("notifications.quietHoursHint") }}
        </p>
        <div class="mt-3 grid grid-cols-2 gap-3">
          <label class="label !mb-0">
            {{ t("notifications.quietHoursStart") }}
            <input
              v-model="quietStart"
              data-testid="quiet-hours-start"
              type="time"
              class="mt-1.5 w-full"
            />
          </label>
          <label class="label !mb-0">
            {{ t("notifications.quietHoursEnd") }}
            <input
              v-model="quietEnd"
              data-testid="quiet-hours-end"
              type="time"
              class="mt-1.5 w-full"
            />
          </label>
        </div>
        <p
          v-if="quietHoursError"
          data-testid="quiet-hours-error"
          role="alert"
          class="ui-field-error"
        >
          {{ t("notifications.quietHoursIncomplete") }}
        </p>
        <div class="mt-3 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            data-testid="quiet-hours-clear"
            class="btn-ghost"
            :disabled="saving"
            @click="clearQuietHours"
          >
            {{ t("notifications.quietHoursClear") }}
          </button>
          <button
            type="button"
            data-testid="quiet-hours-save"
            class="btn-secondary"
            :disabled="saving"
            @click="saveQuietHours"
          >
            {{ t("notifications.quietHoursSave") }}
          </button>
        </div>
      </fieldset>

      <div v-if="needsPush" data-testid="push-required-hint" class="py-3">
        <p class="text-sm font-medium">
          {{ t("notifications.pushRequiredTitle") }}
        </p>
        <p
          v-if="blocked"
          data-testid="push-blocked"
          class="text-xs text-ios-orange"
        >
          {{ t("notifications.pushPermissionDenied") }}
        </p>
        <template v-else>
          <p class="text-xs text-ios-secondary">
            {{ t("notifications.pushRequiredHint") }}
          </p>
          <!-- Web push is built but unlaunched, and the API answers its
               endpoints with 404 while it is switched off. The button stays
               visible, greyed and inert, rather than hidden: hiding it makes
               the product look smaller than it is, while leaving it live sends
               a subscribe request the API refuses. See
               composables/useFeatureAvailability.ts. -->
          <button
            data-testid="enable-push-button"
            type="button"
            class="btn-secondary mt-3"
            :disabled="pushUnavailable || enablingPush"
            :data-disabled="pushUnavailable ? 'true' : undefined"
            :aria-disabled="pushUnavailable ? 'true' : undefined"
            @click="enablePush"
          >
            {{
              enablingPush ? t("common.loading") : t("notifications.enablePush")
            }}
            <span v-if="pushUnavailable" class="text-xs">
              {{ t("notifications.pushUnavailable") }}
            </span>
          </button>
        </template>
      </div>
    </div>

    <p
      v-if="statusMessage"
      data-testid="notification-settings-status"
      role="status"
      class="mt-2 text-sm"
      :class="statusIsError ? 'text-ios-red' : 'text-ios-secondary'"
    >
      {{ statusMessage }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { parseUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { CUSTOMER_CONSENT_VERSIONS } from "@makanmasak/shared-types";
import { customerIdentityApi } from "@/services/customerIdentityApi";
import type { CustomerNotificationPreferences } from "@/services/customerIdentityApi";
import customerPushService from "@/utils/push-notifications";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import { useI18n } from "@/composables/useI18n";

/**
 * Marketing push preferences (#335).
 *
 * Two records back one switch, and both are required before anything is sent:
 * the `marketing` consent row is the legal ledger of what the diner agreed to,
 * and `customer_notification_preferences.marketing_enabled` is the switch the
 * broadcast fan-out reads. The toggle therefore writes both, and reads as "on"
 * only when both say so — a preference left enabled while consent was withdrawn
 * must not look like an opt-in.
 *
 * Deliberately not wired to `PATCH /customer/preferences`. That older row's
 * `marketing_opt_in` / `promo_from_favorites_opt_in` flags have never had a
 * reader, so writing them would report success while changing nothing about who
 * receives a broadcast.
 */

const { t } = useI18n();
const { isDisabled } = useFeatureAvailability();

const preferences = ref<CustomerNotificationPreferences>({
  marketingEnabled: true,
  followedOnly: true,
  quietHoursStartMin: null,
  quietHoursEndMin: null,
  updatedAt: null,
});
const marketingConsented = ref(false);
const quietStart = ref("");
const quietEnd = ref("");
const saving = ref(false);
const enablingPush = ref(false);
const quietHoursError = ref(false);
const statusMessage = ref("");
const statusIsError = ref(false);
/** `null` until asked; never asked while web push is unlaunched. */
const pushSubscribed = ref<boolean | null>(null);

const pushUnavailable = computed(() => isDisabled("customerWebPush"));
/** Once refused, only the browser's own site settings can change the answer. */
const blocked = ref(
  typeof Notification !== "undefined" && Notification.permission === "denied",
);

const marketingOn = computed(
  () => marketingConsented.value && preferences.value.marketingEnabled,
);

const needsPush = computed(
  () => pushUnavailable.value || pushSubscribed.value === false,
);

/** Minutes from midnight <-> the "HH:MM" an `input[type=time]` speaks. */
const toTimeInput = (minutes: number | null): string => {
  if (minutes === null) return "";
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return `${hh}:${mm}`;
};

const toMinutes = (value: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Number.isFinite(minutes) ? minutes : null;
};

const applyPreferences = (next: CustomerNotificationPreferences) => {
  preferences.value = next;
  quietStart.value = toTimeInput(next.quietHoursStartMin);
  quietEnd.value = toTimeInput(next.quietHoursEndMin);
};

const reportSaved = () => {
  statusIsError.value = false;
  statusMessage.value = t("notifications.saved");
};

/**
 * Only `QUIET_HOURS_INCOMPLETE` gets a field-level message; it is the one
 * failure the diner can fix in place. Everything else is a generic retry notice,
 * and the server's own prose is never rendered.
 */
const reportFailure = (error: unknown) => {
  const { code } = parseUserFacingError(error);
  if (code === "QUIET_HOURS_INCOMPLETE") {
    quietHoursError.value = true;
    statusMessage.value = "";
    return;
  }
  statusIsError.value = true;
  statusMessage.value = t("notifications.saveFailed");
};

const savePreferences = async (
  patch: Parameters<
    typeof customerIdentityApi.updateNotificationPreferences
  >[0],
): Promise<boolean> => {
  saving.value = true;
  quietHoursError.value = false;
  try {
    applyPreferences(
      await customerIdentityApi.updateNotificationPreferences(patch),
    );
    reportSaved();
    return true;
  } catch (error) {
    reportFailure(error);
    return false;
  } finally {
    saving.value = false;
  }
};

const onMarketingChange = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const granted = input.checked;
  saving.value = true;
  quietHoursError.value = false;
  try {
    // Consent first: it is the record that authorises the send, and a preference
    // enabled without it would be a switch that promises something the fan-out
    // refuses to do.
    await customerIdentityApi.grantConsent({
      consentType: "marketing",
      version: CUSTOMER_CONSENT_VERSIONS.marketing,
      granted,
      source: "settings",
    });
    marketingConsented.value = granted;
    applyPreferences(
      await customerIdentityApi.updateNotificationPreferences({
        marketingEnabled: granted,
      }),
    );
    reportSaved();
  } catch (error) {
    reportFailure(error);
    // Re-read rather than assume: the consent may have landed and the
    // preference not, and the switch has to show what the server now holds.
    await loadState().catch(() => undefined);
    // Vue does not re-patch an unchanged `:checked`, so put the switch back by hand.
    input.checked = marketingOn.value;
  } finally {
    saving.value = false;
  }
};

const onFollowedOnlyChange = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  if (!(await savePreferences({ followedOnly: input.checked }))) {
    input.checked = preferences.value.followedOnly;
  }
};

const saveQuietHours = async () => {
  await savePreferences({
    quietHoursStartMin: toMinutes(quietStart.value),
    quietHoursEndMin: toMinutes(quietEnd.value),
  });
};

const clearQuietHours = async () => {
  if (
    await savePreferences({ quietHoursStartMin: null, quietHoursEndMin: null })
  ) {
    quietStart.value = "";
    quietEnd.value = "";
  }
};

const enablePush = async () => {
  statusMessage.value = "";
  // Guarded here as well as on the button: the disabled attribute is
  // presentation, and this is what actually keeps the subscribe request --
  // which the API refuses while web push is unlaunched -- from being sent.
  if (pushUnavailable.value) {
    statusIsError.value = true;
    statusMessage.value = t("notifications.pushUnavailable");
    return;
  }
  if (enablingPush.value) return;
  enablingPush.value = true;
  try {
    const permission = await customerPushService.requestPermission();
    if (permission !== "granted") {
      blocked.value = permission === "denied";
      statusIsError.value = true;
      statusMessage.value = t("notifications.pushPermissionDenied");
      return;
    }
    const subscription = await customerPushService.subscribe();
    pushSubscribed.value = Boolean(subscription);
    statusIsError.value = !subscription;
    statusMessage.value = subscription
      ? t("notifications.pushEnabled")
      : t("notifications.pushFailed");
  } catch (error) {
    console.warn("Failed to enable push:", error);
    statusIsError.value = true;
    statusMessage.value = t("notifications.pushFailed");
  } finally {
    enablingPush.value = false;
  }
};

async function loadState(): Promise<void> {
  const [prefs, consents] = await Promise.all([
    customerIdentityApi.getNotificationPreferences(),
    customerIdentityApi.listConsents(),
  ]);
  applyPreferences(prefs);
  // GET /customer/consents returns live grants only, so the absence of a
  // marketing row is itself the answer: no consent on file.
  marketingConsented.value = (consents ?? []).some(
    (row) => row.consent_type === "marketing" && row.granted === 1,
  );
}

onMounted(async () => {
  try {
    await loadState();
  } catch (error) {
    console.warn("Failed to load notification preferences:", error);
    statusIsError.value = true;
    statusMessage.value = t("notifications.loadFailed");
  }

  // Never asked while the feature is off: the endpoint 404s, and the answer is
  // already known -- nothing can be delivered either way.
  if (pushUnavailable.value) return;
  try {
    const subscriptions = await customerIdentityApi.listPushSubscriptions();
    pushSubscribed.value = (subscriptions ?? []).length > 0;
  } catch (error) {
    console.warn("Failed to read push subscriptions:", error);
  }
});
</script>
