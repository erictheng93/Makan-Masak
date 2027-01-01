<template>
  <div class="ui-page">
    <div class="ui-toolbar justify-between">
      <div class="ui-tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          :data-testid="`leaves-tab-${tab.key}`"
          :aria-selected="activeTab === tab.key"
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
          <span
            v-if="tab.key === 'queue' && pendingCount > 0"
            class="badge badge-danger"
          >
            {{ pendingCount }}
          </span>
        </button>
      </div>
      <!-- Disabled rather than opening a dialog whose type selector would be
           empty. Leave type is required there, so the submit button could
           never enable and the dialog gave no clue why (#307). -->
      <button
        type="button"
        data-testid="leaves-apply"
        class="btn-secondary"
        :disabled="!canApply"
        :aria-describedby="noTypes ? 'leaves-apply-reason' : undefined"
        @click="showRequestDialog = true"
      >
        <Plus class="h-4 w-4" aria-hidden="true" />
        {{ t("leaves.manage.apply") }}
      </button>
      <p
        v-if="noTypes"
        id="leaves-apply-reason"
        class="basis-full text-xs text-ios-secondary sm:text-end"
      >
        {{ t("leaves.manage.noTypesHint") }}
        <button
          v-if="activeTab !== 'types'"
          type="button"
          data-testid="leaves-go-create-type"
          class="btn-ghost btn-sm"
          @click="activeTab = 'types'"
        >
          {{ t("leaves.manage.createType") }}
        </button>
      </p>
    </div>

    <div
      v-if="isLoading && !loaded"
      class="ui-panel space-y-3 p-4"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 4" :key="n" class="ui-skeleton h-14" />
    </div>

    <div
      v-else-if="error"
      role="alert"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
    >
      <p class="text-sm text-ios-red">{{ error }}</p>
      <button type="button" class="btn-secondary" @click="loadData">
        {{ t("leaves.manage.retry") }}
      </button>
    </div>

    <template v-else>
      <LeaveApprovalQueue
        v-if="activeTab === 'queue'"
        :requests="pendingRequests"
        :balances="balances"
        :team-leaves="allRequests"
        :schedule-count="scheduleCount"
        :staffing-threshold="STAFFING_THRESHOLD"
        :is-busy="isRequestBusy"
        @approve="handleApprove"
        @reject="handleReject"
      />

      <LeaveHistoryList
        v-else-if="activeTab === 'history'"
        :requests="allRequests"
        :leave-types="visibleTypes"
      />

      <LeaveBalanceOverview
        v-else-if="activeTab === 'balance'"
        :balances="balances"
        :employees="employeeList"
        :busy="isAccruing"
        @accrue="handleAccrue"
      />

      <!-- Leave types. The routes behind this have always existed; with
           nothing calling them a new tenant had no way to create the first
           type, and without one no leave request could be submitted (#307). -->
      <template v-else>
        <section class="ui-panel">
          <div
            v-if="noTypes"
            data-testid="leaves-no-types"
            class="ui-empty-state"
          >
            <CalendarOff aria-hidden="true" />
            <h2>{{ t("leaves.manage.noTypes") }}</h2>
            <p>{{ t("leaves.manage.noTypesHint") }}</p>
          </div>

          <ul v-else class="divide-y divide-ios-separator">
            <li
              v-for="type in visibleTypes"
              :key="type.id"
              data-testid="leave-type-row"
              class="flex items-center justify-between gap-3 p-4"
            >
              <div class="min-w-0">
                <p class="text-sm font-semibold">
                  {{ type.name }}
                  <span class="ms-2 text-xs font-normal text-ios-secondary">
                    {{ type.code }}
                  </span>
                </p>
                <p class="text-xs text-ios-secondary">
                  {{
                    t(`leaves.manage.accrual${accrualLabel(type.accrualType)}`)
                  }}
                  · {{ type.accrualAmount }}
                </p>
              </div>
              <button
                type="button"
                :data-testid="`leave-type-delete-${type.id}`"
                class="btn-ghost btn-sm text-ios-red"
                @click="handleDeleteType(type)"
              >
                {{ t("common.delete") }}
              </button>
            </li>
          </ul>
        </section>

        <form
          class="ui-panel space-y-4 p-4 sm:p-6"
          @submit.prevent="handleCreateType"
        >
          <h2 class="text-base font-semibold">
            {{ t("leaves.manage.createType") }}
          </h2>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label for="leavestab-field-1" class="label">
                {{ t("leaves.manage.code") }}
              </label>
              <input
                id="leavestab-field-1"
                v-model="typeForm.code"
                data-testid="leave-type-code"
                required
                maxlength="20"
                class="w-full"
                aria-describedby="leavestab-code-hint"
              />
              <p
                id="leavestab-code-hint"
                class="mt-1 text-xs text-ios-secondary"
              >
                {{ t("leaves.manage.codeHint") }}
              </p>
            </div>
            <div>
              <label for="leavestab-field-2" class="label">
                {{ t("leaves.manage.name") }}
              </label>
              <input
                id="leavestab-field-2"
                v-model="typeForm.name"
                data-testid="leave-type-name"
                required
                maxlength="50"
                class="w-full"
              />
            </div>
            <div>
              <label for="leavestab-field-3" class="label">
                {{ t("leaves.manage.accrualType") }}
              </label>
              <select
                id="leavestab-field-3"
                v-model="typeForm.accrualType"
                data-testid="leave-type-accrual"
                class="w-full"
              >
                <option value="yearly">
                  {{ t("leaves.manage.accrualYearly") }}
                </option>
                <option value="monthly">
                  {{ t("leaves.manage.accrualMonthly") }}
                </option>
                <option value="none">
                  {{ t("leaves.manage.accrualNone") }}
                </option>
              </select>
            </div>
            <div>
              <label for="leavestab-field-4" class="label">
                {{ t("leaves.manage.accrualAmount") }}
              </label>
              <input
                id="leavestab-field-4"
                v-model.number="typeForm.accrualAmount"
                data-testid="leave-type-amount"
                type="number"
                min="0"
                step="0.5"
                class="w-full"
              />
            </div>
          </div>
          <label class="flex items-center justify-between gap-3 text-sm">
            {{ t("leaves.manage.requiresApproval") }}
            <input
              v-model="typeForm.requiresApproval"
              data-testid="leave-type-requires-approval"
              type="checkbox"
              role="switch"
              class="ui-switch"
            />
          </label>
          <div class="flex justify-end">
            <button
              type="submit"
              data-testid="leave-type-save"
              :disabled="isSavingType"
              class="btn-primary"
            >
              {{ isSavingType ? t("common.saving") : t("leaves.manage.save") }}
            </button>
          </div>
        </form>
      </template>
    </template>

    <LeaveRequestDialog
      :is-open="showRequestDialog"
      :leave-types="leaveTypes"
      :balances="myBalances"
      :submitting="submitting"
      @close="showRequestDialog = false"
      @submit="handleLeaveRequest"
    />
  </div>
</template>

<script setup lang="ts">
import { schedulingService } from "@/services/schedulingService";
import { toLocalDateStr } from "@/utils/dateUtils";
import { fetchAllPages } from "@/utils/fetchAllPages";
import { ref, computed, onMounted } from "vue";
import { useRoute } from "vue-router";
import { CalendarOff, Plus } from "@lucide/vue";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useAuthStore } from "@/stores/auth";
import { t } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import {
  leavesService,
  notifyLeaveRequestsChanged,
} from "@/services/leavesService";
import { api as apiClient } from "@/services/api";
import { useEmployeeList } from "@/composables/useEmployeeList";
import LeaveApprovalQueue from "@/components/leaves/LeaveApprovalQueue.vue";
import { useRowWrites } from "@/composables/useRowWrites";
import LeaveHistoryList from "@/components/leaves/LeaveHistoryList.vue";
import LeaveBalanceOverview from "@/components/leaves/LeaveBalanceOverview.vue";
import LeaveRequestDialog from "@/components/leaves/LeaveRequestDialog.vue";
import type { LeaveRequestFormData } from "@/components/leaves/LeaveRequestDialog.vue";
import type {
  LeaveRequest,
  LeaveBalance,
  LeaveType,
} from "@/services/leavesService";

const STAFFING_THRESHOLD = 3;

type TabKey = "queue" | "history" | "balance" | "types";

const tabs = computed<Array<{ key: TabKey; label: string }>>(() => [
  { key: "queue", label: t("leaves.manage.queue") },
  { key: "history", label: t("leaves.manage.history") },
  { key: "balance", label: t("leaves.manage.balance") },
  { key: "types", label: t("leaves.manage.types") },
]);

const authStore = useAuthStore();
const toast = useToast();
const { confirm } = useConfirmModal();
const { users, fetchUsers } = useEmployeeList();

// My Leaves links an owner straight to the type form with ?tab=types.
const activeTab = ref<TabKey>(
  useRoute()?.query.tab === "types" ? "types" : "queue",
);
const isLoading = ref(false);
const error = ref<string | null>(null);
const loaded = ref(false);
const writes = useRowWrites<`request:${number}` | `type:${number}`>();
const isRequestBusy = (id: number) => writes.isPending(`request:${id}`);
const isAccruing = ref(false);
const submitting = ref(false);
const showRequestDialog = ref(false);

const leaveTypes = ref<LeaveType[]>([]);
const balances = ref<LeaveBalance[]>([]);
const allRequests = ref<LeaveRequest[]>([]);
// Rostered people per day; a day with no roster has no entry.
const scheduleCount = ref<Record<string, number>>({});

// The dialog always files for the signed-in user, so it must only ever see
// that user's balances -- `balances` holds the whole restaurant's.
const myBalances = computed(() => {
  const me = authStore.user?.id;
  if (!me) return [];
  return balances.value.filter((b) => String(b.employeeId) === String(me));
});

/** A type being deleted is hidden at once, and comes back if that fails. */
const visibleTypes = computed(() =>
  leaveTypes.value.filter((type) => !writes.isPending(`type:${type.id}`)),
);
const canApply = computed(() => visibleTypes.value.length > 0);
/** Only a list that did load can be said to be empty. */
const noTypes = computed(() => loaded.value && !canApply.value);

const showError = (e: unknown, fallbackKey: string) =>
  toast.error(resolveUserFacingError(e, t, { fallbackKey }).message);

const pendingRequests = computed(() =>
  allRequests.value.filter((r) => r.status === "pending"),
);

const pendingCount = computed(() => pendingRequests.value.length);

const employeeList = computed(() =>
  users.value.map((u) => ({
    id: u.id,
    name: u.fullName || u.username,
  })),
);

const typeForm = ref({
  code: "",
  name: "",
  accrualType: "yearly" as "yearly" | "monthly" | "none",
  accrualAmount: 0,
  requiresApproval: true,
});
const isSavingType = ref(false);

function accrualLabel(accrualType: LeaveType["accrualType"]) {
  return accrualType === "yearly"
    ? "Yearly"
    : accrualType === "monthly"
      ? "Monthly"
      : "None";
}

const handleCreateType = async () => {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId || isSavingType.value) return;

  isSavingType.value = true;
  try {
    // The code column is uppercase letters and underscores only, and the
    // server rejects anything else. Normalise here so an owner typing
    // "annual leave" gets ANNUAL_LEAVE rather than a validation error naming
    // a regex.
    const created = await writes.track(() =>
      leavesService.createLeaveType(String(restaurantId), {
        ...typeForm.value,
        code: typeForm.value.code
          .trim()
          .toUpperCase()
          .replace(/[^A-Z_]+/g, "_")
          .replace(/^_+|_+$/g, ""),
        name: typeForm.value.name.trim(),
      }),
    );
    typeForm.value = {
      code: "",
      name: "",
      accrualType: "yearly",
      accrualAmount: 0,
      requiresApproval: true,
    };
    leaveTypes.value = [...leaveTypes.value, created];
    toast.success(t("leaves.manage.typeCreated"));
    void loadData();
  } catch (e) {
    showError(e, "leaves.manage.createFailed");
  } finally {
    isSavingType.value = false;
  }
};

const handleDeleteType = async (type: LeaveType) => {
  const confirmed = await confirm({
    title: t("common.delete"),
    message: t("leaves.manage.deleteConfirm", { name: type.name }),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;
  await writes.run(`type:${type.id}`, async () => {
    try {
      await writes.track(() => leavesService.deleteLeaveType(type.id));
    } catch (e) {
      showError(e, "leaves.manage.deleteFailed");
      return;
    }
    leaveTypes.value = leaveTypes.value.filter((t) => t.id !== type.id);
    toast.success(t("leaves.manage.typeDeleted"));
    void loadData();
  });
};

const loadData = async () => {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;

  isLoading.value = true;
  error.value = null;

  try {
    const [types, recent, pending, allBalances] = await writes.read(() =>
      Promise.all([
        leavesService.getLeaveTypes(restaurantId),
        leavesService.getRequests(restaurantId),
        // The list is newest-first and paged, so an old pending request would
        // drop off the first page and could never be approved.
        fetchAllPages((page, limit) =>
          leavesService.getRequests(restaurantId, {
            status: "pending",
            page,
            limit,
          }),
        ),
        leavesService.getRestaurantBalances(String(restaurantId)),
      ]),
    );
    leaveTypes.value = types;
    mergeRequests([...recent, ...pending]);
    balances.value = allBalances;
    loaded.value = true;
  } catch (e) {
    error.value = resolveUserFacingError(e, t, {
      fallbackKey: "leaves.messages.loadFailed",
    }).message;
    console.error("Failed to load leaves data:", e);
  } finally {
    isLoading.value = false;
  }
  await loadConflictContext(String(restaurantId));
};

function mergeRequests(requests: LeaveRequest[]) {
  allRequests.value = [...new Map(requests.map((r) => [r.id, r])).values()];
}

function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}

/** Who is rostered and who is already off around the pending requests. */
async function loadConflictContext(restaurantId: string) {
  scheduleCount.value = {};
  const pending = pendingRequests.value;
  if (pending.length === 0) return;
  // The card's timeline shows 3 days either side of the first day.
  const startDate = shiftDay(pending.map((r) => r.startDate).sort()[0], -3);
  const endDate = pending
    .flatMap((r) => [r.endDate, shiftDay(r.startDate, 3)])
    .sort()
    .reverse()[0];

  try {
    const [schedules, approved] = await Promise.all([
      fetchAllPages((page, limit) =>
        schedulingService
          .getSchedules({ restaurantId, startDate, endDate, page, limit })
          .then((response) => response.data),
      ),
      fetchAllPages((page, limit) =>
        leavesService.getRequests(restaurantId, {
          status: "approved",
          startDate,
          endDate,
          page,
          limit,
        }),
      ),
    ]);
    const people: Record<string, Set<string>> = {};
    for (const s of schedules) {
      if (s.status === "cancelled" || s.status === "no_show") continue;
      (people[s.workDate] ??= new Set()).add(String(s.employeeId));
    }
    scheduleCount.value = Object.fromEntries(
      Object.entries(people).map(([day, ids]) => [day, ids.size]),
    );
    mergeRequests([...allRequests.value, ...approved]);
  } catch (e) {
    // silent-catch-ok: the queue stays usable without the staffing hints
    console.error("Failed to load roster for leave conflicts:", e);
  }
}

/** A decision moves balance days on the server. */
function refreshBalances() {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;
  writes
    .read(() => leavesService.getRestaurantBalances(String(restaurantId)))
    .then((value) => (balances.value = value))
    .catch((e) => console.error("Failed to refresh leave balances:", e));
}

const handleApprove = (requestId: number) =>
  writes.run(`request:${requestId}`, async () => {
    try {
      await writes.track(() => leavesService.approveRequest(requestId));
      notifyLeaveRequestsChanged();
      const req = allRequests.value.find((r) => r.id === requestId);
      if (req) req.status = "approved";
      toast.success(t("leaves.messages.approveSuccess"));
      refreshBalances();
    } catch (e) {
      console.error("Failed to approve request:", e);
      showError(e, "leaves.messages.approveFailed");
      await loadData();
    }
  });

const handleReject = (requestId: number, reason?: string) =>
  writes.run(`request:${requestId}`, async () => {
    try {
      await writes.track(() => leavesService.rejectRequest(requestId, reason));
      notifyLeaveRequestsChanged();
      const req = allRequests.value.find((r) => r.id === requestId);
      if (req) {
        req.status = "rejected";
        if (reason) req.rejectionReason = reason;
      }
      toast.success(t("leaves.messages.rejectSuccess"));
      refreshBalances();
    } catch (e) {
      console.error("Failed to reject request:", e);
      showError(e, "leaves.messages.rejectFailed");
      await loadData();
    }
  });

const handleLeaveRequest = async (formData: LeaveRequestFormData) => {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId || submitting.value) return;

  const leaveTypeId =
    typeof formData.leaveTypeId === "number"
      ? formData.leaveTypeId
      : Number(formData.leaveTypeId);
  if (!Number.isFinite(leaveTypeId)) {
    toast.error(t("leaves.manage.selectValidType"));
    return;
  }

  submitting.value = true;
  try {
    const created = await writes.track(() =>
      leavesService.createRequest(String(restaurantId), {
        leaveTypeId,
        startDate: formData.startDate,
        endDate: formData.endDate,
        // The endpoint takes a period per end of the range; a single "period"
        // key is not in its schema, so Zod stripped it and every half-day
        // request was filed as a full day (#330).
        startPeriod: formData.startPeriod || "full",
        endPeriod: formData.endPeriod || "full",
        reason: formData.reason,
        // The dialog used to hand over File[] that nothing forwarded, so every
        // documented request was filed with attachment_url = null (#343). The
        // column is a single URL; pass it through, omitted when blank.
        attachmentUrl: formData.attachmentUrl,
      }),
    );
    notifyLeaveRequestsChanged();
    showRequestDialog.value = false;
    toast.success(t("leaves.messages.submitSuccess"));
    // The reply is the bare row; add the names the lists show.
    const me = users.value.find((u) => u.id === created.employeeId);
    mergeRequests([
      {
        ...created,
        leaveType: leaveTypes.value.find((type) => type.id === leaveTypeId),
        employee: me && { id: me.id, fullName: me.fullName || me.username },
      } as LeaveRequest,
      ...allRequests.value,
    ]);
    void loadData();
  } catch (e) {
    showError(e, "leaves.messages.submitFailed");
  } finally {
    submitting.value = false;
  }
};

const handleAccrue = async () => {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId || isAccruing.value) return;
  isAccruing.value = true;
  try {
    await apiClient.post(`/leaves/${restaurantId}/balances/accrue`, {
      year: new Date().getFullYear(),
    });
    await loadData();
  } catch (e) {
    showError(e, "leaves.messages.initFailed");
  } finally {
    isAccruing.value = false;
  }
};

onMounted(() => {
  // Both can run concurrently — loadData no longer depends on users being loaded
  fetchUsers();
  loadData();
});
</script>
