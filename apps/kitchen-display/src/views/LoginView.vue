<template>
  <div
    class="kitchen-page flex min-h-screen items-center justify-center bg-ios-bg p-4"
  >
    <div class="w-full max-w-sm">
      <div class="mb-6 flex flex-col items-center text-center">
        <BrandMark class="mb-4 h-16 w-16" />
        <h1 class="text-2xl font-bold">{{ t("login.title") }}</h1>
        <p class="text-sm text-ios-secondary">{{ t("login.subtitle") }}</p>
        <div v-if="shopName" class="mt-3" data-testid="login-shop">
          <p class="text-base font-semibold">{{ shopName }}</p>
          <button
            v-if="!routeSlug"
            type="button"
            data-testid="login-shop-clear"
            class="btn-ghost"
            @click="clearShop"
          >
            {{ t("login.notYourShop") }}
          </button>
        </div>
      </div>

      <div class="ui-panel p-6">
        <form class="space-y-4" novalidate @submit.prevent="handleLogin">
          <div>
            <label class="label" for="username">{{
              t("login.username")
            }}</label>
            <div class="relative">
              <User
                class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ios-secondary"
                aria-hidden="true"
              />
              <input
                id="username"
                v-model="credentials.username"
                type="text"
                autocomplete="username"
                aria-required="true"
                :aria-invalid="missing.username"
                :aria-describedby="
                  missing.username ? 'username-error' : undefined
                "
                :placeholder="t('login.usernamePlaceholder')"
                :disabled="isLoading"
                class="w-full !pl-10"
              />
            </div>
            <p
              v-if="missing.username"
              id="username-error"
              class="ui-field-error"
            >
              {{ t("login.usernameRequired") }}
            </p>
          </div>

          <div>
            <label class="label" for="password">{{
              t("login.password")
            }}</label>
            <div class="relative">
              <Lock
                class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ios-secondary"
                aria-hidden="true"
              />
              <input
                id="password"
                v-model="credentials.password"
                :type="showPassword ? 'text' : 'password'"
                autocomplete="current-password"
                aria-required="true"
                :aria-invalid="missing.password"
                :aria-describedby="
                  missing.password ? 'password-error' : undefined
                "
                :placeholder="t('login.passwordPlaceholder')"
                :disabled="isLoading"
                class="w-full !pl-10 !pr-12"
              />
              <button
                :aria-label="
                  showPassword ? t('a11y.hidePassword') : t('a11y.showPassword')
                "
                type="button"
                :disabled="isLoading"
                class="btn-ghost btn-icon absolute inset-y-0 right-0"
                @click="showPassword = !showPassword"
              >
                <component
                  :is="showPassword ? Eye : EyeOff"
                  class="h-4 w-4"
                  aria-hidden="true"
                />
              </button>
            </div>
            <p
              v-if="missing.password"
              id="password-error"
              class="ui-field-error"
            >
              {{ t("login.passwordRequired") }}
            </p>
          </div>

          <p
            v-if="errorMessage"
            role="alert"
            class="flex items-center gap-2 text-sm text-ios-red"
          >
            <AlertTriangle class="h-4 w-4 shrink-0" aria-hidden="true" />
            {{ errorMessage }}
          </p>

          <button
            type="submit"
            :disabled="isLoading || shopInvalid"
            class="btn-primary btn-lg w-full"
          >
            {{ isLoading ? t("login.loggingIn") : t("login.loginButton") }}
          </button>
        </form>

        <p class="mt-4 text-center text-xs text-ios-secondary">
          {{ t("login.roleNote") }}
        </p>
      </div>

      <div class="mt-6 space-y-1 text-center text-xs text-ios-secondary">
        <p>{{ t("login.systemInfo") }}</p>
        <p>{{ t("login.helpNote") }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import { User, Lock, Eye, EyeOff, AlertTriangle } from "lucide-vue-next";
import { useAuthStore } from "@/stores/auth";
import { useI18n } from "@/i18n";
import { resolveKitchenLoginError } from "@/utils/login-error";
import { authApi } from "@/services/authApi";
import { clearRememberedShop, getRememberedShop } from "@/utils/login-shop";

// Composables
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const { t } = useI18n();

// State
const credentials = ref({
  username: "",
  password: "",
});

const showPassword = ref(false);
const errorMessage = ref("");
const isLoading = ref(false);

// /s/:slug is the shop's own link; on /login a remembered slug stands in.
const routeSlug = computed(() =>
  typeof route.params.slug === "string" ? route.params.slug : null,
);
const shopSlug = ref<string | null>(routeSlug.value ?? getRememberedShop());
const shopName = ref("");
const shopInvalid = ref(false);

const clearShop = () => {
  clearRememberedShop();
  shopSlug.value = null;
  shopName.value = "";
};

const loadShop = async () => {
  if (!shopSlug.value) return;
  try {
    shopName.value = (await authApi.getLoginContext(shopSlug.value)).name;
  } catch (error: unknown) {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (status !== 404) return; // offline etc.: still allow a sign-in attempt
    if (routeSlug.value) {
      shopInvalid.value = true;
      errorMessage.value = t("login.shopNotFound");
    } else {
      clearShop(); // remembered shop no longer exists
    }
  }
};

// Field errors appear after a submit, and clear as soon as the field is filled.
const submitted = ref(false);
const missing = computed(() => ({
  username: submitted.value && !credentials.value.username.trim(),
  password: submitted.value && !credentials.value.password.trim(),
}));

// Methods
const handleLogin = async () => {
  if (isLoading.value || shopInvalid.value) return;
  submitted.value = true;
  if (missing.value.username || missing.value.password) return;

  errorMessage.value = "";
  isLoading.value = true;

  try {
    await authStore.login({
      username: credentials.value.username.trim(),
      password: credentials.value.password,
      ...(shopSlug.value ? { shop: shopSlug.value } : {}),
    });

    toast.success(t("login.loginSuccess"));

    // 導向廚房界面
    const restaurantId = authStore.restaurantId;
    if (restaurantId) {
      await router.push(`/kitchen/${restaurantId}`);
    } else {
      // Reported directly rather than thrown: the catch below classifies API
      // failures, and this one is a missing field on a successful login.
      errorMessage.value = t("login.fetchRestaurantError");
    }
  } catch (error: unknown) {
    console.error("Login failed:", error);
    errorMessage.value = resolveKitchenLoginError(error, t);
    // The password is cleared on purpose; that is not a missing field.
    submitted.value = false;

    // 清除密碼欄位
    credentials.value.password = "";
  } finally {
    isLoading.value = false;
  }
};

// 生命週期
let focusTimer: ReturnType<typeof setTimeout> | undefined;

onMounted(async () => {
  // 初始化設定
  void loadShop();

  // 檢查是否已登入
  if (authStore.isAuthenticated) {
    const restaurantId = authStore.restaurantId;
    if (restaurantId) {
      await router.push(`/kitchen/${restaurantId}`);
      return;
    }
  }

  // 聚焦到用戶名稱欄位
  focusTimer = setTimeout(() => {
    // A test that never unmounts the view leaves this to fire after jsdom is
    // torn down; unmount clears it, this covers the rest.
    if (typeof document === "undefined") return;
    const usernameInput = document.getElementById("username");
    if (usernameInput) {
      usernameInput.focus();
    }
  }, 100);
});

// 清理 — the focus timer must not outlive the view (it touched `document`
// after a test unmounted the page, failing CI with an uncaught error).
onUnmounted(() => {
  clearTimeout(focusTimer);
});
</script>
