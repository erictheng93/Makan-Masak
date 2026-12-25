<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('profile.pageTitle')" @back="router.push('/orders')" />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="isLoading" class="space-y-3" aria-busy="true">
        <div class="ui-skeleton h-40 w-full" />
        <div class="ui-skeleton h-28 w-full" />
      </div>

      <div v-else-if="loadFailed" class="ui-empty-state" role="alert">
        <ExclamationCircleIcon aria-hidden="true" />
        <p>{{ t("errors.requestFailed") }}</p>
        <button
          type="button"
          data-testid="profile-retry"
          class="btn-primary"
          @click="loadProfile"
        >
          {{ t("common.retry") }}
        </button>
      </div>

      <template v-else>
        <section class="ui-panel p-4">
          <h2 class="text-base font-semibold">{{ t("profile.myData") }}</h2>
          <dl class="mt-2 divide-y divide-ios-separator text-sm">
            <div
              v-for="row in details"
              :key="row.label"
              class="flex justify-between gap-4 py-3"
            >
              <dt class="shrink-0 text-ios-secondary">{{ t(row.label) }}</dt>
              <dd class="min-w-0 text-right [overflow-wrap:anywhere]">
                {{ row.value || t("profile.notSet") }}
              </dd>
            </div>
          </dl>
        </section>

        <nav class="ui-panel divide-y divide-ios-separator">
          <router-link
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            class="flex min-h-14 items-center gap-3 px-4 py-3 text-sm font-semibold"
          >
            <component :is="link.icon" class="h-5 w-5" aria-hidden="true" />
            <span class="flex-1">{{ t(link.label) }}</span>
            <ChevronRightIcon
              class="h-5 w-5 text-ios-tertiary"
              aria-hidden="true"
            />
          </router-link>
        </nav>

        <FollowingList />

        <FavoriteDishesList />

        <!-- The marketing switches that used to sit here wrote
             customer_preferences.marketing_opt_in /
             promo_from_favorites_opt_in, which no send path has ever read.
             Marketing now lives in NotificationSettingsCard below, against the
             table the broadcast fan-out consults (#335). waiting_list_opt_in
             stays here: CustomerWebPushService does read it. -->
        <section class="ui-panel p-4">
          <label class="flex min-h-11 items-center justify-between gap-4">
            <span class="text-sm font-medium">
              {{ t("profile.waitingNotify") }}
            </span>
            <input
              data-testid="waiting-list-toggle"
              type="checkbox"
              role="switch"
              class="ui-switch shrink-0"
              :checked="preferences.waitingListOptIn"
              :disabled="saving"
              @change="onWaitingListChange"
            />
          </label>
          <p
            v-if="settingsMessage"
            role="status"
            class="mt-2 text-sm text-ios-secondary"
          >
            {{ settingsMessage }}
          </p>
        </section>

        <NotificationSettingsCard />

        <section class="ui-panel p-4">
          <h2 class="text-base font-semibold">{{ t("profile.appearance") }}</h2>
          <div class="mt-2 divide-y divide-ios-separator text-sm">
            <div class="flex min-h-14 items-center justify-between gap-4">
              <span>{{ t("profile.darkMode") }}</span>
              <ThemeToggle />
            </div>
            <div class="flex min-h-14 items-center justify-between gap-4">
              <span>{{ t("profile.language") }}</span>
              <LanguageSwitcher />
            </div>
          </div>
        </section>

        <button
          type="button"
          class="btn-secondary btn-lg w-full text-ios-red"
          @click="handleLogout"
        >
          {{ t("profile.logoutAccount") }}
        </button>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted } from "vue";
import {
  BookOpenIcon,
  ChevronRightIcon,
  ClipboardDocumentListIcon,
  ExclamationCircleIcon,
} from "@heroicons/vue/24/outline";
import ThemeToggle from "@makanmasak/shared/components/ThemeToggle.vue";
import AppBar from "@/components/AppBar.vue";
import LanguageSwitcher from "@/components/LanguageSwitcher.vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { customerOrderApi } from "@/services/customerOrderApi";
import { customerIdentityApi } from "@/services/customerIdentityApi";
import { useI18n } from "@/composables/useI18n";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import FollowingList from "@/components/follow/FollowingList.vue";
import FavoriteDishesList from "@/components/follow/FavoriteDishesList.vue";
import NotificationSettingsCard from "@/components/settings/NotificationSettingsCard.vue";

const router = useRouter();
const authStore = useAuthStore();
const { t } = useI18n();
const { confirm: confirmModal } = useConfirmModal();
const isLoading = ref(false);
const loadFailed = ref(false);
const saving = ref(false);
const settingsMessage = ref("");
const profile = ref({
  id: "",
  username: "",
  fullName: "",
  email: "",
  phone: "",
  role: 5,
});
const preferences = ref({
  dietaryTags: [] as string[],
  allergens: [] as string[],
  defaultPartySize: null as number | null,
  marketingOptIn: false,
  waitingListOptIn: true,
  promoFromFavoritesOptIn: false,
  quietHoursStart: null as string | null,
  quietHoursEnd: null as string | null,
  updatedAtMs: null as number | null,
});

const details = computed(() => [
  { label: "auth.username", value: profile.value.username },
  { label: "auth.displayName", value: profile.value.fullName },
  { label: "profile.email", value: profile.value.email },
  { label: "auth.phone", value: profile.value.phone },
]);

const links = [
  {
    to: "/orders",
    label: "orderHistory.title",
    icon: ClipboardDocumentListIcon,
  },
  { to: "/menu", label: "profile.browseMenu", icon: BookOpenIcon },
];

// 載入用戶資料
const loadProfile = async () => {
  isLoading.value = true;
  loadFailed.value = false;

  try {
    const data = await customerOrderApi.getMyProfile();
    const identity = await customerIdentityApi.getMe();
    profile.value = {
      id: data.id,
      username: data.username,
      fullName: data.fullName,
      email: data.email || "",
      phone: data.phone || "",
      role: data.role,
    };
    preferences.value = identity.preferences;
  } catch (error) {
    console.error("Failed to load profile:", error);
    loadFailed.value = true;
  } finally {
    isLoading.value = false;
  }
};

const onWaitingListChange = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  saving.value = true;
  settingsMessage.value = "";
  try {
    preferences.value = await customerIdentityApi.updatePreferences({
      ...preferences.value,
      waitingListOptIn: input.checked,
    });
    settingsMessage.value = t("notifications.saved");
  } catch (error) {
    console.error("Failed to save preferences:", error);
    // The switch has to keep showing what the server holds.
    input.checked = preferences.value.waitingListOptIn;
    settingsMessage.value = t("notifications.saveFailed");
  } finally {
    saving.value = false;
  }
};

// 登出
const handleLogout = async () => {
  const confirmed = await confirmModal({
    type: "warning",
    title: t("orderHistory.logout"),
    message: t("orderHistory.confirmLogout"),
    confirmLabel: t("orderHistory.logout"),
  });
  if (!confirmed) return;

  await authStore.logout();
  router.push("/login");
};

// 初始化
onMounted(async () => {
  // 檢查登入狀態
  if (!authStore.isAuthenticated) {
    router.push("/login");
    return;
  }

  const isValid = await authStore.checkAuth();
  if (!isValid) {
    router.push("/login");
    return;
  }

  await loadProfile();
});
</script>
