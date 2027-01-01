<template>
  <div class="ui-page max-w-3xl">
    <header class="ui-page-heading">
      <h1>{{ t("leaves.myLeaves") }}</h1>
      <!-- Disabled rather than opening a dialog whose type selector would be
           empty: leave type is required there, so the submit button could
           never enable and the dialog gave no clue why (#307). -->
      <button
        type="button"
        data-testid="my-leaves-apply"
        :disabled="leaveTypes.length === 0"
        :aria-describedby="noTypes ? 'my-leaves-apply-reason' : undefined"
        class="btn-primary"
        @click="showRequestDialog = true"
      >
        {{ t("leaves.request.new") }}
      </button>
      <p>{{ t("myLeaves.subtitle") }}</p>
      <p v-if="noTypes" id="my-leaves-apply-reason">
        {{ t("myLeaves.noTypes") }}
        <RouterLink
          v-if="canManageTypes"
          data-testid="my-leaves-create-type"
          class="ui-link inline-flex min-h-11 items-center"
          :to="{ path: '/dashboard/employees/leaves', query: { tab: 'types' } }"
        >
          {{ t("leaves.manage.createType") }}
        </RouterLink>
      </p>
    </header>

    <!-- Page-level error (module gate, session, network) -->
    <LoadError
      v-if="loadError"
      class="ui-panel"
      data-testid="my-leaves-error"
      :title="t('leaves.messages.loadFailed')"
      :hint="loadError"
      @retry="loadAll"
    />

    <!-- ── My leave balances ────────────────────────────── -->
    <section v-if="isKnown" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("leaves.balance.title") }}
      </h2>

      <div
        v-if="loading && !balances.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 2" :key="n" class="ui-skeleton h-12" />
      </div>

      <div
        v-else-if="balances.length === 0"
        data-testid="my-leaves-no-balances"
        class="ui-empty-state"
      >
        <CalendarIcon aria-hidden="true" />
        <h3>{{ t("myLeaves.noBalances") }}</h3>
        <p>{{ t("myLeaves.noBalancesHint") }}</p>
      </div>

      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="balance in balances"
          :key="balance.id"
          data-testid="my-leave-balance"
          class="flex items-center justify-between gap-3 p-4"
        >
          <div class="min-w-0">
            <p class="text-sm font-semibold">
              {{ balance.leaveType?.name || t("leaves.balance.unknownType") }}
              <span
                v-if="balance.leaveType?.isPaid"
                class="badge ms-1 align-middle"
              >
                {{ t("employees.leave.paid") }}
              </span>
            </p>
            <p class="text-xs text-ios-secondary">
              {{ t("leaves.balance.used") }}: {{ balance.usedDays }}
              <span v-if="balance.pendingDays > 0" class="text-ios-orange">
                · {{ t("leaves.balance.pending") }}: {{ balance.pendingDays }}
              </span>
            </p>
          </div>
          <p class="shrink-0 tabular-nums">
            <span class="text-2xl font-semibold">
              {{ balance.remainingDays }}
            </span>
            <span class="text-sm text-ios-secondary">
              / {{ balance.totalDays }} {{ t("leaves.balance.days") }}
            </span>
          </p>
        </li>
      </ul>
    </section>

    <!-- ── My leave requests ────────────────────────────── -->
    <section v-if="isKnown" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("leaves.request.myRequests") }}
      </h2>

      <p
        v-if="!loading && myRequests.length === 0"
        data-testid="my-leaves-empty"
        class="p-4 pt-0 text-sm text-ios-secondary"
      >
        {{ t("leaves.list.noRequests") }}
      </p>

      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="request in myRequests"
          :key="request.id"
          data-testid="my-leave-request"
          :data-status="request.status"
          class="p-4"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="min-w-0 text-sm font-semibold">
              {{ request.leaveType?.name || t("leaves.balance.unknownType") }}
            </span>
            <span :class="leaveStatusBadge(request.status)">
              {{ t(`leaves.status.${request.status}`) }}
            </span>
          </div>
          <p class="text-xs text-ios-secondary">
            {{ formatDateRange(request.startDate, request.endDate) }} ·
            {{ request.totalDays }} {{ t("leaves.balance.days") }}
          </p>
          <p class="mt-1 text-sm [overflow-wrap:anywhere]">
            {{ request.reason }}
          </p>
          <p v-if="request.rejectionReason" class="mt-1 text-sm text-ios-red">
            {{ t("myShifts.rejectionReason") }}: {{ request.rejectionReason }}
          </p>
          <p
            v-if="request.cancellationReason"
            class="mt-1 text-sm text-ios-secondary"
          >
            {{ t("myLeaves.cancellationReason") }}:
            {{ request.cancellationReason }}
          </p>

          <!-- Cancel: a reason is mandatory (cancelLeaveRequestSchema), so
               the input is the action rather than a follow-up prompt. -->
          <template v-if="canCancel(request)">
            <button
              v-if="cancellingId !== request.id"
              type="button"
              data-testid="my-leave-cancel-open"
              class="btn-ghost btn-sm -ms-3.5 mt-1 text-ios-red"
              @click="openCancel(request.id)"
            >
              {{ t("myLeaves.cancelRequest") }}
            </button>

            <div v-else class="mt-3">
              <label :for="`cancel-reason-${request.id}`" class="label">
                {{ t("leaveActions.cancelReasonPrompt") }}
              </label>
              <input
                :id="`cancel-reason-${request.id}`"
                v-model="cancelReason"
                :aria-invalid="!!cancelError"
                :aria-describedby="
                  cancelError ? `cancel-error-${request.id}` : undefined
                "
                type="text"
                maxlength="500"
                data-testid="my-leave-cancel-reason"
                class="w-full"
                @keydown.enter="submitCancel"
                @keydown.esc="closeCancel"
              />
              <p
                v-if="cancelError"
                :id="`cancel-error-${request.id}`"
                role="alert"
                class="ui-field-error"
              >
                {{ cancelError }}
              </p>
              <div class="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  class="btn-ghost btn-sm"
                  @click="closeCancel"
                >
                  {{ t("myLeaves.dismiss") }}
                </button>
                <button
                  type="button"
                  data-testid="my-leave-cancel-confirm"
                  :disabled="submitting || !cancelReason.trim()"
                  class="btn-danger btn-sm"
                  @click="submitCancel"
                >
                  {{ t("myLeaves.confirmCancel") }}
                </button>
              </div>
            </div>
          </template>
        </li>
      </ul>
    </section>

    <LeaveRequestDialog
      :is-open="showRequestDialog"
      :leave-types="leaveTypes"
      :balances="balances"
      :submitting="filing"
      @close="showRequestDialog = false"
      @submit="submitRequest"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * Employee-facing leave self-service (#344).
 *
 * `LeavesTab` under /dashboard/employees is the manager surface and is gated
 * ADMIN/OWNER by its parent route, so before this page a chef, service crew or
 * cashier had no leave UI at all -- they could not see a balance, file a
 * request, or withdraw one. The API had always been built for them: the list,
 * detail and cancel handlers each carry an explicit "not a manager, so only
 * your own request" branch that nothing could reach. This is the same
 * self-service shape as MyShiftsView (#320) and needs no new endpoint.
 *
 * The dead LeaveView.vue this replaces mixed self-service with an approval
 * queue and a calendar that duplicated LeavesTab, and pushed to a
 * /dashboard/leaves/:id route that never existed. Neither is reproduced here:
 * a request row already carries everything that detail page would have shown.
 */
import { fetchAllPages } from "@/utils/fetchAllPages";
import { computed, onMounted, ref } from "vue";
import { useToast } from "vue-toastification";
import { CalendarIcon } from "@heroicons/vue/24/outline";
import { leaveStatusBadge } from "@/components/leaves/leaveStatus";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { UserRole } from "@/types";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { leavesService } from "@/services/leavesService";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import LeaveRequestDialog from "@/components/leaves/LeaveRequestDialog.vue";
import type { LeaveRequestFormData } from "@/components/leaves/LeaveRequestDialog.vue";
import type { LeaveBalance, LeaveRequest } from "@/services/leavesService";

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();
const { formatDateRange } = useDateFormatter();

const loading = ref(true);
const loadError = ref("");
const submitting = ref(false);
const showRequestDialog = ref(false);
const filing = ref(false);

const leaveTypes = ref<Awaited<ReturnType<typeof leavesService.getLeaveTypes>>>(
  [],
);
const balances = ref<LeaveBalance[]>([]);
const myRequests = ref<LeaveRequest[]>([]);

const cancellingId = ref<number | null>(null);
const cancelReason = ref("");
const cancelError = ref("");

/** After a failed first load, "none" would be a guess. */
const isKnown = computed(
  () => !loadError.value || balances.value.length + myRequests.value.length > 0,
);
const noTypes = computed(
  () => !loading.value && isKnown.value && !leaveTypes.value.length,
);
const restaurantId = computed(() => authStore.restaurantId || "");
const employeeId = computed(() => authStore.user?.id ?? "");
const canManageTypes = computed(
  () => authStore.isAdminRole || authStore.userRole === UserRole.OWNER,
);

/** Local YYYY-MM-DD — startDate is a calendar date, so UTC would shift it. */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * Mirrors LeaveService.cancelLeaveRequest: pending always, approved only while
 * it has not started — cancelling a started approved leave would refund days
 * already taken. The server decides "today" in the shop's timezone (#329),
 * which the browser cannot know, so this only hides an action that is certain
 * to be refused; a borderline one still goes to the server and surfaces its
 * message.
 */
function canCancel(request: LeaveRequest): boolean {
  if (request.status === "pending") return true;
  return request.status === "approved" && request.startDate > today();
}

let latestLoad = 0;

async function loadAll() {
  const load = ++latestLoad;
  if (!restaurantId.value || !employeeId.value) {
    loading.value = false;
    loadError.value = t("myShifts.noRestaurant");
    return;
  }

  loading.value = true;
  loadError.value = "";

  try {
    // employeeId is passed explicitly: the API pins it to the session user for
    // roles 2-4, but a manager opening their own page would otherwise get the
    // whole restaurant's requests.
    const [types, requests, ownBalances] = await Promise.all([
      leavesService.getLeaveTypes(restaurantId.value),
      fetchAllPages((page, limit) =>
        leavesService.getRequests(restaurantId.value!, {
          employeeId: employeeId.value,
          page,
          limit,
        }),
      ),
      leavesService.getBalances({
        employeeId: employeeId.value,
        year: new Date().getFullYear(),
      }),
    ]);

    if (load !== latestLoad) return;
    leaveTypes.value = types;
    myRequests.value = [...requests].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    balances.value = ownBalances;
  } catch (err) {
    if (load !== latestLoad) return;
    loadError.value = resolveUserFacingError(err, t, {
      fallbackKey: "leaves.messages.loadFailed",
    }).message;
  } finally {
    if (load === latestLoad) loading.value = false;
  }
}

async function submitRequest(formData: LeaveRequestFormData) {
  if (filing.value) return;
  const leaveTypeId = Number(formData.leaveTypeId);
  if (!Number.isFinite(leaveTypeId)) {
    toast.error(t("leaves.manage.selectValidType"));
    return;
  }

  filing.value = true;
  try {
    const created = await leavesService.createRequest(restaurantId.value, {
      leaveTypeId,
      startDate: formData.startDate,
      endDate: formData.endDate,
      // A period per end of the range: a single "period" key is not in the
      // endpoint's schema, so Zod strips it and every half day is filed as a
      // full day (#330).
      startPeriod: formData.startPeriod || "full",
      endPeriod: formData.endPeriod || "full",
      reason: formData.reason,
      // Forwarded for the same reason LeavesTab forwards it: the dialog's
      // documentation link is dropped on the floor otherwise (#343).
      attachmentUrl: formData.attachmentUrl,
    });
    showRequestDialog.value = false;
    toast.success(t("leaves.messages.submitSuccess"));
    // Show the reply at once; the reload brings the balances up to date.
    const leaveType = leaveTypes.value.find((type) => type.id === leaveTypeId);
    myRequests.value = [
      { ...created, leaveType } as LeaveRequest,
      ...myRequests.value,
    ];
    void loadAll();
  } catch (err) {
    toast.error(
      resolveUserFacingError(err, t, {
        fallbackKey: "leaves.messages.submitFailed",
      }).message,
    );
  } finally {
    filing.value = false;
  }
}

function openCancel(requestId: number) {
  cancellingId.value = requestId;
  cancelReason.value = "";
  cancelError.value = "";
}

function closeCancel() {
  cancellingId.value = null;
  cancelReason.value = "";
  cancelError.value = "";
}

async function submitCancel() {
  const requestId = cancellingId.value;
  const reason = cancelReason.value.trim();
  if (requestId === null || !reason || submitting.value) return;

  submitting.value = true;
  cancelError.value = "";
  try {
    await leavesService.cancelRequest(requestId, reason);
    closeCancel();
    toast.success(t("leaves.messages.cancelSuccess"));
    myRequests.value = myRequests.value.map((r) =>
      r.id === requestId
        ? { ...r, status: "cancelled", cancellationReason: reason }
        : r,
    );
    void loadAll();
  } catch (err) {
    cancelError.value = resolveUserFacingError(err, t, {
      fallbackKey: "leaves.messages.cancelFailed",
    }).message;
    toast.error(cancelError.value);
  } finally {
    submitting.value = false;
  }
}

onMounted(loadAll);
</script>
