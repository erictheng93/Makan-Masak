<template>
  <div class="ui-page">
    <header v-if="!isDetail" class="ui-page-heading">
      <h1>{{ t("employees.title") }}</h1>
      <button type="button" class="btn-primary" @click="showModal = true">
        <Plus class="h-4 w-4" aria-hidden="true" />
        {{ t("users.addEmployee") }}
      </button>
      <p>{{ t("employees.subtitle") }}</p>
    </header>

    <nav v-if="!isDetail" class="ui-tabs" data-testid="employee-tabs">
      <router-link
        v-for="tab in tabs"
        :key="tab.name"
        :to="tab.path"
        :aria-current="isActiveTab(tab.path) ? 'page' : undefined"
      >
        {{ tab.label }}
        <span
          v-if="tab.badge"
          :data-testid="`tab-badge-${tab.name}`"
          class="badge badge-danger"
        >
          {{ tab.badge }}
        </span>
      </router-link>
    </nav>

    <router-view
      :users-with-status="employeeList.usersWithStatus.value"
      :archived-users="employeeList.archivedUsers.value"
      :is-loading="employeeList.isLoading.value"
      :archived-loading="employeeList.archivedLoading.value"
      :load-error="employeeList.error.value"
      :archived-error="employeeList.archivedError.value"
      :busy="rowBusy"
      @edit-user="editUser"
      @refresh="employeeList.fetchAll"
      @reset-password="handleResetPassword"
      @toggle-status="handleToggleStatus"
      @load-archived="employeeList.fetchArchivedUsers"
      @archive-user="handleArchiveUser"
      @restore-user="handleRestoreUser"
    />

    <!-- Employee Form Modal -->
    <EmployeeFormModal
      :is-open="showModal"
      :employee="editingEmployee"
      :saving="saving"
      :can-edit-wage="canEditWage"
      :field-errors="fieldErrors"
      @close="closeModal"
      @save="handleSave"
    />

    <ResetPasswordModal
      :user="resetTarget"
      @close="resetTarget = null"
      @done="resetTarget = null"
    />

    <AppDialog
      :open="createdLogin !== null"
      :title="t('users.created.title')"
      size="sm"
      persistent
      @close="createdLogin = null"
    >
      <template v-if="createdLogin">
        <p class="text-sm text-ios-secondary">{{ t("users.created.hint") }}</p>
        <dl class="mt-4 space-y-3 text-sm" data-testid="created-login">
          <div v-for="row in loginRows" :key="row.label">
            <dt class="text-ios-secondary">{{ row.label }}</dt>
            <dd class="font-medium [overflow-wrap:anywhere]">
              {{ row.value }}
            </dd>
          </div>
        </dl>
      </template>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          data-testid="created-login-copy"
          @click="copyLogin"
        >
          {{ t("users.created.copy") }}
        </button>
        <button
          type="button"
          class="btn-primary"
          data-testid="created-login-done"
          autofocus
          @click="createdLogin = null"
        >
          {{ t("users.created.done") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useEmployeeList } from "@/composables/useEmployeeList";
import { useAsyncAction } from "@/composables/useAsyncAction";
import { useAuthStore } from "@/stores/auth";
import { api } from "@/services/api";
import {
  leavesService,
  LEAVE_REQUESTS_CHANGED,
} from "@/services/leavesService";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import EmployeeFormModal from "@/components/employees/EmployeeFormModal.vue";
import ResetPasswordModal from "@/components/employees/ResetPasswordModal.vue";
import type { Employee, EmployeeFormData } from "@/types/employee";
import { UserRole } from "@/types";
import { extractApiErrorCode, markErrorHandled } from "@/utils/errorHandler";
import { isRecord } from "@makanmasak/shared/utils/unknown";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { Plus } from "@lucide/vue";

const route = useRoute();
// One person's pages are child routes and bring their own heading and tabs.
const isDetail = computed(() => Boolean(route.params?.id));
const { t } = useI18n();
const toast = useToast();
const employeeList = useEmployeeList();
const authStore = useAuthStore();

// The API only accepts and returns the wage for owners and platform admins.
const canEditWage = computed(
  () => authStore.isAdminRole || authStore.userRole === UserRole.OWNER,
);
const showModal = ref(false);
const editingEmployee = ref<Employee | null>(null);
const pendingLeaveCount = ref(0);

// Tabs
const tabs = computed(() => [
  {
    name: "list",
    path: "/dashboard/employees",
    label: t("employees.tabs.list"),
    badge: undefined,
  },
  {
    name: "scheduling",
    path: "/dashboard/employees/scheduling",
    label: t("employees.tabs.scheduling"),
    badge: undefined,
  },
  {
    name: "leaves",
    path: "/dashboard/employees/leaves",
    label: t("employees.tabs.leaves"),
    badge: pendingLeaveCount.value,
  },
  {
    name: "attendance",
    path: "/dashboard/employees/attendance",
    label: t("employees.tabs.attendance"),
    badge: undefined,
  },
]);

const isActiveTab = (path: string) => {
  // Exact match for list tab (don't match attendance or :id routes)
  if (path === "/dashboard/employees") {
    return route.path === "/dashboard/employees";
  }
  return route.path === path || route.path.startsWith(path + "/");
};

// Modal handlers
const editUser = (user: Employee) => {
  editingEmployee.value = user;
  fieldErrors.value = {};
  showModal.value = true;
};

const closeModal = () => {
  fieldErrors.value = {};
  showModal.value = false;
  editingEmployee.value = null;
};

const saving = ref(false);
const fieldErrors = ref<Record<string, string>>({});
const FORM_FIELDS = ["username", "password", "fullName", "email"];

// The new employee's login, shown once. Held in memory only.
const createdLogin = ref<{
  url: string;
  username: string;
  password: string;
} | null>(null);
const loginRows = computed(() => [
  { label: t("users.created.url"), value: createdLogin.value?.url },
  {
    label: t("users.modal.usernameLabel"),
    value: createdLogin.value?.username,
  },
  {
    label: t("users.modal.passwordLabel"),
    value: createdLogin.value?.password,
  },
]);
const copyLogin = async () => {
  try {
    await navigator.clipboard.writeText(
      loginRows.value.map((row) => `${row.label}: ${row.value}`).join("\n"),
    );
    toast.success(t("users.created.copied"));
  } catch {
    toast.error(t("users.created.copyFailed"));
  }
};

// Staff cannot sign in from a shop-less page (usernames are per shop), so give
// the owner the link to hand the new employee. Best effort: never blocks.
const announceSignInLink = async (form: EmployeeFormData) => {
  let slug = authStore.user?.loginSlug ?? null;
  if (!slug && authStore.restaurantId) {
    try {
      const res = await api.get<{ loginSlug?: string | null }>(
        `/restaurants/${authStore.restaurantId}`,
      );
      slug = res.data?.data?.loginSlug ?? null;
    } catch {
      /* the plain success path below still runs */
    }
  }
  if (!slug) {
    toast.success(t("users.success.created"));
    return;
  }
  createdLogin.value = {
    url: `${window.location.origin}/s/${slug}`,
    username: form.username,
    password: form.password,
  };
};

const handleSave = async (form: EmployeeFormData, isEdit: boolean) => {
  if (saving.value) return;
  saving.value = true;
  fieldErrors.value = {};
  try {
    if (isEdit && editingEmployee.value) {
      await employeeList.updateUser(editingEmployee.value, form);
    } else {
      await employeeList.createUser(form);
      void announceSignInLink(form);
    }
    closeModal();
    if (!isEdit) {
      void employeeList
        .accrueLeaveBalances()
        .catch(() => toast.error(t("leaves.messages.initFailed")));
    }
  } catch (error: unknown) {
    // 後端驗證失敗會在信封的 details 帶逐欄訊息：對得上表單欄位的顯示在欄位下，
    // 其餘（或沒有 details）才用 toast。
    const envelope =
      isRecord(error) &&
      isRecord(error.response) &&
      isRecord(error.response.data)
        ? error.response.data.error
        : undefined;
    const details = isRecord(envelope) ? envelope.details : undefined;
    const unmapped: string[] = [];
    const mapped: Record<string, string> = {};
    for (const d of Array.isArray(details) ? details : []) {
      if (!isRecord(d) || typeof d.message !== "string") continue;
      if (typeof d.field === "string" && FORM_FIELDS.includes(d.field)) {
        mapped[d.field] ??= d.message;
      } else {
        unmapped.push(d.message);
      }
    }
    const code = extractApiErrorCode(error);
    if (code === "USERNAME_TAKEN") {
      mapped.username = t("users.errors.usernameTaken");
    }
    fieldErrors.value = mapped;

    if (code === "CURRENCY_PRECISION") {
      toast.error(t("users.errors.hourlyRatePrecision"));
      return;
    }

    // Shown under the field: the interceptor's toast would only repeat it.
    if (Object.keys(mapped).length > 0) markErrorHandled(error);

    if (Object.keys(mapped).length === 0 || unmapped.length > 0) {
      toast.error(
        unmapped.length > 0
          ? unmapped.join("\n")
          : resolveUserFacingError(error, t, {
              fallbackKey: "users.errors.saveFailed",
            }).message,
      );
    }
  } finally {
    saving.value = false;
  }
};

const resetTarget = ref<Employee | null>(null);
const handleResetPassword = (user: Employee) => {
  resetTarget.value = user;
};

const archiveAction = useAsyncAction(
  (user: Employee) => employeeList.archiveUser(user.id),
  { fallbackError: t("users.errors.archiveFailed") },
);
const restoreAction = useAsyncAction(
  (user: Employee) => employeeList.restoreUser(user.id),
  { fallbackError: t("users.errors.restoreFailed") },
);
const statusAction = useAsyncAction(
  (userId: Employee["id"], isActive: boolean) =>
    employeeList.setUserActive(userId, isActive),
  { fallbackError: t("users.errors.toggleFailed") },
);

// Row buttons that write stay disabled while any of them is in flight.
const rowBusy = computed(
  () =>
    archiveAction.pending.value ||
    restoreAction.pending.value ||
    statusAction.pending.value,
);

const handleArchiveUser = async (user: Employee) => {
  if ((await archiveAction.run(user)) !== undefined) {
    toast.success(t("users.success.archived", { username: user.username }));
  }
};

const handleRestoreUser = async (user: Employee) => {
  if ((await restoreAction.run(user)) !== undefined) {
    toast.success(t("users.success.restored", { username: user.username }));
  }
};

// The list tab confirms a disable first. No Undo here: disabling signs the
// employee out everywhere, and re-enabling would not restore those sessions,
// so an "Undo" would promise more than it does.
const handleToggleStatus = async (user: Employee) => {
  const next = user.status !== "active";
  if ((await statusAction.run(user.id, next)) === undefined) return;
  toast.success(
    t(next ? "users.success.enabled" : "users.success.disabled", {
      username: user.username,
    }),
  );
};

async function loadPendingLeaveCount() {
  try {
    const restaurantId = authStore.restaurantId;
    if (restaurantId) {
      pendingLeaveCount.value = await leavesService.getRequestCount(
        String(restaurantId),
        "pending",
      );
    }
  } catch {
    // silently ignore errors fetching leave count
  }
}

// Employees file requests from their own screen while this page is open, and
// the leaves tab below approves them, so the badge cannot be counted once.
const pendingLeavePoller = createVisibilityAwarePoller({
  intervalMs: 60_000,
  onTick: loadPendingLeaveCount,
});

onMounted(() => {
  employeeList.fetchAll();
  void loadPendingLeaveCount();
  pendingLeavePoller.start();
  window.addEventListener(LEAVE_REQUESTS_CHANGED, loadPendingLeaveCount);
});
onBeforeUnmount(() => {
  pendingLeavePoller.stop();
  window.removeEventListener(LEAVE_REQUESTS_CHANGED, loadPendingLeaveCount);
});
</script>
