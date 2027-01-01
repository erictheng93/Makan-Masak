<template>
  <AuthShell :title="t('auth.adminLogin')">
    <div
      v-if="shopSlug"
      data-testid="login-shop"
      class="flex flex-col items-center gap-1"
    >
      <img
        v-if="shopLogoUrl"
        :src="shopLogoUrl"
        alt=""
        class="h-12 w-12 rounded-full object-cover"
      />
      <p class="text-base font-semibold">
        {{ t("auth.shopSigningIn", { shop: shopName || shopSlug }) }}
      </p>
      <button
        v-if="!isShopRoute"
        type="button"
        data-testid="login-shop-clear"
        class="btn-ghost btn-sm"
        @click="clearShop"
      >
        {{ t("auth.shopNotYours") }}
      </button>
    </div>
    <div
      v-else-if="shopInvalid"
      data-testid="login-shop-invalid"
      class="text-center text-sm text-ios-orange"
    >
      <p>{{ t("auth.shopInvalidLink") }}</p>
      <router-link to="/login" class="ui-link mt-2 inline-block">
        {{ t("auth.shopPlainLogin") }}
      </router-link>
    </div>

    <div class="ui-panel space-y-5 p-4 sm:p-6">
      <p
        v-if="sessionExpired"
        role="status"
        data-testid="login-session-expired"
        class="text-sm text-ios-orange"
      >
        {{ t("auth.sessionExpired") }}
      </p>

      <!-- A kitchen account signed in here: send them to their own app. -->
      <div v-if="showChefRedirect" class="space-y-2 text-sm" role="status">
        <p class="font-semibold">{{ t("auth.chefTitle") }}</p>
        <p class="text-ios-secondary">{{ t("auth.chefBody") }}</p>
        <a :href="KITCHEN_DISPLAY_URL" class="btn-secondary w-full">
          {{ t("auth.chefLink") }}
        </a>
      </div>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div>
          <label for="username" class="label">{{ t("auth.username") }}</label>
          <input
            id="username"
            v-model="form.username"
            type="text"
            required
            autocomplete="username"
            class="w-full"
            :aria-invalid="!!errors.username"
            :aria-describedby="errors.username ? 'username-error' : undefined"
          />
          <p v-if="errors.username" id="username-error" class="ui-field-error">
            {{ errors.username }}
          </p>
        </div>

        <div>
          <div class="flex items-baseline justify-between gap-3">
            <label for="password" class="label">{{ t("auth.password") }}</label>
            <router-link :to="forgotPasswordTo" class="ui-link mb-1.5">
              {{ t("auth.forgotPasswordLink") }}
            </router-link>
          </div>
          <div class="relative">
            <input
              id="password"
              v-model="form.password"
              :type="showPassword ? 'text' : 'password'"
              required
              autocomplete="current-password"
              class="w-full pr-12"
              :aria-invalid="!!errors.password"
              :aria-describedby="errors.password ? 'password-error' : undefined"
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
          <p v-if="errors.password" id="password-error" class="ui-field-error">
            {{ errors.password }}
          </p>
        </div>

        <p v-if="error" role="alert" class="ui-field-error">{{ error }}</p>

        <button type="submit" :disabled="isLoading" class="btn-primary w-full">
          {{ isLoading ? t("auth.loggingIn") : t("auth.login") }}
        </button>
      </form>

      <div aria-live="polite" class="empty:hidden">
        <p
          v-if="oauthMessage"
          :role="oauthMessage.kind === 'error' ? 'alert' : 'status'"
          data-testid="oauth-message"
          :data-kind="oauthMessage.kind"
          class="text-center text-sm"
          :class="oauthMessage.kind === 'error' && 'text-ios-red'"
        >
          {{ oauthMessage.text }}
        </p>
      </div>

      <section
        v-if="shopChoice"
        data-testid="oauth-shop-picker"
        class="space-y-3 border-t border-ios-separator pt-5"
        :aria-busy="oauthBusy"
        aria-labelledby="oauth-shop-picker-title"
      >
        <h2
          id="oauth-shop-picker-title"
          class="text-center text-base font-semibold"
        >
          {{ t("auth.oauth.chooseShop") }}
        </h2>
        <button
          v-for="shop in shopChoice.shops"
          :key="shop.userId"
          type="button"
          :data-testid="`oauth-shop-${shop.userId}`"
          :disabled="oauthBusy"
          class="btn-secondary w-full"
          @click="completeOAuth(shopChoice.code, shop.userId)"
        >
          {{ shop.restaurantName || t("auth.oauth.unnamedShop") }}
        </button>
      </section>

      <section
        v-else-if="providers.length > 0"
        data-testid="oauth-section"
        class="space-y-3 border-t border-ios-separator pt-5"
        :aria-busy="oauthBusy"
      >
        <p class="text-center text-xs text-ios-secondary">
          {{ t("auth.oauth.divider") }}
        </p>
        <button
          v-for="provider in providers"
          :key="provider"
          type="button"
          :data-testid="`oauth-${provider}`"
          :disabled="oauthBusy"
          class="btn-secondary w-full"
          @click="startOAuth(provider)"
        >
          {{ t(`auth.oauth.${provider}`) }}
        </button>
      </section>
    </div>
  </AuthShell>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import {
  KITCHEN_DISPLAY_URL,
  LOGIN_REDIRECT_QUERY,
  readLoginRedirect,
} from "@/utils/loginRedirect";
import { useI18n } from "@/i18n";
import { api } from "@/services/api";
import { markErrorHandled } from "@/utils/errorHandler";
import {
  fetchStaffOAuthProviders,
  oauthErrorMessageKey,
  staffOAuthStartUrl,
  type StaffOAuthProvider,
  type StaffOAuthShop,
} from "@/services/staffOAuthService";
import { getApiErrorStatus } from "@makanmasak/shared/utils/unknown";
import {
  clearRememberedShop,
  getRememberedShop,
  parseShopSlug,
} from "@/utils/loginShop";
import { UserRole } from "@/types";
import { Eye, EyeOff } from "@lucide/vue";
import AuthShell from "@/components/auth/AuthShell.vue";
import { getInitialLoginCredentials } from "./loginDefaults";

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

/**
 * Return the user to the page the guard interrupted, falling back to the role's
 * landing page. Without this an admin whose session lapsed on
 * /dashboard/monitoring came back at /dashboard/platform.
 */
const postLoginTarget = () =>
  readLoginRedirect(route.query[LOGIN_REDIRECT_QUERY]) ??
  authStore.getDefaultRoute();

// Set by the API client when it sends a lapsed session here (services/api.ts).
const sessionExpired = route.query.reason === "expired";

// /s/:slug is "shop mode"; on plain /login a remembered slug plays the same role.
const isShopRoute = route.name === "ShopLogin";
const routeSlug = parseShopSlug(route.params.slug);
const shopSlug = ref<string | null>(
  isShopRoute ? routeSlug : getRememberedShop(),
);
const shopName = ref("");
const shopLogoUrl = ref<string | null>(null);
const shopInvalid = ref(isShopRoute && !routeSlug);

const forgotPasswordTo = computed(() =>
  shopSlug.value
    ? { path: "/forgot-password", query: { shop: shopSlug.value } }
    : "/forgot-password",
);

const clearShop = () => {
  clearRememberedShop();
  shopSlug.value = null;
};

const loadShopContext = async () => {
  const slug = shopSlug.value;
  if (!slug) return;
  try {
    const response = await api.get<{
      slug: string;
      name: string;
      logoUrl: string | null;
    }>(`/restaurants/login-context/${slug}`);
    shopName.value = response.data?.data?.name ?? "";
    shopLogoUrl.value = response.data?.data?.logoUrl ?? null;
  } catch (e) {
    if (getApiErrorStatus(e) !== 404) return; // offline: still send the shop
    markErrorHandled(e); // this page says what is wrong with the link
    shopSlug.value = null;
    if (isShopRoute) shopInvalid.value = true;
    else clearRememberedShop(); // a stale remembered shop must not block login
  }
};

const showPassword = ref(false);
const isLoading = ref(false);
const error = ref("");

const form = reactive(getInitialLoginCredentials());

const errors = reactive({
  username: "",
  password: "",
});

const validateForm = () => {
  errors.username = "";
  errors.password = "";

  if (!form.username.trim()) {
    errors.username = t("auth.enterUsername");
    return false;
  }

  if (!form.password) {
    errors.password = t("auth.enterPassword");
    return false;
  }

  if (form.password.length < 6) {
    errors.password = t("auth.passwordMinLength");
    return false;
  }

  return true;
};

const providers = ref<StaffOAuthProvider[]>([]);
const oauthBusy = ref(false);
const oauthMessage = ref<{ kind: "error" | "notice"; text: string } | null>(
  null,
);
/** Set when one Google / LINE account is linked to several shops. */
const shopChoice = ref<{ code: string; shops: StaffOAuthShop[] } | null>(null);

/** Back to this very login page (so /s/:slug returns to itself) and its redirect. */
const oauthReturnPath = () => {
  const redirect = readLoginRedirect(route.query[LOGIN_REDIRECT_QUERY]);
  return redirect
    ? `${route.path}?${LOGIN_REDIRECT_QUERY}=${encodeURIComponent(redirect)}`
    : route.path;
};

const startOAuth = (provider: StaffOAuthProvider) => {
  window.location.assign(staffOAuthStartUrl(provider, oauthReturnPath()));
};

/** Handles ?oauth_code / ?oauth_error on return from the provider. */
const handleOAuthReturn = async () => {
  const first = (v: unknown) => (typeof v === "string" ? v : undefined);
  const code = first(route.query.oauth_code);
  const failure = first(route.query.oauth_error);
  if (!code && !failure) return;

  // Strip first: a reload or Back must never resubmit a single-use code.
  const { oauth_code: _c, oauth_error: _e, ...query } = route.query;
  await router.replace({ path: route.path, query });

  if (failure && !code) {
    oauthMessage.value = {
      kind: failure === "declined" ? "notice" : "error",
      text: t(oauthErrorMessageKey(failure)),
    };
    return;
  }
  if (!code) return;
  await completeOAuth(code);
};

const completeOAuth = async (code: string, userId?: string) => {
  oauthBusy.value = true;
  oauthMessage.value = { kind: "notice", text: t("auth.oauth.signingIn") };
  const result = await authStore.loginWithOAuth(code, userId);
  oauthBusy.value = false;
  if (result.success) {
    shopChoice.value = null;
    oauthMessage.value = null;
    router.push(postLoginTarget());
  } else if ("shops" in result) {
    shopChoice.value = { code, shops: result.shops };
    oauthMessage.value = null;
  } else {
    shopChoice.value = null;
    oauthMessage.value = { kind: "error", text: result.error };
  }
};

// Chef redirect state — shown when a chef tries to log in here
const showChefRedirect = ref(false);

const handleSubmit = async () => {
  if (!validateForm()) return;

  isLoading.value = true;
  error.value = "";

  try {
    const result = await authStore.login(
      form.username,
      form.password,
      shopSlug.value ?? undefined,
    );

    if (result.success) {
      const role = authStore.user?.role;
      if (role === UserRole.CHEF) {
        // Chef should use Kitchen Display, not Admin Dashboard.
        // Log them out here and show redirect prompt instead of
        // silently redirecting (which would require logging in twice).
        await authStore.logout();
        showChefRedirect.value = true;
        return;
      }
      router.push(postLoginTarget());
    } else {
      error.value = result.error || t("auth.loginFailed");
    }
  } catch {
    error.value = t("auth.loginError");
  } finally {
    isLoading.value = false;
  }
};

// Auto-redirect if already authenticated
onMounted(() => {
  void loadShopContext();
  void fetchStaffOAuthProviders().then((list) => (providers.value = list));
  void handleOAuthReturn();
  if (authStore.isAuthenticated) {
    if (authStore.user?.role === UserRole.CHEF) {
      // Chef shouldn't be in admin dashboard — show redirect
      authStore.logout();
      showChefRedirect.value = true;
      return;
    }
    router.push(postLoginTarget());
  }
});
</script>
