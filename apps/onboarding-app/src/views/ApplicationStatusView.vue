<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import {
  ArrowPathIcon,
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

const statusIcon = computed(() =>
  isLoading.value
    ? "loading"
    : error.value
      ? "error"
      : ["approved", "completed"].includes(application.value?.status || "")
        ? "success"
        : application.value?.status === "rejected"
          ? "rejected"
          : "clock",
);
const applicationId = computed(() => String(route.params.applicationId || ""));
const applicationSecret = computed(() =>
  getApplicationSecretFromHash(route.hash),
);
const statusLabel = computed(() => {
  const status = application.value?.status || "submitted";
  return t(`status.labels.${status}`);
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

watch([applicationId, applicationSecret], refresh, { immediate: true });
</script>

<template>
  <div
    class="onboarding-page ui-page mx-auto max-w-2xl"
    data-testid="onboarding-application-status"
  >
    <div class="card text-center">
      <div
        :data-status-icon="statusIcon"
        class="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full"
        :class="
          statusIcon === 'success'
            ? 'bg-green-100'
            : statusIcon === 'error' || statusIcon === 'rejected'
              ? 'bg-red-100'
              : 'bg-primary-100'
        "
      >
        <component
          :is="
            statusIcon === 'loading'
              ? ArrowPathIcon
              : statusIcon === 'error'
                ? ExclamationTriangleIcon
                : statusIcon === 'success'
                  ? CheckCircleIcon
                  : statusIcon === 'rejected'
                    ? XCircleIcon
                    : ClockIcon
          "
          class="h-10 w-10"
          :class="
            statusIcon === 'success'
              ? 'text-green-700'
              : statusIcon === 'error' || statusIcon === 'rejected'
                ? 'text-red-700'
                : 'text-primary-700'
          "
          aria-hidden="true"
        />
      </div>
      <h1 class="mb-2 text-2xl font-bold text-gray-900">
        {{ t("status.title") }}
      </h1>
      <p class="mb-8 text-gray-600">{{ t("status.subtitle") }}</p>

      <div v-if="isLoading" role="status" class="py-8 text-sm text-gray-500">
        {{ t("status.loading") }}
      </div>

      <div
        v-else-if="error"
        class="rounded-lg border border-red-200 bg-red-50 p-4 text-left text-sm text-red-700"
        role="alert"
      >
        {{ error }}
        <RouterLink
          v-if="linkBroken"
          to="/find-application"
          class="mt-2 block font-medium text-primary-700 underline"
          data-testid="status-find-application"
        >
          {{ t("findApplication.linkLabel") }}
        </RouterLink>
      </div>

      <template v-else-if="application">
        <dl
          role="status"
          class="mb-8 space-y-4 rounded-lg bg-gray-50 p-6 text-left text-sm"
        >
          <div class="flex justify-between gap-4">
            <dt class="text-gray-500">{{ t("status.businessName") }}</dt>
            <dd class="font-medium text-gray-900">
              {{ application.businessName }}
            </dd>
          </div>
          <div class="flex justify-between gap-4">
            <dt class="text-gray-500">{{ t("status.currentStatus") }}</dt>
            <dd class="font-medium text-primary-800">{{ statusLabel }}</dd>
          </div>
          <div
            v-if="
              application.status === 'rejected' && application.rejectionReason
            "
            class="space-y-1"
          >
            <dt class="text-gray-500">{{ t("status.rejectionReason") }}</dt>
            <dd class="text-gray-900">{{ application.rejectionReason }}</dd>
          </div>
        </dl>

        <p
          v-if="application.status === 'completed'"
          class="mb-6 text-left text-sm text-gray-700"
          data-testid="onboarding-status-completed-hint"
        >
          {{ t("status.completedHint") }}
        </p>

        <p class="mb-6 text-sm text-gray-500">{{ t("status.lastUpdated") }}</p>
      </template>

      <div class="flex flex-col justify-center gap-4 sm:flex-row">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="isLoading"
          @click="refresh"
        >
          <ArrowPathIcon
            class="mr-2 h-4 w-4"
            :class="{ 'animate-spin': isLoading }"
          />
          {{ t("status.refresh") }}
        </button>
        <button type="button" class="btn btn-primary" @click="router.push('/')">
          {{ t("status.backHome") }}
        </button>
      </div>
    </div>
  </div>
</template>
