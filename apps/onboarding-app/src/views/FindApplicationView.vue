<script setup lang="ts">
import { ref } from "vue";
import { RouterLink } from "vue-router";
import { ApiError, onboardingApi } from "@/services/api";
import { useI18n } from "@/i18n";
import { isValidEmail } from "@/utils/email";

const { t } = useI18n();
const email = ref("");
const isSending = ref(false);
const sent = ref(false);
const error = ref("");

async function submit() {
  error.value = "";
  if (!isValidEmail(email.value)) {
    error.value = t("findApplication.invalidEmail");
    return;
  }
  isSending.value = true;
  try {
    await onboardingApi.requestStatusLink(email.value.trim());
    // The same confirmation whether or not the email applied: the server
    // does not say, and the page must not guess.
    sent.value = true;
  } catch (caught) {
    error.value =
      caught instanceof ApiError && caught.code === "RATE_LIMITED"
        ? t("apply.submitErrors.rateLimited")
        : t("findApplication.failed");
  } finally {
    isSending.value = false;
  }
}
</script>

<template>
  <div
    class="ui-page mx-auto max-w-md"
    data-testid="onboarding-find-application"
  >
    <header class="ui-page-heading">
      <h1>{{ t("findApplication.title") }}</h1>
      <p>{{ t("findApplication.subtitle") }}</p>
    </header>

    <p
      v-if="sent"
      class="ui-panel p-4 text-sm sm:p-6"
      role="status"
      data-testid="find-application-sent"
    >
      {{ t("findApplication.sent") }}
    </p>

    <form
      v-else
      class="ui-panel space-y-4 p-4 sm:p-6"
      novalidate
      @submit.prevent="submit"
    >
      <div>
        <label for="find-application-email" class="label">
          {{ t("findApplication.emailLabel") }}
        </label>
        <input
          id="find-application-email"
          v-model="email"
          type="email"
          autocomplete="email"
          class="input"
          data-testid="find-application-email"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="error ? 'find-application-error' : undefined"
        />
        <p
          v-if="error"
          id="find-application-error"
          class="ui-field-error"
          role="alert"
        >
          {{ error }}
        </p>
      </div>
      <button
        type="submit"
        class="btn-primary w-full"
        :disabled="isSending"
        data-testid="find-application-submit"
      >
        {{
          isSending
            ? t("findApplication.submitting")
            : t("findApplication.submit")
        }}
      </button>
    </form>

    <RouterLink
      to="/"
      class="ui-link inline-flex min-h-11 items-center self-center"
    >
      {{ t("findApplication.backHome") }}
    </RouterLink>
  </div>
</template>
