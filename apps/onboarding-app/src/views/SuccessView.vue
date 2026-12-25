<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { useOnboardingStore } from "@/stores/onboarding";
import { DocumentDuplicateIcon } from "@heroicons/vue/24/outline";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import {
  getApplicationSecretFromHash,
  getApplicationStatusPath,
} from "@/utils/application-status";

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const toast = useToast();
const store = useOnboardingStore();
const statusPath = computed(() => {
  const secret = getApplicationSecretFromHash(route.hash);
  return store.applicationId && secret
    ? getApplicationStatusPath(store.applicationId, secret)
    : null;
});
const statusUrl = computed(() =>
  statusPath.value ? `${window.location.origin}${statusPath.value}` : null,
);

// Redirect if no submitted application data
onMounted(() => {
  if (!store.application) {
    router.push("/apply");
  }
});

const copied = ref(false);
const copyToClipboard = async (text: string) => {
  await navigator.clipboard.writeText(text);
  copied.value = true;
  toast.success(t("common.toast.copiedToClipboard"));
};

const planLabels = computed<Record<string, string>>(() => ({
  trial: t("plans.trial"),
  standard: t("plans.standard"),
  professional: t("plans.professional"),
  enterprise: t("plans.enterprise"),
}));

const getPlanLabel = (planId: string) => {
  return planLabels.value[planId] || planLabels.value.trial;
};

const handleStartNew = () => {
  store.reset();
  router.push("/");
};
</script>

<template>
  <div class="ui-page mx-auto max-w-2xl" data-testid="onboarding-success">
    <header class="ui-page-heading">
      <h1>{{ t("success.title") }}</h1>
      <p>
        <span class="block">{{ t("success.subtitleLine1") }}</span>
        <span class="block">{{ t("success.subtitleLine2") }}</span>
      </p>
    </header>

    <section class="ui-panel">
      <div v-if="store.applicationId" class="p-4 sm:px-6">
        <p class="text-xs text-ios-secondary">
          {{ t("success.summary.applicationId") }}
        </p>
        <div class="flex items-center justify-between gap-3">
          <p
            class="min-w-0 font-mono text-xl font-semibold [overflow-wrap:anywhere]"
          >
            {{ store.applicationId }}
          </p>
          <button
            type="button"
            class="btn-ghost btn-icon"
            :aria-label="t('success.summary.copyApplicationId')"
            @click="copyToClipboard(store.applicationId!)"
          >
            <DocumentDuplicateIcon class="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <dl
        class="divide-y divide-ios-separator text-sm"
        :class="store.applicationId && 'border-t border-ios-separator'"
      >
        <div
          v-for="[key, value] in [
            ['businessName', store.application?.businessName || '-'],
            ['contactEmail', store.application?.contactEmail || '-'],
            ['plan', getPlanLabel(store.application?.planId || 'trial')],
          ]"
          :key="key"
          class="flex justify-between gap-4 px-4 py-3 sm:px-6"
        >
          <dt class="shrink-0 text-ios-secondary">
            {{ t(`success.summary.${key}`) }}
          </dt>
          <dd class="min-w-0 text-end [overflow-wrap:anywhere]">{{ value }}</dd>
        </div>
        <div class="flex justify-between gap-4 px-4 py-3 sm:px-6">
          <dt class="text-ios-secondary">{{ t("success.summary.status") }}</dt>
          <dd>
            <span class="badge badge-warning">
              {{ t("success.summary.pendingReview") }}
            </span>
          </dd>
        </div>
      </dl>
    </section>

    <section class="ui-panel p-4 sm:p-6">
      <h2 class="text-base font-semibold">
        {{ t("success.nextSteps.title") }}
      </h2>
      <ol class="mt-3 list-decimal space-y-3 pl-5 text-sm">
        <li v-for="step in ['deploy', 'email']" :key="step">
          <p class="font-medium">
            {{ t(`success.nextSteps.${step}.title`) }}
          </p>
          <p class="text-ios-secondary">
            {{ t(`success.nextSteps.${step}.description`) }}
          </p>
        </li>
      </ol>
    </section>

    <!-- Dev/CI only: with email on, the link exists only in the inbox. -->
    <p
      v-if="!statusUrl"
      class="text-sm"
      data-testid="onboarding-status-link-emailed"
    >
      {{ t("success.statusLink.emailed") }}
      <RouterLink
        to="/find-application"
        class="ui-link inline-flex min-h-11 items-center"
      >
        {{ t("findApplication.linkLabel") }}
      </RouterLink>
    </p>
    <section
      v-if="statusUrl"
      class="ui-panel p-4 sm:p-6"
      data-testid="onboarding-status-link"
    >
      <p class="text-sm font-medium">
        {{ t("success.statusLink.savePrompt") }}
      </p>
      <p class="mt-2 break-all font-mono text-xs text-ios-secondary">
        {{ statusUrl }}
      </p>
      <button
        type="button"
        class="btn-secondary mt-3"
        data-testid="copy-onboarding-status-link"
        @click="copyToClipboard(statusUrl)"
      >
        <DocumentDuplicateIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("success.statusLink.copy") }}
      </button>
    </section>

    <p v-if="copied" role="status" class="sr-only">
      {{ t("common.toast.copiedToClipboard") }}
    </p>

    <div class="flex flex-col gap-3 sm:flex-row">
      <a v-if="statusPath" :href="statusPath" class="btn-primary">
        {{ t("success.button.viewStatus") }}
      </a>
      <button type="button" class="btn-secondary" @click="handleStartNew">
        {{ t("success.button.backHome") }}
      </button>
    </div>

    <p class="text-sm text-ios-secondary">
      {{ t("success.contact.prompt") }}
      <a href="mailto:support@makanmasak.com" class="ui-link">
        support@makanmasak.com
      </a>
    </p>
  </div>
</template>
