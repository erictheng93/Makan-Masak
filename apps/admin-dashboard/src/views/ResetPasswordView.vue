<template>
  <AuthShell
    :title="isSetup ? t('auth.setupTitle') : t('pages.resetPassword')"
    :subtitle="isSetup ? t('auth.setupSubtitle') : undefined"
  >
    <div class="ui-panel p-4 sm:p-6">
      <div
        v-if="verifying"
        role="status"
        :aria-label="t('auth.verifyingLink')"
        class="space-y-3"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
      </div>

      <div
        v-else-if="tokenError"
        role="alert"
        aria-labelledby="password-reset-invalid"
        class="space-y-2 text-center text-sm"
      >
        <p id="password-reset-invalid" class="text-base font-semibold">
          {{ tokenError }}
        </p>
        <router-link :to="forgotPasswordTo" class="btn-primary mt-2 w-full">
          {{ t("auth.resendResetEmail") }}
        </router-link>
        <router-link :to="loginTo" class="ui-link inline-block pt-2">
          {{ t("auth.returnToLogin") }}
        </router-link>
      </div>

      <div
        v-else-if="success"
        role="status"
        aria-labelledby="password-reset-success"
        class="space-y-2 text-center text-sm"
      >
        <h2 id="password-reset-success" class="text-base font-semibold">
          {{ isSetup ? t("auth.setupSuccess") : t("auth.resetSuccess") }}
        </h2>
        <p class="text-ios-secondary">
          {{
            isSetup
              ? t("auth.setupSuccessMessage")
              : t("auth.resetSuccessMessage")
          }}
        </p>
        <router-link :to="loginTo" class="btn-primary mt-2 w-full">
          {{ t("auth.goToLogin") }}
        </router-link>
      </div>

      <form v-else class="space-y-4" @submit.prevent="handleSubmit">
        <p v-if="maskedEmail" class="text-sm text-ios-secondary">
          {{ isSetup ? t("auth.setupAccount") : t("auth.resetAccount") }}
          <span class="block break-all font-semibold text-ios-text">
            {{ maskedEmail }}
          </span>
        </p>

        <div>
          <label for="new-password" class="label">{{
            t("auth.newPassword")
          }}</label>
          <div class="relative">
            <input
              id="new-password"
              v-model="form.newPassword"
              :type="showPassword ? 'text' : 'password'"
              required
              autocomplete="new-password"
              class="w-full pr-12"
              :aria-invalid="!!errors.newPassword"
              :aria-describedby="
                errors.newPassword
                  ? 'new-password-error password-rules'
                  : 'password-rules'
              "
              :disabled="isLoading"
            />
            <button
              type="button"
              class="btn-ghost btn-icon absolute inset-y-0 right-0"
              :aria-label="
                showPassword ? t('a11y.hidePassword') : t('a11y.showPassword')
              "
              @click="showPassword = !showPassword"
            >
              <Eye v-if="showPassword" class="h-4 w-4" aria-hidden="true" />
              <EyeOff v-else class="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p
            v-if="errors.newPassword"
            id="new-password-error"
            class="ui-field-error"
          >
            {{ errors.newPassword }}
          </p>

          <!-- Shown before typing, so the rule is known up front. After a
               rejected submit, whatever is still missing turns red. -->
          <ul id="password-rules" class="mt-2 space-y-1">
            <li
              v-for="req in visibleRequirements"
              :key="req.key"
              class="flex items-center gap-2 text-xs"
              :data-requirement="req.key"
              :data-status="req.met ? 'met' : 'missing'"
              :class="
                req.met
                  ? 'text-ios-green'
                  : submitAttempted
                    ? 'text-ios-red'
                    : 'text-ios-secondary'
              "
            >
              <Check
                v-if="req.met"
                class="h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <Circle v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
              {{ req.label }}
            </li>
          </ul>
        </div>

        <div>
          <label for="confirm-password" class="label">{{
            t("auth.confirmPassword")
          }}</label>
          <div class="relative">
            <input
              id="confirm-password"
              v-model="form.confirmPassword"
              :type="showConfirmPassword ? 'text' : 'password'"
              required
              autocomplete="new-password"
              class="w-full pr-12"
              :aria-invalid="!!errors.confirmPassword"
              :aria-describedby="
                errors.confirmPassword ? 'confirm-password-error' : undefined
              "
              :disabled="isLoading"
            />
            <button
              type="button"
              class="btn-ghost btn-icon absolute inset-y-0 right-0"
              :aria-label="
                showConfirmPassword
                  ? t('a11y.hidePassword')
                  : t('a11y.showPassword')
              "
              @click="showConfirmPassword = !showConfirmPassword"
            >
              <Eye
                v-if="showConfirmPassword"
                class="h-4 w-4"
                aria-hidden="true"
              />
              <EyeOff v-else class="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p
            v-if="errors.confirmPassword"
            id="confirm-password-error"
            class="ui-field-error"
          >
            {{ errors.confirmPassword }}
          </p>
        </div>

        <p v-if="error" role="alert" class="ui-field-error">{{ error }}</p>

        <button
          type="submit"
          :disabled="isLoading || !hasMetRequirement"
          class="btn-primary w-full"
        >
          {{
            isLoading
              ? t("auth.resetting")
              : isSetup
                ? t("auth.setupBtn")
                : t("auth.resetPasswordBtn")
          }}
        </button>
      </form>
    </div>
  </AuthShell>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { api } from "@/services/api";
import {
  getRememberedShop,
  loginPathFor,
  parseShopSlug,
} from "@/utils/loginShop";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { Eye, EyeOff, Check, Circle } from "lucide-vue-next";
import AuthShell from "@/components/auth/AuthShell.vue";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

// The shop travels in ?shop= (or this device's remembered one) so the way back
// lands on the shop's own login link.
const shop = parseShopSlug(route.query.shop) ?? getRememberedShop();
const loginTo = loginPathFor(shop);
// Onboarding links carry ?purpose=setup; it only picks the copy, the token authorizes.
const isSetup = route.query.purpose === "setup";
const forgotPasswordTo = shop
  ? { path: "/forgot-password", query: { shop } }
  : "/forgot-password";

type ResetTokenVerificationResponse = {
  valid: boolean;
  email?: string;
  error?: { code?: string; message?: string };
};

type ResetPasswordResponse = {
  success: boolean;
  message?: string;
  error?: { code?: string; message?: string };
};

// Mirrors passwordSchema in apps/api/src/features/authentication/schemas/
// validation.ts. The API accepts 6-7 characters without these rules, but a
// setup password is always held to the full rule so the hints never mark a
// password as fine that the server then rejects.
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_SYMBOL = /[@$!%*?&]/;
// The API's regex also requires the first character to come from this set.
const PASSWORD_START = /^[A-Za-z\d@$!%*?&]/;

const passwordResetCodeKeys = {
  VALIDATION_ERROR: "auth.passwordRequirementsNotMet",
  RESET_TOKEN_EXPIRED: "auth.resetTokenExpired",
  RESET_TOKEN_INVALID: "auth.resetTokenInvalid",
  WEAK_PASSWORD: "auth.weakPassword",
  RESET_REQUEST_THROTTLED: "auth.resetRequestThrottled",
};

const verifying = ref(true);
const tokenError = ref("");
const showPassword = ref(false);
const showConfirmPassword = ref(false);
const isLoading = ref(false);
const submitAttempted = ref(false);
const success = ref(false);
const error = ref("");
const maskedEmail = ref("");
const token = ref("");

const form = reactive({
  newPassword: "",
  confirmPassword: "",
});

const errors = reactive({
  newPassword: "",
  confirmPassword: "",
});

// One entry per condition the API checks, so the hint can name exactly what
// is missing. Upper and lower case are separate on purpose: "abcde@12345"
// failed on the uppercase alone while a combined item did not say which.
const passwordRequirements = computed(() => {
  const password = form.newPassword;
  return [
    {
      key: "length",
      label: t("auth.atLeast8Chars"),
      met: password.length >= PASSWORD_MIN_LENGTH,
    },
    {
      key: "uppercase",
      label: t("auth.containsUppercase"),
      met: /[A-Z]/.test(password),
    },
    {
      key: "lowercase",
      label: t("auth.containsLowercase"),
      met: /[a-z]/.test(password),
    },
    {
      key: "number",
      label: t("auth.containsNumber"),
      met: /\d/.test(password),
    },
    {
      key: "symbol",
      label: t("auth.containsSpecialChar"),
      met: PASSWORD_SYMBOL.test(password),
    },
    {
      key: "start",
      label: t("auth.startsWithAllowedChar"),
      met: password === "" || PASSWORD_START.test(password),
      onlyWhenMissing: true,
    },
  ];
});

const visibleRequirements = computed(() =>
  passwordRequirements.value.filter((req) => !req.onlyWhenMissing || !req.met),
);

const missingRequirements = computed(() =>
  passwordRequirements.value.filter((req) => !req.met),
);

// The button stays off until at least one of the listed conditions is met.
const hasMetRequirement = computed(() =>
  passwordRequirements.value.some((req) => req.met && !req.onlyWhenMissing),
);

const verifyToken = async () => {
  try {
    // These auth endpoints return a bare object (not the { success, data }
    // envelope), so use the raw axios instance whose response.data is the
    // payload type directly.
    const response = await api.instance.get<ResetTokenVerificationResponse>(
      "/auth/reset-password/verify",
      {
        params: { token: token.value },
        validateStatus: () => true,
      },
    );
    const data = response.data;

    if (data.valid) {
      maskedEmail.value = data.email || "";
    } else {
      tokenError.value = resolveUserFacingError(
        { response: { status: response.status, data } },
        t,
        {
          // Here a validation error is about the token, not a password.
          codeKeys: {
            ...passwordResetCodeKeys,
            VALIDATION_ERROR: "auth.resetTokenInvalid",
          },
          fallbackKey: "auth.resetTokenInvalid",
        },
      ).message;
    }
  } catch (err) {
    console.error("Token verification error:", err);
    tokenError.value = t("auth.tokenVerifyError");
  } finally {
    verifying.value = false;
  }
};

const validateForm = () => {
  errors.newPassword = "";
  errors.confirmPassword = "";

  if (!form.newPassword) {
    errors.newPassword = t("auth.newPasswordRequired");
    return false;
  }

  if (missingRequirements.value.length > 0) {
    errors.newPassword = t("auth.passwordMissing", {
      items: missingRequirements.value.map((req) => req.label).join(" · "),
    });
    return false;
  }

  if (!form.confirmPassword) {
    errors.confirmPassword = t("auth.confirmPasswordRequired");
    return false;
  }

  if (form.newPassword !== form.confirmPassword) {
    errors.confirmPassword = t("auth.passwordMismatch");
    return false;
  }

  return true;
};

const handleSubmit = async () => {
  error.value = "";
  submitAttempted.value = true;

  if (!validateForm()) {
    return;
  }

  isLoading.value = true;

  try {
    const response = await api.instance.post<ResetPasswordResponse>(
      "/auth/reset-password",
      {
        token: token.value,
        newPassword: form.newPassword,
        confirmPassword: form.confirmPassword,
      },
      {
        validateStatus: () => true,
      },
    );
    const data = response.data;

    if (data.success) {
      // The success copy is all local (auth.resetSuccess / resetSuccessMessage).
      // data.message is the API's untranslated English, so it is not shown.
      success.value = true;

      // Redirect to login after 2 seconds
      setTimeout(() => {
        router.push(loginTo);
      }, 2000);
    } else {
      error.value = resolveUserFacingError(
        { response: { status: response.status, data } },
        t,
        {
          codeKeys: passwordResetCodeKeys,
          fallbackKey: "auth.resetFailed",
        },
      ).message;
    }
  } catch (err) {
    console.error("Reset password error:", err);
    error.value = t("auth.networkError");
  } finally {
    isLoading.value = false;
  }
};

onMounted(() => {
  const tokenParam = route.query.token as string;

  if (!tokenParam) {
    tokenError.value = t("auth.missingToken");
    verifying.value = false;
    return;
  }

  token.value = tokenParam;
  verifyToken();
});
</script>
