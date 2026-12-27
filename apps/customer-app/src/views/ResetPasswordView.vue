<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('auth.resetPasswordTitle')"
      @back="router.push('/login?mode=password')"
    />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div class="ui-panel p-4 sm:p-6">
        <!-- 連結裡沒有 token，表單再怎麼填都送不出去 -->
        <div v-if="!token">
          <p data-testid="missing-token" role="alert" class="text-sm">
            {{ t("auth.linkTokenMissing") }}
          </p>
          <router-link
            to="/forgot-password"
            class="btn-primary btn-lg mt-6 w-full"
          >
            {{ t("auth.forgotPasswordTitle") }}
          </router-link>
        </div>

        <div v-else-if="done" data-testid="success-panel" role="status">
          <p class="text-sm">{{ t("auth.resetPasswordSuccess") }}</p>
        </div>

        <form v-else class="space-y-4" @submit.prevent="handleSubmit">
          <p class="text-sm text-ios-secondary">
            {{ t("auth.resetPasswordHint") }}
          </p>

          <PasswordField
            id="newPassword"
            v-model="form.newPassword"
            :label="t('auth.newPassword')"
            testid="new-password-input"
            autocomplete="new-password"
            :placeholder="t('auth.enterNewPassword')"
            :error="errors.newPassword"
            :hint="passwordRule"
          />
          <PasswordField
            id="confirmPassword"
            v-model="form.confirmPassword"
            :label="t('auth.confirmNewPassword')"
            testid="confirm-password-input"
            autocomplete="new-password"
            :placeholder="t('auth.confirmPasswordPlaceholder')"
            :error="errors.confirmPassword"
          />

          <p
            v-if="error"
            data-testid="auth-error"
            role="alert"
            class="ui-field-error"
          >
            {{ error }}
          </p>

          <button
            type="submit"
            :disabled="isLoading"
            data-testid="submit"
            class="btn-primary btn-lg w-full"
          >
            {{
              isLoading ? t("common.loading") : t("auth.resetPasswordSubmit")
            }}
          </button>
        </form>
      </div>

      <div class="text-center">
        <router-link
          to="/login?mode=password"
          data-testid="back-to-login"
          :class="
            done
              ? 'btn-primary btn-lg w-full'
              : 'ui-link inline-flex min-h-11 items-center'
          "
        >
          {{ t("auth.backToLogin") }}
        </router-link>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import PasswordField from "@/components/PasswordField.vue";
import { customerIdentityApi } from "@/services/customerIdentityApi";
import { useI18n } from "@/composables/useI18n";

// Mirrors PASSWORD_MIN_LENGTH in apps/api/src/features/customer/routes.
const PASSWORD_MIN_LENGTH = 10;

const route = useRoute();
const router = useRouter();
const { t, tWithParams } = useI18n();

// The reset mail links to /reset-password?token=… — that query string is the
// only place the token ever exists.
const token = computed(() => {
  const raw = route.query.token;
  if (Array.isArray(raw)) return typeof raw[0] === "string" ? raw[0] : "";
  return typeof raw === "string" ? raw : "";
});

const isLoading = ref(false);
const done = ref(false);
const error = ref("");

const form = reactive({
  newPassword: "",
  confirmPassword: "",
});

const errors = reactive({
  newPassword: "",
  confirmPassword: "",
});

const passwordRule = computed(() =>
  tWithParams("validation.minLength", { min: PASSWORD_MIN_LENGTH }),
);

const validateForm = () => {
  errors.newPassword = "";
  errors.confirmPassword = "";

  let isValid = true;

  if (!form.newPassword) {
    errors.newPassword = t("auth.passwordRequired");
    isValid = false;
  } else if (form.newPassword.length < PASSWORD_MIN_LENGTH) {
    errors.newPassword = passwordRule.value;
    isValid = false;
  }

  if (form.confirmPassword !== form.newPassword) {
    errors.confirmPassword = t("auth.passwordMismatch");
    isValid = false;
  }

  return isValid;
};

const handleSubmit = async () => {
  error.value = "";
  if (!validateForm()) {
    await nextTick();
    document
      .getElementById(errors.newPassword ? "newPassword" : "confirmPassword")
      ?.focus();
    return;
  }

  isLoading.value = true;

  try {
    await customerIdentityApi.resetPassword(token.value, form.newPassword);
    done.value = true;
  } catch (err: unknown) {
    void err;
    error.value = t("messages.networkError");
  } finally {
    isLoading.value = false;
  }
};
</script>
