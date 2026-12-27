<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import {
  ArrowPathIcon,
  CheckIcon,
  CheckCircleIcon,
  ClockIcon,
  XCircleIcon,
  ExclamationTriangleIcon,
} from "@heroicons/vue/24/outline";
import {
  ApiError,
  onboardingApi,
  type ApplicationDetails,
} from "@/services/api";
import { useI18n } from "@/i18n";
import { getApplicationSecretFromHash } from "@/utils/application-status";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const application = ref<ApplicationDetails | null>(null);
const error = ref<string | null>(null);
// A missing or rejected link can be replaced by email; an outage cannot.
const linkBroken = ref(false);
const isLoading = ref(false);

const outcome = computed(() => {
  const status = application.value?.status || "";
  if (["approved", "completed"].includes(status)) return "success";
  return status === "rejected" ? "rejected" : "clock";
});
const applicationId = computed(() => String(route.params.applicationId || ""));
const applicationSecret = computed(() =>
  getApplicationSecretFromHash(route.hash),
);
const statusLabel = computed(() => {
  const status = application.value?.status || "submitted";
  return t(`status.labels.${status}`);
});

const STATUS_ICONS = {
  success: CheckCircleIcon,
  rejected: XCircleIcon,
  clock: ClockIcon,
} as const;
const BADGES = {
  success: "badge-success",
  rejected: "badge-danger",
  clock: "badge-warning",
} as const;

// 已送出 → 平台審核 → 開通帳號；`current` 之前的步驟算完成
const STEPS = ["submitted", "review", "activation"] as const;
const current = computed(() => {
  const status = application.value?.status;
  if (status === "completed") return STEPS.length;
  return status === "approved" || status === "provisioning" ? 2 : 1;
});

let requestId = 0;
async function refresh() {
  const id = ++requestId;
  linkBroken.value = false;
  if (!applicationId.value || !applicationSecret.value) {
    isLoading.value = false;
    error.value = t("status.error.missingLink");
    linkBroken.value = true;
    return;
  }

  isLoading.value = true;
  error.value = null;
  try {
    const result = await onboardingApi.getApplication(
      applicationId.value,
      applicationSecret.value,
    );
    if (id === requestId) application.value = result;
  } catch (caught) {
    if (id !== requestId) return;
    // A wrong id and a wrong secret both mean the link itself is bad; a
    // link replaced by a newer email reads the same way.
    linkBroken.value =
      caught instanceof ApiError &&
      ["APPLICATION_SECRET_REQUIRED", "NOT_FOUND"].includes(caught.code);
    error.value = linkBroken.value
      ? t("status.error.invalidLink")
      : t("status.error.unavailable");
  } finally {
    if (id === requestId) isLoading.value = false;
  }
}

watch(
  [applicationId, applicationSecret],
  () => {
    // 換了連結就不能留著上一筆資料
    application.value = null;
    refresh();
  },
  { immediate: true },
);
</script>

<template>
  <div
    class="ui-page mx-auto max-w-2xl"
    data-testid="onboarding-application-status"
  >
    <header class="ui-page-heading">
      <h1>{{ t("status.title") }}</h1>
      <p>{{ t("status.subtitle") }}</p>
    </header>

    <div
      v-if="isLoading && !application"
      data-status-icon="loading"
      role="status"
      class="space-y-3"
    >
      <span class="sr-only">{{ t("status.loading") }}</span>
      <div class="ui-skeleton h-24" />
      <div class="ui-skeleton h-32" />
    </div>

    <div
      v-else-if="error"
      data-status-icon="error"
      class="ui-panel p-4 sm:p-6"
      role="alert"
    >
      <p class="flex items-start gap-2 text-sm">
        <ExclamationTriangleIcon
          class="h-5 w-5 shrink-0 text-ios-red"
          aria-hidden="true"
        />
        {{ error }}
      </p>
      <RouterLink
        v-if="linkBroken"
        to="/find-application"
        class="ui-link mt-2 inline-flex min-h-11 items-center"
        data-testid="status-find-application"
      >
        {{ t("findApplication.linkLabel") }}
      </RouterLink>
    </div>

    <template v-else-if="application">
      <section class="ui-panel">
        <dl role="status" class="divide-y divide-ios-separator text-sm">
          <div class="flex justify-between gap-4 px-4 py-3 sm:px-6">
            <dt class="shrink-0 text-ios-secondary">
              {{ t("status.businessName") }}
            </dt>
            <dd class="min-w-0 text-end font-medium [overflow-wrap:anywhere]">
              {{ application.businessName }}
            </dd>
          </div>
          <div
            class="flex items-center justify-between gap-4 px-4 py-3 sm:px-6"
          >
            <dt class="text-ios-secondary">{{ t("status.currentStatus") }}</dt>
            <dd
              class="badge"
              :class="BADGES[outcome]"
              :data-status-icon="outcome"
            >
              <component
                :is="STATUS_ICONS[outcome]"
                class="h-4 w-4"
                aria-hidden="true"
              />
              {{ statusLabel }}
            </dd>
          </div>
          <div
            v-if="
              application.status === 'rejected' && application.rejectionReason
            "
            class="space-y-1 px-4 py-3 sm:px-6"
          >
            <dt class="text-ios-secondary">
              {{ t("status.rejectionReason") }}
            </dt>
            <dd>{{ application.rejectionReason }}</dd>
          </div>
        </dl>
      </section>

      <ol
        v-if="application.status !== 'rejected'"
        class="ui-panel divide-y divide-ios-separator text-sm"
      >
        <li
          v-for="(step, index) in STEPS"
          :key="step"
          class="flex items-center gap-3 px-4 py-3 sm:px-6"
          :class="index > current && 'text-ios-secondary'"
          :aria-current="index === current ? 'step' : undefined"
        >
          <CheckIcon
            v-if="index < current"
            class="h-5 w-5 shrink-0 text-ios-green"
            aria-hidden="true"
          />
          <span v-else class="w-5 shrink-0 text-center tabular-nums">
            {{ index + 1 }}
          </span>
          <span :class="index === current && 'font-semibold'">
            {{ t(`status.steps.${step}`) }}
          </span>
        </li>
      </ol>

      <p
        v-if="application.status === 'completed'"
        class="text-sm"
        data-testid="onboarding-status-completed-hint"
      >
        {{ t("status.completedHint") }}
      </p>

      <p class="text-xs text-ios-secondary">{{ t("status.lastUpdated") }}</p>
    </template>

    <div class="flex flex-col gap-3 sm:flex-row">
      <button
        type="button"
        class="btn-secondary"
        :disabled="isLoading"
        @click="refresh"
      >
        <ArrowPathIcon
          class="h-4 w-4"
          :class="{ 'animate-spin': isLoading }"
          aria-hidden="true"
        />
        {{ t("status.refresh") }}
      </button>
      <button type="button" class="btn-primary" @click="router.push('/')">
        {{ t("status.backHome") }}
      </button>
    </div>
  </div>
</template>
