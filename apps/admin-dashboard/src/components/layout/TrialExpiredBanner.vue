<template>
  <div
    v-if="visible"
    class="mx-4 mt-2 sm:mx-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-ios-orange-soft px-5 py-3 text-sm text-ios-orange-deep"
    data-testid="trial-expired-banner"
  >
    <span class="min-w-0 flex-1 basis-72">
      {{ t("billing.trialExpiredBanner") }}
    </span>
    <div class="ml-auto flex shrink-0 items-center gap-2">
      <a
        :href="plansGuideUrl(locale, 'trial')"
        target="_blank"
        rel="noopener noreferrer"
        class="font-medium underline"
        data-testid="trial-expired-banner-guide"
      >
        {{ t("billing.plans.guide") }}
      </a>
      <router-link
        :to="{ name: 'Billing', hash: '#plans' }"
        class="btn-primary"
      >
        {{ t("billing.trialExpiredAction") }}
      </router-link>
      <button
        type="button"
        class="btn-ghost btn-icon"
        :aria-label="t('common.close')"
        @click="dismissed = true"
      >
        <X class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { X } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useModuleAccess } from "@makanmasak/shared/composables/useModuleAccess";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { UserRole } from "@/types";
import { plansGuideUrl } from "@/utils/guideLinks";

const { t, locale } = useI18n();
const authStore = useAuthStore();
const { isTrialExpired } = useModuleAccess();

// Nag-only: dismissing lasts until the next page load, like WinRAR's dialog.
const dismissed = ref(false);
const visible = computed(
  () =>
    isTrialExpired.value &&
    !dismissed.value &&
    authStore.user?.role === UserRole.OWNER,
);
</script>
