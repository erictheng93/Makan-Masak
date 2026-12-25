<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('auth.verifyEmailTitle')"
      @back="router.push('/login?mode=password')"
    />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div class="ui-panel p-4 sm:p-6" role="status" aria-live="polite">
        <div v-if="state === 'pending'" data-testid="pending-panel">
          <p class="text-sm text-ios-secondary">
            {{ t("auth.verifyEmailPending") }}
          </p>
          <div class="ui-skeleton mt-4 h-11 w-full" aria-hidden="true" />
        </div>

        <div v-else-if="state === 'verified'" data-testid="verified-panel">
          <p class="text-sm">{{ t("auth.verifyEmailSuccess") }}</p>
        </div>

        <div v-else data-testid="failed-panel" role="alert">
          <p class="text-sm text-ios-red">{{ error }}</p>
        </div>

        <router-link
          v-if="state !== 'pending'"
          to="/login?mode=password"
          data-testid="go-to-login"
          class="btn-primary btn-lg mt-6 w-full"
        >
          {{ t("auth.goToLogin") }}
        </router-link>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import { customerIdentityApi } from "@/services/customerIdentityApi";
import { useI18n } from "@/composables/useI18n";

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

const state = ref<"pending" | "verified" | "failed">("pending");
const error = ref("");

// The verification mail links to /verify-email?token=… — that query string is
// the only place the token ever exists.
const readToken = (): string => {
  const raw = route.query.token;
  if (Array.isArray(raw)) return typeof raw[0] === "string" ? raw[0] : "";
  return typeof raw === "string" ? raw : "";
};

onMounted(async () => {
  const token = readToken();

  if (!token) {
    error.value = t("auth.linkTokenMissing");
    state.value = "failed";
    return;
  }

  try {
    await customerIdentityApi.verifyEmail(token);
    state.value = "verified";
  } catch (err: unknown) {
    void err;
    error.value = t("messages.networkError");
    state.value = "failed";
  }
});
</script>
