<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import { useI18n } from "@/i18n";
import { authApi } from "@/services/api";
import { saveManagementSession } from "@/services/auth";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

const apiToken = ref("");
const loading = ref(false);
const errorMessage = ref("");

const redirectTarget = computed(() => {
  const redirect = route.query.redirect;
  return typeof redirect === "string" &&
    redirect.startsWith("/") &&
    !redirect.startsWith("//")
    ? redirect
    : "/";
});

async function submit() {
  const token = apiToken.value.trim();
  if (!token) {
    errorMessage.value = t("login.tokenRequired");
    return;
  }

  loading.value = true;
  errorMessage.value = "";
  try {
    const session = await authApi.exchange(token);
    saveManagementSession({
      token: session.token,
      expiresAt: session.expiresAt,
    });
    await router.replace(redirectTarget.value);
  } catch {
    errorMessage.value = t("login.failed");
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <main class="flex min-h-screen items-center justify-center px-4 py-12">
    <section class="ui-panel w-full max-w-md p-6 sm:p-8">
      <BrandMark class="h-10 w-10" />
      <h1 class="mt-4 text-2xl font-bold">{{ t("login.title") }}</h1>
      <p class="mt-2 text-sm text-ios-secondary">{{ t("login.hint") }}</p>

      <form class="mt-6 space-y-4" @submit.prevent="submit">
        <div>
          <label for="api-token" class="label">{{ t("login.token") }}</label>
          <textarea
            id="api-token"
            v-model="apiToken"
            class="input min-h-28 resize-y font-mono"
            :aria-invalid="errorMessage ? 'true' : undefined"
            :aria-describedby="errorMessage ? 'portal-login-error' : undefined"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            required
          />
          <p
            v-if="errorMessage"
            id="portal-login-error"
            class="ui-field-error"
            role="alert"
          >
            {{ errorMessage }}
          </p>
        </div>

        <button type="submit" class="btn-primary w-full" :disabled="loading">
          {{ loading ? t("login.submitting") : t("login.submit") }}
        </button>
      </form>
    </section>
  </main>
</template>
