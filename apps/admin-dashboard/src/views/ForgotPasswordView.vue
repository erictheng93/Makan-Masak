<template>
  <AuthShell
    :title="t('pages.forgotPassword')"
    :subtitle="success ? undefined : t('auth.forgotPasswordInstruction')"
  >
    <div class="ui-panel p-4 sm:p-6">
      <div
        v-if="success"
        role="status"
        aria-labelledby="password-email-sent"
        class="space-y-2 text-center text-sm"
      >
        <h2 id="password-email-sent" class="text-base font-semibold">
          {{ t("auth.emailSent") }}
        </h2>
        <p class="text-ios-secondary">{{ t("auth.emailSentMessage") }}</p>
        <p class="break-all font-semibold">{{ form.email }}</p>
        <router-link :to="loginTo" class="btn-primary mt-2 w-full">
          {{ t("auth.backToLogin") }}
        </router-link>
      </div>

      <form v-else class="space-y-4" novalidate @submit.prevent="handleSubmit">
        <div>
          <label for="email" class="label">{{ t("auth.email") }}</label>
          <input
            id="email"
            v-model="form.email"
            type="email"
            required
            autocomplete="email"
            class="w-full"
            :aria-invalid="!!emailError"
            :aria-describedby="emailError ? 'email-error' : undefined"
            :disabled="isLoading"
          />
          <p v-if="emailError" id="email-error" class="ui-field-error">
            {{ emailError }}
          </p>
        </div>

        <p v-if="error" role="alert" class="ui-field-error">{{ error }}</p>

        <button type="submit" :disabled="isLoading" class="btn-primary w-full">
          {{ isLoading ? t("auth.sending") : t("auth.sendResetEmail") }}
        </button>
        <p class="text-center">
          <router-link :to="loginTo" class="ui-link">
            {{ t("auth.backToLogin") }}
          </router-link>
        </p>
      </form>
    </div>
  </AuthShell>
</template>

<script setup lang="ts">
import { ref, reactive } from "vue";
import { useI18n } from "@/i18n";
import AuthShell from "@/components/auth/AuthShell.vue";
import { useRoute } from "vue-router";
import { api } from "@/services/api";
import {
  getRememberedShop,
  loginPathFor,
  parseShopSlug,
} from "@/utils/loginShop";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const { t } = useI18n();
const route = useRoute();

const shop = parseShopSlug(route.query.shop) ?? getRememberedShop();
const loginTo = loginPathFor(shop);

type ForgotPasswordResponse = {
  success: boolean;
  message?: string;
  error?: { code?: string; message?: string };
};

const passwordResetCodeKeys = {
  RESET_REQUEST_THROTTLED: "auth.resetRequestThrottled",
};

const isLoading = ref(false);
const success = ref(false);
const error = ref("");
const emailError = ref("");

const form = reactive({
  email: "",
});

const validateForm = () => {
  emailError.value = "";

  if (!form.email.trim()) {
    emailError.value = t("auth.emailRequired");
    return false;
  }

  // Email format validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(form.email)) {
    emailError.value = t("auth.invalidEmail");
    return false;
  }

  return true;
};

const handleSubmit = async () => {
  error.value = "";

  if (!validateForm()) {
    return;
  }

  isLoading.value = true;

  try {
    // This auth endpoint returns a bare object (not the { success, data }
    // envelope), so use the raw axios instance whose response.data is the
    // payload type directly.
    const response = await api.instance.post<ForgotPasswordResponse>(
      "/auth/forgot-password",
      {
        identifier: form.email,
        method: "email",
        ...(shop ? { shop } : {}),
      },
      {
        validateStatus: () => true,
      },
    );
    const data = response.data;

    if (data.success) {
      // The success copy is all local (auth.emailSent / emailSentMessage).
      // data.message is the API's untranslated English, so it is not shown.
      success.value = true;
    } else {
      error.value = resolveUserFacingError(
        { response: { status: response.status, data } },
        t,
        {
          codeKeys: passwordResetCodeKeys,
          fallbackKey: "auth.sendFailed",
        },
      ).message;
    }
  } catch (err) {
    console.error("Forgot password error:", err);
    error.value = t("auth.networkError");
  } finally {
    isLoading.value = false;
  }
};
</script>
