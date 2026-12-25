<template>
  <AppDialog
    :open="open"
    :title="t('billing.trialExpiredTitle')"
    size="sm"
    data-testid="trial-expired-modal"
    @close="acknowledge"
  >
    <p class="text-sm leading-6 text-ios-secondary">
      {{ t("billing.trialExpiredBanner") }}
    </p>
    <a
      :href="plansGuideUrl(locale, 'trial')"
      target="_blank"
      rel="noopener noreferrer"
      class="ui-link mt-3 inline-block"
      data-testid="trial-expired-modal-guide"
    >
      {{ t("billing.plans.guide") }}
    </a>
    <template #footer>
      <button
        type="button"
        autofocus
        class="btn-secondary"
        data-testid="trial-expired-modal-continue"
        @click="acknowledge"
      >
        {{ t("billing.trialExpiredContinue") }}
      </button>
      <router-link
        :to="{ name: 'Billing', hash: '#plans' }"
        class="btn-primary"
        data-testid="trial-expired-modal-action"
        @click="acknowledge"
      >
        {{ t("billing.trialExpiredAction") }}
      </router-link>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useModuleAccess } from "@makanmasak/shared/composables/useModuleAccess";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { UserRole } from "@/types";
import { plansGuideUrl } from "@/utils/guideLinks";

// Shown once per login: auth.ts clears this key on logout, so signing in again
// (even in the same tab) brings the notice back, while a reload does not.
const SEEN_KEY = "trial_expired_modal_seen";

const { t, locale } = useI18n();
const authStore = useAuthStore();
const { isTrialExpired } = useModuleAccess();
const open = ref(false);

function alreadySeen() {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function acknowledge() {
  open.value = false;
  try {
    sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Without storage the modal may reappear on reload; harmless.
  }
}

// The plan arrives after the page, so watch instead of deciding once.
watch(
  [isTrialExpired, () => authStore.user?.role],
  ([expired, role]) => {
    open.value = expired && role === UserRole.OWNER && !alreadySeen();
  },
  { immediate: true },
);
</script>
