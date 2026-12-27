<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('auth.memberLogin')" @back="router.push('/')" />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div class="ui-panel space-y-5 p-4 sm:p-6">
        <div v-if="smsEnabled" class="ui-tabs !w-full [&>*]:flex-1">
          <button
            v-for="option in modeOptions"
            :key="option.value"
            type="button"
            :data-testid="`tab-${option.value}`"
            :data-active="mode === option.value"
            :aria-pressed="mode === option.value"
            @click="switchMode(option.value)"
          >
            {{ t(option.labelKey) }}
          </button>
        </div>

        <form class="space-y-4" @submit.prevent="handleSubmit">
          <!-- 簡訊驗證碼 -->
          <template v-if="mode === 'otp'">
            <div>
              <label for="phone" class="label">{{ t("auth.phone") }}</label>
              <input
                id="phone"
                v-model="form.phone"
                :aria-invalid="!!errors.phone"
                :aria-describedby="errors.phone ? 'phone-error' : undefined"
                type="tel"
                inputmode="tel"
                required
                autocomplete="tel"
                data-testid="phone-input"
                class="w-full"
                placeholder="0912 345 678"
              />
              <p
                v-if="errors.phone"
                id="phone-error"
                role="alert"
                class="ui-field-error"
              >
                {{ errors.phone }}
              </p>
            </div>

            <div v-if="otpRequested">
              <label for="otp" class="label">{{ t("auth.otp") }}</label>
              <input
                id="otp"
                v-model="form.otp"
                :aria-invalid="!!errors.otp"
                :aria-describedby="errors.otp ? 'otp-error' : undefined"
                type="text"
                inputmode="numeric"
                maxlength="6"
                required
                autocomplete="one-time-code"
                data-testid="otp-input"
                class="w-full"
                placeholder="123456"
              />
              <p
                v-if="errors.otp"
                id="otp-error"
                role="alert"
                class="ui-field-error"
              >
                {{ errors.otp }}
              </p>
              <p
                v-if="fromRegistration"
                data-testid="registration-otp-notice"
                class="mt-1.5 text-xs text-ios-secondary"
              >
                {{ t("auth.otpSentForRegistration") }}
              </p>
              <component
                :is="DevOtpEcho"
                v-if="DevOtpEcho && otpEcho"
                :otp="otpEcho"
              />
            </div>
          </template>

          <!-- 密碼 -->
          <template v-else>
            <div>
              <label for="identifier" class="label">
                {{ t("auth.identifier") }}
              </label>
              <input
                id="identifier"
                v-model="form.identifier"
                :aria-invalid="!!errors.identifier"
                :aria-describedby="
                  errors.identifier ? 'identifier-error' : undefined
                "
                type="text"
                required
                autocomplete="username"
                autocapitalize="none"
                spellcheck="false"
                data-testid="identifier-input"
                class="w-full"
                :placeholder="t('auth.identifierPlaceholder')"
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
              <PasswordField
                id="password"
                v-model="form.password"
                :label="t('auth.password')"
                testid="password-input"
                autocomplete="current-password"
                :placeholder="t('auth.passwordPlaceholder')"
                :error="errors.password"
              />
              <router-link
                to="/forgot-password"
                data-testid="forgot-password-link"
                class="ui-link mt-2 inline-flex min-h-11 items-center"
              >
                {{ t("auth.forgotPassword") }}
              </router-link>
            </div>
          </template>

          <!-- 錯誤提示：兩種方式共用同一句，登入失敗永遠不透露帳號是否存在 -->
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
            {{ isLoading ? t("auth.loggingIn") : t(submitLabelKey) }}
          </button>
        </form>
      </div>

      <div class="space-y-3 text-center">
        <p class="text-sm text-ios-secondary">
          {{ t("auth.noAccount") }}
          <router-link
            to="/register"
            data-testid="register-link"
            class="ui-link inline-flex min-h-11 items-center"
          >
            {{ t("auth.registerNow") }}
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
import {
  ref,
  reactive,
  computed,
  onMounted,
  defineAsyncComponent,
  nextTick,
} from "vue";
import { useRoute, useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import PasswordField from "@/components/PasswordField.vue";
import { useAuthStore } from "@/stores/auth";
import { useToast } from "vue-toastification";
import { useI18n } from "@/composables/useI18n";
import { isOtpRecoveryRequest, safeRedirectPath } from "@/utils/login-recovery";

type LoginMode = "otp" | "password";

type RequestOtpData = {
  devOtp?: string;
};

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const { t, tWithParams } = useI18n();
const toast = useToast();
// The year was hard-coded alongside the English notice; both were the same bug.
const currentYear = new Date().getFullYear();
const DevOtpEcho = import.meta.env.DEV
  ? defineAsyncComponent(() => import("@/components/DevOtpEcho.vue"))
  : null;

const modeOptions: Array<{ value: LoginMode; labelKey: string }> = [
  { value: "otp", labelKey: "auth.tabOtp" },
  { value: "password", labelKey: "auth.tabPassword" },
];

const mode = ref<LoginMode>(smsEnabled ? "otp" : "password");
const isLoading = ref(false);
const error = ref("");
const otpRequested = ref(false);
const fromRegistration = ref(false);
const otpEcho = ref("");

const form = reactive({
  phone: "",
  otp: "",
  identifier: "",
  password: "",
});

const errors = reactive({
  phone: "",
  otp: "",
  identifier: "",
  password: "",
});

const submitLabelKey = computed(() => {
  if (mode.value === "password") return "auth.login";
  return otpRequested.value ? "auth.login" : "auth.requestOtp";
});

const clearErrors = () => {
  error.value = "";
  errors.phone = "";
  errors.otp = "";
  errors.identifier = "";
  errors.password = "";
};

const switchMode = (next: LoginMode) => {
  if (mode.value === next) return;
  mode.value = next;
  clearErrors();
};

const firstQueryValue = (value: unknown): string => {
  if (Array.isArray(value)) {
    return typeof value[0] === "string" ? value[0] : "";
  }
  return typeof value === "string" ? value : "";
};

const validateOtpForm = () => {
  if (!form.phone.trim()) {
    errors.phone = t("auth.phoneRequired");
    return false;
  }

  if (otpRequested.value && !/^\d{6}$/.test(form.otp)) {
    errors.otp = t("auth.otpRequired");
    return false;
  }

  return true;
};

const validatePasswordForm = () => {
  let isValid = true;

  if (!form.identifier.trim()) {
    errors.identifier = t("auth.identifierRequired");
    isValid = false;
  }

  if (!form.password) {
    errors.password = t("auth.passwordRequired");
    isValid = false;
  }

  return isValid;
};

const goToNextView = () => {
  const redirect = safeRedirectPath(firstQueryValue(route.query.redirect));
  router.push(redirect || "/profile");
};

const submitOtp = async () => {
  if (!otpRequested.value) {
    const result = await authStore.requestOtp(form.phone);
    if (result.success) {
      otpRequested.value = true;
      if (import.meta.env.DEV) {
        otpEcho.value =
          (result.data as RequestOtpData | undefined)?.devOtp ?? "";
      }
      return;
    }
    error.value = result.error || t("auth.loginFailed");
    return;
  }

  const result = await authStore.verifyOtp(form.phone, form.otp);
  if (result.success) {
    // A signed-in customer normally keeps their account (the API links an
    // unowned phone to it); only a phone owned by another account switches.
    if (result.switchedAccount) {
      toast.info(t("auth.otpRecoverySwitchedAccount"));
    }
    goToNextView();
    return;
  }
  error.value = result.error || t("auth.loginFailed");
};

const submitPassword = async () => {
  const result = await authStore.loginWithPassword(
    form.identifier.trim(),
    form.password,
  );
  if (result.success) {
    goToNextView();
    return;
  }
  // Whatever the backend said, verbatim. It answers "unknown account" and
  // "wrong password" with one identical sentence on purpose — splitting them
  // apart here would hand an attacker an account-enumeration oracle.
  error.value = result.error || t("auth.loginFailed");
};

const handleSubmit = async () => {
  clearErrors();

  const valid =
    mode.value === "otp" ? validateOtpForm() : validatePasswordForm();
  if (!valid) {
    await nextTick();
    const firstInvalid = Object.keys(errors).find(
      (key) => errors[key as keyof typeof errors],
    );
    document.getElementById(firstInvalid ?? "")?.focus();
    return;
  }

  isLoading.value = true;

  try {
    if (mode.value === "otp") {
      await submitOtp();
    } else {
      await submitPassword();
    }
  } catch {
    error.value = t("auth.loginError");
  } finally {
    isLoading.value = false;
  }
};

onMounted(async () => {
  if (firstQueryValue(route.query.mode) === "password") {
    mode.value = "password";
  }

  form.identifier = firstQueryValue(route.query.identifier);
  form.phone = firstQueryValue(route.query.phone);

  // Registration with a phone identifier already sent a code. Landing straight
  // on the code field keeps that SMS the only one the diner is charged for.
  if (
    smsEnabled &&
    form.phone &&
    firstQueryValue(route.query.otpSent) === "1"
  ) {
    mode.value = "otp";
    otpRequested.value = true;
    fromRegistration.value = true;
  }

  // An explicit phone-recovery request must not be bounced by an existing
  // session (see isOtpRecoveryRequest); completing the OTP replaces it.
  if (authStore.isAuthenticated && !isOtpRecoveryRequest(route.query)) {
    const isValid = await authStore.checkAuth();
    if (isValid) {
      router.push("/orders");
    }
  }
});
</script>
