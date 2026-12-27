<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('auth.forgotPasswordTitle')"
      @back="router.push('/login?mode=password')"
    />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div class="ui-panel p-4 sm:p-6">
        <!-- 手機門號沒有信箱可查，改在原地收驗證碼 -->
        <div v-if="otpPhone" data-testid="otp-panel" class="space-y-4">
          <!-- 與 Email 版同樣是「若該帳號存在」句型，不透露門號是否註冊過 -->
          <p class="text-sm text-ios-secondary">
            {{ t("auth.forgotPasswordOtpSent") }}
          </p>

          <form class="space-y-4" @submit.prevent="handleVerifyOtp">
            <div>
              <label for="otp" class="label">{{ t("auth.otp") }}</label>
              <input
                id="otp"
                v-model="otp"
                :aria-invalid="!!otpError"
                :aria-describedby="otpError ? 'otp-error' : undefined"
                type="text"
                inputmode="numeric"
                maxlength="6"
                required
                autocomplete="one-time-code"
                data-testid="otp-input"
                class="w-full"
                :placeholder="t('auth.otpPlaceholder')"
              />
              <p
                v-if="otpError"
                id="otp-error"
                data-testid="otp-error"
                role="alert"
                class="ui-field-error"
              >
                {{ otpError }}
              </p>
              <p v-else class="mt-1.5 text-xs text-ios-secondary">
                {{ t("auth.forgotPasswordOtpHint") }}
              </p>
              <component
                :is="DevOtpEcho"
                v-if="DevOtpEcho && otpEcho"
                :otp="otpEcho"
              />
            </div>

            <button
              type="submit"
              :disabled="isLoading"
              data-testid="verify-otp-button"
              class="btn-primary btn-lg w-full"
            >
              {{
                isLoading
                  ? t("common.loading")
                  : t("auth.forgotPasswordVerifyOtp")
              }}
            </button>
          </form>
        </div>

        <!-- 送出後的答覆對「帳號存在」與否完全一致，前端不得再細分 -->
        <div v-else-if="sent" data-testid="sent-panel" role="status">
          <p class="text-sm">{{ t("auth.forgotPasswordSent") }}</p>
        </div>

        <form v-else class="space-y-4" @submit.prevent="handleSubmit">
          <p class="text-sm text-ios-secondary">
            {{ t("auth.forgotPasswordHint") }}
          </p>

          <div>
            <label for="identifier" class="label">
              {{ t(smsEnabled ? "auth.identifier" : "auth.email") }}
            </label>
            <input
              id="identifier"
              v-model="identifier"
              :aria-invalid="!!fieldError"
              :aria-describedby="fieldError ? 'identifier-error' : undefined"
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
              v-if="fieldError"
              id="identifier-error"
              role="alert"
              class="ui-field-error"
            >
              {{ fieldError }}
            </p>
          </div>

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
              isLoading ? t("common.loading") : t("auth.forgotPasswordSubmit")
            }}
          </button>
        </form>
      </div>

      <div class="text-center">
        <router-link
          to="/login?mode=password"
          data-testid="back-to-login"
          class="ui-link inline-flex min-h-11 items-center"
        >
          {{ t("auth.backToLogin") }}
        </router-link>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { smsEnabled } from "@/utils/sms";
import { defineAsyncComponent, ref } from "vue";
import { useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import { customerIdentityApi } from "@/services/customerIdentityApi";
import { useI18n } from "@/composables/useI18n";

const { t } = useI18n();
const router = useRouter();

// The same split the API applies in parseAuthIdentifier: an "@" makes it an
// email, everything else is parsed as a phone number. Keeping the two in step
// is what lets this screen know, before the answer comes back, whether the
// diner is about to receive a mail link or an SMS code — the response itself
// says only `{ sent: true }`, deliberately, for both.
const isEmailIdentifier = (value: string): boolean => value.includes("@");

const errorCode = (err: unknown): string | undefined => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
};

// Dev-only echo of the code the local no-op SMS provider never sends.
const DevOtpEcho = import.meta.env.DEV
  ? defineAsyncComponent(() => import("@/components/DevOtpEcho.vue"))
  : null;

const identifier = ref("");
const isLoading = ref(false);
const sent = ref(false);
/** Non-empty once a reset code has been requested for this phone number. */
const otpPhone = ref("");
const otp = ref("");
const otpEcho = ref("");
const error = ref("");
const fieldError = ref("");
const otpError = ref("");

const handleSubmit = async () => {
  error.value = "";
  fieldError.value = "";

  const trimmed = identifier.value.trim();
  if (!trimmed) {
    fieldError.value = t("auth.identifierRequired");
    return;
  }

  isLoading.value = true;

  try {
    const result = await customerIdentityApi.forgotPassword(trimmed);
    if (isEmailIdentifier(trimmed)) {
      sent.value = true;
    } else {
      // A phone account has no inbox to send anyone to: the code arrives by
      // SMS and is entered here (#353).
      otpPhone.value = trimmed;
      if (import.meta.env.DEV) {
        otpEcho.value = result.devOtp ?? "";
      }
    }
  } catch (err: unknown) {
    void err;
    error.value = t("messages.networkError");
  } finally {
    isLoading.value = false;
  }
};

const handleVerifyOtp = async () => {
  // Everything this step can go wrong with belongs on the code field, so the
  // identifier form's `error` banner is deliberately not reused here.
  otpError.value = "";

  if (!/^\d{6}$/.test(otp.value)) {
    otpError.value = t("auth.otpRequired");
    return;
  }

  isLoading.value = true;

  try {
    const { resetToken } = await customerIdentityApi.verifyPasswordResetOtp(
      otpPhone.value,
      otp.value,
    );
    // Hands over to ResetPasswordView, which reads the token from the query
    // exactly as it does for the emailed link.
    router.push({ path: "/reset-password", query: { token: resetToken } });
  } catch (err: unknown) {
    // A rejected code is this endpoint's answer, not a transport failure. The
    // diner stays on the code field and types the next one; sending them back
    // to the identifier step would cost them another SMS.
    otpError.value =
      errorCode(err) === "INVALID_OTP"
        ? t("auth.forgotPasswordOtpInvalid")
        : t("messages.networkError");
  } finally {
    isLoading.value = false;
  }
};
</script>
