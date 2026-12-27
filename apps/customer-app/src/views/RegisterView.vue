<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('auth.memberRegister')" @back="router.push('/login')" />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div class="ui-panel p-4 sm:p-6">
        <!-- 驗證信已寄出 -->
        <div
          v-if="outcome === 'email_sent'"
          data-testid="email-sent-panel"
          role="status"
        >
          <h2 class="text-base font-semibold">
            {{ t("auth.verificationEmailSentTitle") }}
          </h2>
          <p class="mt-1 text-sm text-ios-secondary">
            {{
              tWithParams("auth.verificationEmailSentDesc", {
                identifier: submittedIdentifier,
              })
            }}
          </p>
          <router-link
            to="/login?mode=password"
            class="btn-primary btn-lg mt-6 w-full"
          >
            {{ t("auth.goToLogin") }}
          </router-link>
        </div>

        <!-- 帳號建好了，但驗證信寄不出去（502 VERIFICATION_EMAIL_FAILED） -->
        <div
          v-else-if="outcome === 'email_failed'"
          data-testid="email-failed-panel"
        >
          <h2 class="text-base font-semibold">
            {{ t("auth.verificationEmailFailedTitle") }}
          </h2>
          <p class="mt-1 text-sm text-ios-secondary">
            {{ t("auth.verificationEmailFailedDesc") }}
          </p>
          <p
            v-if="resendNotice"
            data-testid="resend-notice"
            role="status"
            class="mt-3 text-sm"
            :class="resendFailed ? 'text-ios-red' : 'text-ios-green'"
          >
            {{ resendNotice }}
          </p>
          <button
            type="button"
            data-testid="resend-verification"
            :disabled="isResending"
            class="btn-primary btn-lg mt-6 w-full"
            @click="handleResend"
          >
            {{
              isResending
                ? t("auth.resendVerificationSending")
                : t("auth.resendVerification")
            }}
          </button>
        </div>

        <!-- 註冊表單 -->
        <form v-else class="space-y-4" @submit.prevent="handleSubmit">
          <div>
            <label for="identifier" class="label">
              {{ t(smsEnabled ? "auth.identifier" : "auth.email") }}
            </label>
            <input
              id="identifier"
              v-model="form.identifier"
              :aria-invalid="!!errors.identifier"
              :aria-describedby="
                errors.identifier ? 'identifier-error' : undefined
              "
              :type="smsEnabled ? 'text' : 'email'"
              required
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              data-testid="identifier-input"
              class="w-full"
              :placeholder="
                t(
                  smsEnabled
                    ? 'auth.identifierPlaceholder'
                    : 'auth.emailPlaceholderForgot',
                )
              "
            />
            <p
              v-if="errors.identifier"
              id="identifier-error"
              role="alert"
              class="ui-field-error"
            >
              {{ errors.identifier }}
            </p>
          </div>

          <div>
            <label for="displayName" class="label">
              {{ t("auth.displayName") }}
            </label>
            <input
              id="displayName"
              v-model="form.displayName"
              :aria-invalid="!!errors.displayName"
              :aria-describedby="
                errors.displayName ? 'displayName-error' : undefined
              "
              type="text"
              required
              autocomplete="name"
              data-testid="display-name-input"
              class="w-full"
              :placeholder="t('auth.displayNamePlaceholder')"
            />
            <p
              v-if="errors.displayName"
              id="displayName-error"
              role="alert"
              class="ui-field-error"
            >
              {{ errors.displayName }}
            </p>
          </div>

          <PasswordField
            id="password"
            v-model="form.password"
            :label="t('auth.password')"
            testid="password-input"
            autocomplete="new-password"
            :placeholder="t('auth.passwordPlaceholder')"
            :error="errors.password"
            :hint="passwordRule"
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
            {{ isLoading ? t("auth.registering") : t("auth.register") }}
          </button>
        </form>
      </div>

      <div v-if="outcome === 'form'" class="space-y-3 text-center">
        <p class="text-sm text-ios-secondary">
          {{ t("auth.hasAccount") }}
          <router-link
            to="/login"
            data-testid="login-link"
            class="ui-link inline-flex min-h-11 items-center"
          >
            {{ t("auth.loginNow") }}
          </router-link>
        </p>
        <router-link to="/menu" class="btn-secondary w-full">
          {{ t("auth.guestBrowse") }}
        </router-link>
        <p class="text-xs text-ios-secondary">
          {{ tWithParams("footer.copyright", { year: currentYear }) }}
        </p>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { smsEnabled } from "@/utils/sms";
import { ref, reactive, computed, nextTick, onMounted } from "vue";
import { useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import PasswordField from "@/components/PasswordField.vue";
import { useAuthStore } from "@/stores/auth";
import { customerIdentityApi } from "@/services/customerIdentityApi";
import { useI18n } from "@/composables/useI18n";

// Mirrors PASSWORD_MIN_LENGTH in apps/api/src/features/customer/routes.
const PASSWORD_MIN_LENGTH = 10;

const router = useRouter();
const authStore = useAuthStore();
const { t, tWithParams } = useI18n();
// The year was hard-coded alongside the English notice; both were the same bug.
const currentYear = new Date().getFullYear();

const outcome = ref<"form" | "email_sent" | "email_failed">("form");
const isLoading = ref(false);
const isResending = ref(false);
const error = ref("");
const resendNotice = ref("");
const resendFailed = ref(false);
const submittedIdentifier = ref("");

const form = reactive({
  identifier: "",
  password: "",
  displayName: "",
});

const errors = reactive({
  identifier: "",
  password: "",
  displayName: "",
});

const passwordRule = computed(() =>
  tWithParams("validation.minLength", { min: PASSWORD_MIN_LENGTH }),
);

const validateForm = () => {
  errors.identifier = "";
  errors.password = "";
  errors.displayName = "";

  let isValid = true;

  if (!form.identifier.trim()) {
    errors.identifier = t("auth.identifierRequired");
    isValid = false;
  }

  if (!form.displayName.trim()) {
    errors.displayName = t("auth.displayNameRequired");
    isValid = false;
  }

  if (!form.password) {
    errors.password = t("auth.passwordRequired");
    isValid = false;
  } else if (form.password.length < PASSWORD_MIN_LENGTH) {
    errors.password = passwordRule.value;
    isValid = false;
  }

  return isValid;
};

const handleSubmit = async () => {
  if (!validateForm()) {
    await nextTick();
    const first = (["identifier", "displayName", "password"] as const).find(
      (key) => errors[key],
    );
    document.getElementById(first ?? "")?.focus();
    return;
  }

  isLoading.value = true;
  error.value = "";
  const identifier = form.identifier.trim();

  try {
    const result = await authStore.register({
      identifier,
      password: form.password,
      displayName: form.displayName.trim(),
    });

    if (!result.success) {
      // The account was created; only its verification email failed to leave.
      // Re-registering would just hit IDENTITY_EXISTS, so the only way forward
      // is a resend — say so instead of showing a bare error.
      if (result.code === "VERIFICATION_EMAIL_FAILED") {
        submittedIdentifier.value = identifier;
        outcome.value = "email_failed";
        return;
      }

      error.value = result.error || t("auth.registerFailed");
      return;
    }

    submittedIdentifier.value = identifier;

    if (result.data.verificationMethod === "phone") {
      // Registration already sent the code; go straight to entering it.
      router.push({
        path: "/login",
        query: { phone: identifier, otpSent: "1" },
      });
      return;
    }

    outcome.value = "email_sent";
  } catch {
    error.value = t("auth.registerError");
  } finally {
    isLoading.value = false;
  }
};

const handleResend = async () => {
  isResending.value = true;
  resendNotice.value = "";

  try {
    await customerIdentityApi.resendVerification(submittedIdentifier.value);
    resendFailed.value = false;
    resendNotice.value = t("auth.resendVerificationSent");
  } catch {
    resendFailed.value = true;
    resendNotice.value = t("auth.resendVerificationFailed");
  } finally {
    isResending.value = false;
  }
};

// 如果已登入，自動跳轉
onMounted(async () => {
  if (authStore.isAuthenticated) {
    const isValid = await authStore.checkAuth();
    if (isValid) {
      router.push("/orders");
    }
  }
});
</script>
