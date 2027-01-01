<script setup lang="ts">
import { ref, reactive, computed, onMounted, nextTick } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { KeyRound, Users } from "@lucide/vue";
import { api, unwrapApiList } from "@/services/api";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useRowWrites } from "@/composables/useRowWrites";
import { markErrorHandled } from "@/utils/errorHandler";
import type { Restaurant, PlatformUser, AdminTier } from "@/types";
import { UserRole, ADMIN_TIERS } from "@/types";
import { useAuthStore } from "@/stores/auth";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ShopManagementPanel from "@/components/shops/ShopManagementPanel.vue";
import ResetPasswordModal from "@/components/employees/ResetPasswordModal.vue";

const { t } = useI18n();
const { formatDate } = useDateFormatter();
const toast = useToast();
const authStore = useAuthStore();
// Only administrators manage other admin accounts; the API enforces the same.
const isAdministrator = computed(
  () => authStore.user?.adminTier === "administrator",
);
const canManageAdmin = (admin: PlatformUser) =>
  isAdministrator.value && admin.id !== authStore.user?.id;

// ============================================================
// Tab State
// ============================================================

type TabType = "owners" | "admins" | "shops";
const activeTab = ref<TabType>("owners");

// ============================================================
// Shared State
// ============================================================

const submitting = ref(false);
const submitError = ref("");
const restaurants = ref<Restaurant[]>([]);
const owners = ref<PlatformUser[]>([]);
const admins = ref<PlatformUser[]>([]);
const loadingOwners = ref(false);
const loadingAdmins = ref(false);
const loadErrors = reactive({ owners: false, admins: false });
// Platform ops maintain owner/admin credentials from here.
const resetTarget = ref<PlatformUser | null>(null);

// Owner form
const ownerForm = reactive({
  username: "",
  password: "",
  fullName: "",
  email: "",
  phone: "",
  restaurantId: undefined as string | undefined,
});

// Admin form
const adminForm = reactive({
  username: "",
  password: "",
  fullName: "",
  email: "",
  adminTier: "operator" as AdminTier,
});

const errors = reactive<Record<string, string>>({});

// ============================================================
// Validation
// ============================================================

const passwordRegex =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

function clearErrors() {
  Object.keys(errors).forEach((key) => delete errors[key]);
}

function validateOwnerForm(): boolean {
  clearErrors();

  if (!ownerForm.username.trim()) {
    errors.username = t("accountManagement.usernameRequired");
  } else if (ownerForm.username.length < 3 || ownerForm.username.length > 50) {
    errors.username = t("accountManagement.usernameLength");
  }

  if (!ownerForm.password) {
    errors.password = t("accountManagement.passwordRequired");
  } else if (!passwordRegex.test(ownerForm.password)) {
    errors.password = t("accountManagement.passwordStrength");
  }

  if (!ownerForm.fullName.trim()) {
    errors.fullName = t("accountManagement.fullNameRequired");
  }

  if (!ownerForm.email.trim()) {
    errors.email = t("accountManagement.emailRequired");
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerForm.email)) {
    errors.email = t("accountManagement.emailInvalid");
  }

  if (!ownerForm.restaurantId) {
    errors.restaurantId = t("accountManagement.restaurantRequired");
  }

  return Object.keys(errors).length === 0;
}

function validateAdminForm(): boolean {
  clearErrors();

  if (!adminForm.username.trim()) {
    errors.username = t("accountManagement.usernameRequired");
  } else if (adminForm.username.length < 3 || adminForm.username.length > 50) {
    errors.username = t("accountManagement.usernameLength");
  }

  if (!adminForm.password) {
    errors.password = t("accountManagement.passwordRequired");
  } else if (!passwordRegex.test(adminForm.password)) {
    errors.password = t("accountManagement.passwordStrength");
  }

  if (!adminForm.fullName.trim()) {
    errors.fullName = t("accountManagement.fullNameRequired");
  }

  if (!adminForm.email.trim()) {
    errors.email = t("accountManagement.emailRequired");
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminForm.email)) {
    errors.email = t("accountManagement.emailInvalid");
  }

  return Object.keys(errors).length === 0;
}

// ============================================================
// Data Loading
// ============================================================

async function fetchRestaurants() {
  try {
    const response = await api.get<Restaurant[]>("/restaurants");
    if (response.data?.success && response.data.data) {
      const payload = response.data.data;
      restaurants.value = unwrapApiList<Restaurant>(payload);
    }
  } catch (e) {
    console.error("Failed to fetch restaurants:", e);
  }
}

async function fetchOwners() {
  loadingOwners.value = true;
  loadErrors.owners = false;
  try {
    const response = await api.get<PlatformUser[]>("/users", {
      params: { role: 1 },
    });
    if (response.data?.success && response.data.data) {
      const payload = response.data.data;
      owners.value = unwrapApiList<PlatformUser>(payload);
    }
  } catch (e) {
    console.error("Failed to fetch owners:", e);
    loadErrors.owners = true;
  } finally {
    loadingOwners.value = false;
  }
}

async function fetchAdmins() {
  loadingAdmins.value = true;
  loadErrors.admins = false;
  try {
    const response = await api.get<PlatformUser[]>("/users", {
      params: { role: 0 },
    });
    if (response.data?.success && response.data.data) {
      const payload = response.data.data;
      admins.value = unwrapApiList<PlatformUser>(payload);
    }
  } catch (e) {
    console.error("Failed to fetch admins:", e);
    loadErrors.admins = true;
  } finally {
    loadingAdmins.value = false;
  }
}

onMounted(() => {
  fetchRestaurants();
  fetchOwners();
  fetchAdmins();
});

// ============================================================
// Form Submission
// ============================================================

function resetOwnerForm() {
  ownerForm.username = "";
  ownerForm.password = "";
  ownerForm.fullName = "";
  ownerForm.email = "";
  ownerForm.phone = "";
  ownerForm.restaurantId = undefined;
  clearErrors();
  submitError.value = "";
}

function resetAdminForm() {
  adminForm.username = "";
  adminForm.password = "";
  adminForm.fullName = "";
  adminForm.email = "";
  adminForm.adminTier = "operator";
  clearErrors();
  submitError.value = "";
}

/** The errors sit next to their fields; take the reader to the first one. */
async function focusFirstError(form: EventTarget | null) {
  await nextTick();
  (form as HTMLFormElement | null)
    ?.querySelector<HTMLElement>('[aria-invalid="true"]')
    ?.focus();
}

async function handleSubmit(event: Event) {
  const owner = activeTab.value === "owners";
  if (!(owner ? validateOwnerForm() : validateAdminForm()))
    return focusFirstError(event.target);
  await (owner ? createOwner() : createAdmin());
}

async function createOwner() {
  submitting.value = true;
  submitError.value = "";

  try {
    // A new shop is registered through platform onboarding, which also
    // provisions its subscription; this form only adds an owner to an
    // existing restaurant.
    const restaurantId = ownerForm.restaurantId;

    // Create owner user
    await api.post("/users", {
      username: ownerForm.username,
      password: ownerForm.password,
      fullName: ownerForm.fullName,
      email: ownerForm.email,
      phone: ownerForm.phone || undefined,
      role: UserRole.OWNER,
      restaurantId,
    });

    toast.success(t("accountManagement.createOwnerSuccess"));
    resetOwnerForm();
    await fetchOwners();
  } catch (e: unknown) {
    const msg = resolveUserFacingError(e, t, {
      fallbackKey: "accountManagement.createError",
    }).message;
    submitError.value = msg;
  } finally {
    submitting.value = false;
  }
}

async function createAdmin() {
  submitting.value = true;
  submitError.value = "";

  try {
    await api.post("/users", {
      username: adminForm.username,
      password: adminForm.password,
      fullName: adminForm.fullName,
      email: adminForm.email,
      role: UserRole.ADMIN,
      adminTier: adminForm.adminTier,
    });

    toast.success(t("accountManagement.createAdminSuccess"));
    resetAdminForm();
    await fetchAdmins();
  } catch (e: unknown) {
    const msg = resolveUserFacingError(e, t, {
      fallbackKey: "accountManagement.createError",
    }).message;
    submitError.value = msg;
  } finally {
    submitting.value = false;
  }
}

const tierWrites = useRowWrites<string>();

async function changeAdminTier(admin: PlatformUser, event: Event) {
  const select = event.target as HTMLSelectElement;
  const adminTier = select.value as AdminTier;
  await tierWrites.run(String(admin.id), async () => {
    try {
      await api.patch(`/users/${admin.id}/admin-tier`, { adminTier });
      const row = admins.value.find((item) => item.id === admin.id);
      if (row) row.adminTier = adminTier;
      toast.success(
        t("accountManagement.tierChanged", { username: admin.username }),
      );
    } catch (e: unknown) {
      markErrorHandled(e);
      toast.error(
        resolveUserFacingError(e, t, {
          fallbackKey: "accountManagement.tierChangeError",
        }).message,
      );
      select.value = admin.adminTier ?? "operator";
      await fetchAdmins();
    }
  });
}

// ============================================================
// Helpers
// ============================================================

function getRestaurantName(restaurantId: string | null): string {
  if (!restaurantId) return "—";
  const r = restaurants.value.find(
    (rest) => String(rest.id) === String(restaurantId),
  );
  return r?.name || "—";
}

function switchTab(tab: TabType) {
  activeTab.value = tab;
  clearErrors();
  submitError.value = "";
}

const TABS = [
  { key: "owners", label: "accountManagement.tabOwners" },
  { key: "admins", label: "accountManagement.tabAdmins" },
  { key: "shops", label: "shopManagement.tab" },
] as const;

/** The four fields both kinds of account share. */
const FIELDS = [
  { key: "username", testid: "username", type: "text", hint: "username" },
  { key: "password", testid: "password", type: "password", hint: "password" },
  { key: "fullName", testid: "full-name", type: "text", hint: "fullName" },
  { key: "email", testid: "email", type: "email", hint: "email" },
] as const;

const isOwnerTab = computed(() => activeTab.value === "owners");
const form = computed(() => (isOwnerTab.value ? ownerForm : adminForm));
const rows = computed(() => (isOwnerTab.value ? owners.value : admins.value));
const rowsLoading = computed(() =>
  isOwnerTab.value ? loadingOwners.value : loadingAdmins.value,
);
const rowsFailed = computed(
  () => loadErrors[isOwnerTab.value ? "owners" : "admins"],
);
const reloadRows = () => (isOwnerTab.value ? fetchOwners() : fetchAdmins());
const isActive = (user: PlatformUser) =>
  user.status === "active" || !user.status;
</script>

<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("accountManagement.title") }}</h1>
    </header>

    <div class="ui-tabs">
      <button
        v-for="tab in TABS"
        :key="tab.key"
        type="button"
        :aria-pressed="activeTab === tab.key"
        :data-testid="`account-management-tab-${tab.key}`"
        @click="switchTab(tab.key)"
      >
        {{ t(tab.label) }}
      </button>
    </div>

    <ShopManagementPanel
      v-if="activeTab === 'shops'"
      :can-manage="isAdministrator"
    />

    <template v-else>
      <p
        v-if="!isOwnerTab && !isAdministrator"
        data-testid="account-management-admins-readonly"
        class="text-sm text-ios-secondary"
      >
        {{ t("accountManagement.adminsAdministratorOnly") }}
      </p>

      <form
        v-else
        :key="activeTab"
        :data-testid="isOwnerTab ? 'account-management-owner-form' : undefined"
        class="ui-panel p-4 sm:p-6"
        novalidate
        @submit.prevent="handleSubmit"
      >
        <div class="max-w-xl space-y-4">
          <div>
            <h2 class="text-base font-semibold">
              {{
                isOwnerTab
                  ? t("accountManagement.submitOwner")
                  : t("accountManagement.submitAdmin")
              }}
            </h2>
            <p v-if="isOwnerTab" class="mt-1 text-sm text-ios-secondary">
              {{ t("accountManagement.ownerPermissionSummary") }}
            </p>
          </div>

          <div v-for="field in FIELDS" :key="field.key">
            <label class="label" :for="`account-${field.key}`">
              {{ t(`accountManagement.${field.key}`) }}
            </label>
            <input
              :id="`account-${field.key}`"
              v-model="form[field.key]"
              :type="field.type"
              :autocomplete="field.key === 'password' ? 'new-password' : 'off'"
              required
              :aria-invalid="!!errors[field.key]"
              :aria-describedby="
                errors[field.key] ? `account-${field.key}-error` : undefined
              "
              :data-testid="
                isOwnerTab
                  ? `account-management-owner-${field.testid}`
                  : undefined
              "
              class="w-full"
              :placeholder="t(`accountManagement.${field.key}Placeholder`)"
            />
            <p
              v-if="errors[field.key]"
              :id="`account-${field.key}-error`"
              class="ui-field-error"
              role="alert"
            >
              {{ errors[field.key] }}
            </p>
          </div>

          <template v-if="isOwnerTab">
            <div>
              <label class="label" for="account-restaurant">
                {{ t("accountManagement.restaurant") }}
              </label>
              <select
                id="account-restaurant"
                required
                :aria-invalid="!!errors.restaurantId"
                :aria-describedby="
                  errors.restaurantId ? 'account-restaurant-error' : undefined
                "
                data-testid="account-management-owner-restaurant"
                class="w-full"
                :value="ownerForm.restaurantId || ''"
                @change="
                  ownerForm.restaurantId =
                    ($event.target as HTMLSelectElement).value || undefined
                "
              >
                <option value="" disabled>
                  {{ t("accountManagement.selectRestaurant") }}
                </option>
                <option v-for="r in restaurants" :key="r.id" :value="r.id">
                  {{ r.name }}
                </option>
              </select>
              <p
                v-if="errors.restaurantId"
                id="account-restaurant-error"
                class="ui-field-error"
                role="alert"
              >
                {{ errors.restaurantId }}
              </p>
              <p class="mt-1 text-xs text-ios-secondary">
                {{ t("accountManagement.newShopHint") }}
                <router-link
                  :to="{ name: 'PlatformOnboardingApplications' }"
                  data-testid="account-management-new-shop-link"
                  class="ui-link !text-xs"
                >
                  {{ t("accountManagement.newShopLink") }}
                </router-link>
              </p>
            </div>
            <div>
              <label class="label" for="account-phone">
                {{ t("accountManagement.phone") }}
              </label>
              <input
                id="account-phone"
                v-model="ownerForm.phone"
                data-testid="account-management-owner-phone"
                type="tel"
                class="w-full"
                :placeholder="t('accountManagement.phonePlaceholder')"
              />
            </div>
          </template>

          <div v-else>
            <label class="label" for="account-tier">
              {{ t("accountManagement.adminTier") }}
            </label>
            <select
              id="account-tier"
              v-model="adminForm.adminTier"
              data-testid="account-management-admin-tier"
              class="w-full"
              aria-describedby="account-tier-hint"
            >
              <option v-for="tier in ADMIN_TIERS" :key="tier" :value="tier">
                {{ t(`accountManagement.adminTiers.${tier}`) }}
              </option>
            </select>
            <p id="account-tier-hint" class="mt-1 text-xs text-ios-secondary">
              {{ t(`accountManagement.adminTierHints.${adminForm.adminTier}`) }}
            </p>
          </div>

          <p v-if="submitError" class="ui-field-error" role="alert">
            {{ submitError }}
          </p>
          <button
            :data-testid="
              isOwnerTab ? 'account-management-owner-submit' : undefined
            "
            type="submit"
            class="btn-primary w-full sm:w-auto"
            :disabled="submitting"
          >
            {{
              submitting
                ? t("accountManagement.submitting")
                : isOwnerTab
                  ? t("accountManagement.submitOwner")
                  : t("accountManagement.submitAdmin")
            }}
          </button>
        </div>
      </form>

      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{
            isOwnerTab
              ? t("accountManagement.existingOwners")
              : t("accountManagement.existingAdmins")
          }}
        </h2>

        <LoadError
          v-if="rowsFailed"
          data-testid="account-management-load-error"
          :title="t('accountManagement.loadFailed')"
          @retry="reloadRows"
        />
        <div
          v-else-if="rowsLoading && !rows.length"
          class="space-y-3 p-4 pt-0"
          role="status"
          :aria-label="t('common.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-12" />
        </div>
        <div v-else-if="!rows.length" class="ui-empty-state">
          <Users aria-hidden="true" />
          <h3>
            {{
              isOwnerTab
                ? t("accountManagement.noOwners")
                : t("accountManagement.noAdmins")
            }}
          </h3>
        </div>

        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li
            v-for="user in rows"
            :key="user.id"
            class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
          >
            <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <div class="flex flex-wrap items-center gap-x-2">
                <span class="text-sm font-semibold">
                  {{ user.fullName || user.username }}
                </span>
                <span class="badge" :class="isActive(user) && 'badge-success'">
                  {{
                    isActive(user)
                      ? t("accountManagement.statusActive")
                      : t("accountManagement.statusInactive")
                  }}
                </span>
              </div>
              <p class="text-xs text-ios-secondary">
                <span>@{{ user.username }}</span>
                ·
                {{
                  isOwnerTab ? getRestaurantName(user.restaurantId) : user.email
                }}
              </p>
              <p class="text-xs text-ios-secondary">
                {{ t("accountManagement.createdAtCol") }}
                {{ formatDate(user.createdAt) }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2 sm:shrink-0">
              <span v-if="!isOwnerTab" data-testid="account-management-tier">
                <select
                  v-if="canManageAdmin(user)"
                  :value="user.adminTier ?? 'operator'"
                  data-testid="account-management-tier-select"
                  :disabled="tierWrites.isPending(String(user.id))"
                  :aria-label="`${user.username} / ${t('accountManagement.tierCol')}`"
                  @change="changeAdminTier(user, $event)"
                >
                  <option v-for="tier in ADMIN_TIERS" :key="tier" :value="tier">
                    {{ t(`accountManagement.adminTiers.${tier}`) }}
                  </option>
                </select>
                <span v-else class="text-sm text-ios-secondary">
                  {{
                    t(
                      `accountManagement.adminTiers.${user.adminTier ?? "operator"}`,
                    )
                  }}
                </span>
              </span>
              <button
                v-if="isOwnerTab || canManageAdmin(user)"
                type="button"
                data-testid="account-management-reset-password"
                class="btn-secondary btn-sm"
                @click="resetTarget = user"
              >
                <KeyRound class="h-4 w-4" aria-hidden="true" />
                {{ t("users.actions.resetPassword") }}
              </button>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <ResetPasswordModal
      :user="resetTarget"
      @close="resetTarget = null"
      @done="resetTarget = null"
    />
  </div>
</template>
