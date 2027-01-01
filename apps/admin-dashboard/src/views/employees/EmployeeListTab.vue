<template>
  <div class="ui-page">
    <dl class="ui-stat-strip grid-cols-3" data-testid="employee-stats">
      <div v-for="stat in rosterStats" :key="stat.label" class="ui-stat">
        <dt>{{ stat.label }}</dt>
        <dd class="ui-stat-value">{{ stat.value }}</dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <!-- Current staff vs departed -->
        <div class="ui-tabs">
          <button
            v-for="option in rosterOptions"
            :key="option.value"
            type="button"
            :aria-pressed="roster === option.value"
            @click="roster = option.value"
          >
            {{ option.label }}
          </button>
        </div>
        <div class="relative min-w-60 flex-1">
          <Search
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            id="employeelisttab-searchQuery"
            v-model="searchQuery"
            type="search"
            :placeholder="t('users.search.placeholder')"
            :aria-label="t('users.search.placeholder')"
            class="w-full pl-10"
          />
        </div>
        <select
          id="employeelisttab-roleFilter"
          v-model="roleFilter"
          :aria-label="t('users.table.role')"
        >
          <option value="">{{ t("users.search.allRoles") }}</option>
          <option
            v-for="option in roleOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
        <select
          id="employeelisttab-statusFilter"
          v-model="statusFilter"
          :aria-label="t('users.table.status')"
        >
          <option value="">{{ t("users.search.allStatuses") }}</option>
          <option value="active">{{ t("users.status.active") }}</option>
          <option value="inactive">{{ t("users.status.inactive") }}</option>
          <option value="suspended">{{ t("users.status.suspended") }}</option>
        </select>
      </div>

      <div
        v-if="rosterLoading && !filteredUsers.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 5" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="!filteredUsers.length && rosterError"
        :title="t('errors.loadUsersFailed')"
        :hint="rosterError"
        @retry="isArchivedRoster ? $emit('loadArchived') : $emit('refresh')"
      />

      <div v-else-if="!filteredUsers.length" class="ui-empty-state">
        <Users aria-hidden="true" />
        <h2>
          {{
            isArchivedRoster
              ? t("users.empty.archivedTitle")
              : t("users.empty.title")
          }}
        </h2>
        <p>
          {{
            isArchivedRoster
              ? t("users.empty.archivedDescription")
              : t("users.empty.description")
          }}
        </p>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary mt-2"
          data-testid="employee-clear-filters"
          @click="clearFilters"
        >
          {{ t("users.search.clear") }}
        </button>
      </div>

      <ul
        v-else-if="compact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
        data-testid="employee-cards"
      >
        <li
          v-for="user in paginatedUsers"
          :key="user.id"
          class="p-4"
          data-testid="employee-card"
        >
          <div class="flex items-center justify-between gap-3">
            <button
              type="button"
              class="ui-link min-w-0 truncate text-start"
              @click="navigateToDetail(user.id)"
            >
              {{ user.fullName || user.username }}
            </button>
            <span :class="statusBadge(user.status)">
              {{ statusText(user.status) }}
            </span>
          </div>
          <p class="truncate text-xs text-ios-secondary">
            {{ user.email || user.username }}
          </p>
          <p class="mt-1 text-sm">
            {{ roleText(user.role) }}
            <span class="text-ios-secondary">· {{ workText(user) }}</span>
          </p>
          <div class="-ms-3.5 mt-2 flex flex-wrap">
            <EmployeeRowActions
              v-bind="actionProps(user)"
              @edit="$emit('editUser', user)"
              @reset="handleResetPassword(user)"
              @toggle="handleToggleStatus(user)"
              @archive="handleArchive(user)"
              @restore="handleRestore(user)"
            />
          </div>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("users.table.info") }}</th>
              <th>{{ t("users.table.role") }}</th>
              <th>{{ t("users.table.status") }}</th>
              <th>{{ t("employees.table.workStatus") }}</th>
              <th>{{ t("users.table.lastLogin") }}</th>
              <th>
                <span class="sr-only">{{ t("users.table.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="user in paginatedUsers"
              :key="user.id"
              class="cursor-pointer"
              @click="navigateToDetail(user.id)"
            >
              <td>
                <button
                  type="button"
                  class="ui-link block max-w-52 truncate text-start"
                  @click.stop="navigateToDetail(user.id)"
                >
                  {{ user.fullName || user.username }}
                </button>
                <span
                  class="block max-w-52 truncate text-xs text-ios-secondary"
                >
                  {{ user.email || user.username }}
                </span>
              </td>
              <td class="whitespace-nowrap">{{ roleText(user.role) }}</td>
              <td>
                <span :class="statusBadge(user.status)">
                  {{ statusText(user.status) }}
                </span>
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ workText(user) }}
              </td>
              <td class="text-ios-secondary">
                {{
                  user.lastLoginAt
                    ? formatDateTime(user.lastLoginAt)
                    : t("users.table.neverLoggedIn")
                }}
              </td>
              <td @click.stop>
                <div class="flex justify-end whitespace-nowrap">
                  <EmployeeRowActions
                    v-bind="actionProps(user)"
                    @edit="$emit('editUser', user)"
                    @reset="handleResetPassword(user)"
                    @toggle="handleToggleStatus(user)"
                    @archive="handleArchive(user)"
                    @restore="handleRestore(user)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="currentPage"
        :pages="totalPages"
        :total="filteredUsers.length"
        test-id="employee"
        @change="currentPage = $event"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useEmployeeDisplay } from "@/composables/useEmployeeDisplay";
import ListPagination from "@/components/common/ListPagination.vue";
import type { Employee, EmployeeWithStatus } from "@/types/employee";
import type { UserId } from "@/types/api-user";
import { Search, Users } from "@lucide/vue";
import EmployeeRowActions from "@/components/employees/EmployeeRowActions.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useAuthStore } from "@/stores/auth";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const props = defineProps<{
  usersWithStatus?: EmployeeWithStatus[];
  archivedUsers?: EmployeeWithStatus[];
  isLoading?: boolean;
  archivedLoading?: boolean;
  loadError?: string | null;
  archivedError?: string | null;
  /** A row write is in flight; the status and remove buttons wait. */
  busy?: boolean;
}>();

const router = useRouter();
const { t } = useI18n();
const authStore = useAuthStore();
// Only the top admin tier may touch another admin's credentials (API-enforced).
const isAdministrator = computed(
  () => authStore.user?.adminTier === "administrator",
);
const { roleText, statusText } = useEmployeeDisplay();
const { formatDateTime } = useDateFormatter();

// Local filter state that operates on the passed-in prop
const searchQuery = ref("");
const roleFilter = ref("");
const statusFilter = ref("");

type Roster = "current" | "archived";
const roster = ref<Roster>("current");
const isArchivedRoster = computed(() => roster.value === "archived");
const rosterLoading = computed(() =>
  isArchivedRoster.value ? props.archivedLoading : props.isLoading,
);
const rosterError = computed(() =>
  isArchivedRoster.value ? props.archivedError : props.loadError,
);
const rosterOptions = computed<Array<{ value: Roster; label: string }>>(() => [
  { value: "current", label: t("users.roster.current") },
  { value: "archived", label: t("users.roster.archived") },
]);

// The departed list is a separate request, so it is only fetched when someone
// actually opens that side -- the roster and its counts stay the default.
watch(roster, (value) => {
  if (value === "archived") emit("loadArchived");
});

const filteredUsers = computed(() => {
  const source = isArchivedRoster.value
    ? props.archivedUsers
    : props.usersWithStatus;
  if (!source) return [];
  let filtered = source;
  if (searchQuery.value) {
    const q = searchQuery.value.toLowerCase();
    filtered = filtered.filter(
      (u) =>
        u.username?.toLowerCase().includes(q) ||
        u.fullName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q),
    );
  }
  if (roleFilter.value) {
    filtered = filtered.filter((u) => u.role === Number(roleFilter.value));
  }
  if (statusFilter.value) {
    filtered = filtered.filter((u) => u.status === statusFilter.value);
  }
  return filtered;
});

// Pagination
const currentPage = ref(1);
const pageSize = 15;

const totalPages = computed(() =>
  Math.ceil(filteredUsers.value.length / pageSize),
);

const paginatedUsers = computed(() => {
  const start = (currentPage.value - 1) * pageSize;
  return filteredUsers.value.slice(start, start + pageSize);
});

// Reset to page 1 when filters change
watch([searchQuery, roleFilter, statusFilter, roster], () => {
  currentPage.value = 1;
});

// Figures that help today; the counts per role sit in the role filter.
const rosterStats = computed(() => {
  const staff = props.usersWithStatus ?? [];
  // A failed load knows nothing, which is not the same as zero people.
  const unknown = Boolean(props.loadError) && !staff.length;
  const count = (of: (u: EmployeeWithStatus) => unknown) =>
    unknown ? "—" : staff.filter(of).length;
  return [
    {
      label: t("employees.attendance.totalActive"),
      value: count((u) => u.status === "active"),
    },
    {
      label: t("employees.stats.currentlyWorking"),
      value: count((u) => u.clockInStatus?.isClockedIn),
    },
    {
      label: t("employees.stats.onLeaveToday"),
      value: count((u) => u.leaveStatus?.isOnLeave),
    },
  ];
});

const roleOptions = computed(() => {
  const source =
    (isArchivedRoster.value ? props.archivedUsers : props.usersWithStatus) ??
    [];
  return [1, 2, 3, 4].map((role) => ({
    value: String(role),
    label: `${roleText(role)} (${source.filter((u) => u.role === role).length})`,
  }));
});

const hasFilters = computed(
  () => !!(searchQuery.value || roleFilter.value || statusFilter.value),
);
const clearFilters = () => {
  searchQuery.value = "";
  roleFilter.value = "";
  statusFilter.value = "";
};

// Account status by meaning: disabled is neutral, not an alarm.
const statusBadge = (status: string) => [
  "badge",
  status === "active" && "badge-success",
  status === "suspended" && "badge-warning",
];

const workText = (user: EmployeeWithStatus) =>
  user.clockInStatus?.isClockedIn
    ? t("employees.clockIn.working")
    : user.leaveStatus?.isOnLeave
      ? user.leaveStatus.leaveType || t("employees.clockIn.onLeave")
      : t("employees.clockIn.off");

const navigateToDetail = (id: UserId) => {
  router.push(`/dashboard/employees/${id}`);
};

const compact = useIsCompactViewport();
const actionProps = (user: Employee) => ({
  user,
  archived: isArchivedRoster.value,
  busy: props.busy,
  isAdministrator: isAdministrator.value,
});

const emit = defineEmits<{
  editUser: [user: Employee];
  refresh: [];
  resetPassword: [user: EmployeeWithStatus];
  toggleStatus: [user: EmployeeWithStatus];
  archiveUser: [user: EmployeeWithStatus];
  restoreUser: [user: EmployeeWithStatus];
  loadArchived: [];
}>();

const { confirm: confirmModal } = useConfirmModal();

const handleArchive = async (user: EmployeeWithStatus) => {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("users.actions.archive"),
    message: t("users.confirm.archive", { username: user.username }),
    confirmLabel: t("users.actions.archive"),
  });
  if (!confirmed) return;
  emit("archiveUser", user);
};

const handleRestore = async (user: EmployeeWithStatus) => {
  const confirmed = await confirmModal({
    type: "warning",
    title: t("users.actions.restore"),
    message: t("users.confirm.restore", { username: user.username }),
    confirmLabel: t("users.actions.restore"),
  });
  if (!confirmed) return;
  emit("restoreUser", user);
};

// The parent's password form is the confirmation; no separate dialog.
const handleResetPassword = (user: EmployeeWithStatus) => {
  emit("resetPassword", user);
};

// Disabling bumps the account's token version: the employee is signed out of
// every device at once (kitchen display, POS) mid-shift, and re-enabling does
// not bring those sessions back. That is not a one-tap action.
const handleToggleStatus = async (user: EmployeeWithStatus) => {
  if (user.status === "active") {
    const confirmed = await confirmModal({
      type: "danger",
      title: t("users.actions.disable"),
      message: t("users.confirm.disable", { username: user.username }),
      confirmLabel: t("users.actions.disable"),
    });
    if (!confirmed) return;
  }
  emit("toggleStatus", user);
};
</script>
