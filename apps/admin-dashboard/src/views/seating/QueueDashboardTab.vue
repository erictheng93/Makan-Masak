<template>
  <div class="ui-page">
    <div
      v-if="error && queueItems.length"
      class="ui-panel ui-toolbar justify-between p-4"
      role="alert"
    >
      <p class="text-sm text-ios-red">{{ error }}</p>
      <button type="button" class="btn-secondary" @click="refreshQueue">
        {{ t("common.retry") }}
      </button>
    </div>

    <div class="grid items-start gap-6 lg:grid-cols-5">
      <section class="ui-panel lg:col-span-3">
        <div class="space-y-3 p-4">
          <div class="ui-toolbar justify-between">
            <h2 class="text-base font-semibold">{{ t("queue.queueList") }}</h2>
            <div class="flex gap-2">
              <button
                type="button"
                class="btn-secondary"
                data-testid="queue-add"
                @click="addToQueue"
              >
                <PlusIcon class="h-4 w-4" aria-hidden="true" />
                {{ t("queue.manualAdd") }}
              </button>
              <button
                type="button"
                class="btn-ghost btn-icon"
                :aria-label="t('common.refresh')"
                :title="t('common.refresh')"
                @click="refreshQueue"
              >
                <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <button
            type="button"
            class="btn-primary btn-lg w-full"
            data-testid="queue-call-next"
            :disabled="calling || !hasWaiting"
            @click="callNextCustomer"
          >
            <BellIcon class="h-5 w-5" aria-hidden="true" />
            {{ t("queue.callNext") }}
          </button>
        </div>

        <div
          v-if="!loaded"
          class="space-y-3 p-4 pt-0"
          role="status"
          :aria-label="t('common.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-16" />
        </div>

        <LoadError
          v-else-if="error && !queueItems.length"
          :title="error"
          :busy="loading"
          @retry="refreshQueue"
        />

        <div v-else-if="!sortedQueue.length" class="ui-empty-state">
          <UsersIcon aria-hidden="true" />
          <h3>{{ t("queue.noCustomers") }}</h3>
          <p>{{ t("queue.noCustomersHint") }}</p>
        </div>

        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li
            v-for="item in sortedQueue"
            :key="item.id"
            class="flex items-start gap-4 p-4"
          >
            <span class="min-w-16 shrink-0 text-2xl font-semibold tabular-nums">
              {{ item.queueDisplay || item.queueNumber }}
            </span>
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-x-2">
                <span class="font-semibold [overflow-wrap:anywhere]">
                  {{ partyName(item) }}
                </span>
                <span v-if="item.priority > 0" class="badge badge-warning">
                  VIP
                </span>
                <span
                  v-if="item.status !== 'waiting'"
                  :class="['badge', item.status === 'called' && 'badge-info']"
                >
                  {{ getStatusText(item.status) }}
                </span>
                <span v-if="heldTable(item)" class="text-sm font-semibold">
                  {{ t("queue.heldTable", { table: heldTable(item)!.number }) }}
                </span>
              </p>
              <p class="text-sm">
                {{ item.partySize }} {{ t("queue.people") }} ·
                <span :class="waitTone(item)">
                  {{ t("queue.waitingFor") }} {{ getWaitTime(item.joinedAt) }}
                  {{ t("queue.minutesShort") }}
                </span>
              </p>
              <p v-if="item.customerPhone" class="text-sm">
                <a class="ui-link" :href="`tel:${item.customerPhone}`">{{
                  item.customerPhone
                }}</a>
              </p>
              <p
                v-if="item.specialRequests || item.notes"
                class="text-sm text-ios-secondary [overflow-wrap:anywhere]"
              >
                {{ item.specialRequests || item.notes }}
              </p>
            </div>
            <button
              v-if="item.status === 'waiting'"
              type="button"
              class="btn-secondary shrink-0"
              :data-testid="`queue-call-${item.id}`"
              :disabled="calling"
              @click="callCustomer(item)"
            >
              {{ t("queue.call") }}
            </button>
            <div
              v-else-if="item.status === 'called'"
              class="flex shrink-0 flex-col gap-2 sm:flex-row-reverse"
            >
              <button
                type="button"
                class="btn-primary"
                :data-testid="`queue-seat-${item.id}`"
                :disabled="isPending(item.id)"
                @click="seatCustomer(item)"
              >
                {{ t("queue.assignSeat") }}
              </button>
              <button
                type="button"
                class="btn-ghost"
                :data-testid="`queue-expire-${item.id}`"
                :disabled="isPending(item.id)"
                @click="expireTicket(item)"
              >
                {{ t("waitingList.expire") }}
              </button>
            </div>
          </li>
        </ul>
      </section>

      <section class="ui-panel lg:col-span-2">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">{{ t("queue.tableStatus") }}</h2>
          <div class="ui-tabs">
            <button
              v-for="view in tableViews"
              :key="view.value"
              type="button"
              :aria-pressed="tableViewFilter === view.value"
              @click="tableViewFilter = view.value"
            >
              {{ view.label }}
            </button>
          </div>
        </div>
        <p
          v-if="tablesFailed && !tablesKnown"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("common.loadFailed") }}
        </p>
        <div
          v-else
          class="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2 p-4 pt-0"
        >
          <component
            :is="table.status === 'occupied' ? 'button' : 'div'"
            v-for="table in filteredTables"
            :key="table.id"
            :type="table.status === 'occupied' ? 'button' : undefined"
            :data-testid="
              table.status === 'occupied'
                ? `release-table-${table.id}`
                : undefined
            "
            class="flex min-w-0 flex-col items-center justify-center rounded-xl p-2 text-center"
            :class="
              table.status === 'occupied' ? 'bg-ios-orange-soft' : 'bg-ios-bg'
            "
            @click="table.status === 'occupied' && releaseTable(table)"
          >
            <span class="max-w-full font-semibold [overflow-wrap:anywhere]">
              {{ table.number }}
            </span>
            <span class="text-xs text-ios-secondary">
              {{ table.capacity }} {{ t("queue.seats") }}
            </span>
            <span
              v-if="table.status === 'occupied'"
              class="text-xs font-semibold text-ios-orange"
            >
              {{ t("queue.releaseTable") }}
              <template v-if="table.occupiedSince">
                · {{ getWaitTime(table.occupiedSince) }}
                {{ t("queue.minutesShort") }}
              </template>
            </span>
            <span
              v-else-if="table.status === 'maintenance'"
              class="text-xs text-ios-secondary"
            >
              {{ t("tables.status.maintenance") }}
            </span>
          </component>
        </div>
      </section>
    </div>

    <AppDialog
      :open="showAddDialog"
      :title="t('queue.addToQueue')"
      form
      persistent
      @close="closeAddDialog"
      @submit="submitAddToQueue"
    >
      <div class="space-y-4">
        <div>
          <label class="label" for="queue-name">{{
            t("queue.customerName")
          }}</label>
          <input
            id="queue-name"
            v-model="newQueueItem.customerName"
            type="text"
            class="input"
            required
            autofocus
          />
        </div>
        <div>
          <label class="label" for="queue-phone">{{
            t("queue.contactPhone")
          }}</label>
          <input
            id="queue-phone"
            v-model="newQueueItem.customerPhone"
            type="tel"
            class="input"
            required
            :aria-invalid="phoneError"
            @input="phoneError = false"
          />
          <p v-if="phoneError" class="ui-field-error" role="alert">
            {{ t("waitingList.invalidPhone") }}
          </p>
        </div>
        <div>
          <label class="label" for="queue-party">{{
            t("queue.partySize")
          }}</label>
          <select
            id="queue-party"
            v-model.number="newQueueItem.partySize"
            class="input"
          >
            <option v-for="n in 12" :key="n" :value="n">
              {{ n }} {{ t("queue.people") }}
            </option>
          </select>
          <p
            v-if="largestTable && newQueueItem.partySize > largestTable"
            class="mt-1 text-sm text-ios-orange"
            role="status"
          >
            {{ t("waitingList.overLargestTable", { count: largestTable }) }}
          </p>
        </div>
        <div>
          <label class="label" for="queue-requests">{{
            t("queue.specialRequests")
          }}</label>
          <textarea
            id="queue-requests"
            v-model="newQueueItem.specialRequests"
            rows="3"
            class="input"
            :placeholder="t('queue.specialRequestsPlaceholder')"
          />
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="closeAddDialog">
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn-primary" :disabled="submitting">
          {{ submitting ? t("common.submitting") : t("queue.addToQueueBtn") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted } from "vue";
import {
  UsersIcon,
  ArrowPathIcon,
  PlusIcon,
  BellIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { queueService, type QueueItem } from "@/services/queueService";
import { WaitingListService } from "@/services/waitingListService";
import { useRealtimeQueue } from "@/composables/useRealtimeQueue";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useAuthStore } from "@/stores/auth";
import { api, unwrapApiData } from "@/services/api";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { notifySeatingChanged } from "./seatingEvents";
import { useRowWrites } from "@/composables/useRowWrites";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { markErrorHandled } from "@/utils/errorHandler";
import { parseUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const authStore = useAuthStore();
useRealtimeQueue();
const { run, isPending, track, read } = useRowWrites<string>();

interface Table {
  id: string;
  number: string;
  capacity: number;
  status: "available" | "occupied" | "maintenance";
  occupiedSince: string | null;
}

const tableViewFilter = ref("all");
const showAddDialog = ref(false);
const queueItems = ref<QueueItem[]>([]);
const tables = ref<Table[]>([]);
const loading = ref(false);
const loaded = ref(false);
const calling = ref(false);
const submitting = ref(false);
const error = ref<string | null>(null);

const emptyForm = () => ({
  customerName: "",
  customerPhone: "",
  partySize: 2,
  specialRequests: "",
});
const newQueueItem = ref(emptyForm());

const isCalled = (item: QueueItem) => item.status === "called";
const sortedQueue = computed(() =>
  [...queueItems.value].sort(
    (a, b) =>
      Number(isCalled(b)) - Number(isCalled(a)) ||
      b.priority - a.priority ||
      new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime(),
  ),
);
const hasWaiting = computed(() =>
  queueItems.value.some((item) => item.status === "waiting"),
);

const tablesKnown = ref(false);
const tablesFailed = ref(false);
/** No figure until the tables have loaded: "0 free" would be a claim. */
const countTables = (status: Table["status"]) =>
  tablesKnown.value
    ? tables.value.filter((table) => table.status === status).length
    : "";
const tableViews = computed(() => [
  {
    value: "available",
    label: `${t("queue.available")} ${countTables("available")}`,
  },
  {
    value: "occupied",
    label: `${t("queue.occupied")} ${countTables("occupied")}`,
  },
  { value: "all", label: t("queue.all") },
]);
const filteredTables = computed(() =>
  tables.value.filter(
    (table) =>
      tableViewFilter.value === "all" || table.status === tableViewFilter.value,
  ),
);

const largestTable = computed(() =>
  Math.max(
    0,
    ...tables.value
      .filter((table) => table.status !== "maintenance")
      .map((table) => table.capacity),
  ),
);

const getWaitTime = (since: string) =>
  Math.floor((Date.now() - new Date(since).getTime()) / 60_000);

// shortcut: fixed thresholds; use the queue's maxWaitTime setting if shops ask.
const waitTone = (item: QueueItem) => {
  const minutes = getWaitTime(item.joinedAt);
  if (minutes >= 30) return "font-semibold text-ios-red";
  if (minutes >= 15) return "font-semibold text-ios-orange";
  return "";
};

const partyName = (item: QueueItem) =>
  item.customerName ||
  t("queue.customerNumber", {
    number: item.queueDisplay || item.queueNumber,
  });

const heldTable = (item: QueueItem) =>
  tables.value.find((table) => table.id === String(item.assignedTableId));

const STATUS_KEYS: Record<string, string> = { no_show: "noShow" };
const getStatusText = (status: string) =>
  t(`queue.status.${STATUS_KEYS[status] ?? status}`);

const fetchTables = async () => {
  if (!authStore.restaurantId) return;

  try {
    const response = await read(() =>
      api.get("/tables", {
        restaurantId: authStore.restaurantId,
        limit: 100,
      }),
    );
    const data = unwrapApiData<Array<Record<string, unknown>>>(response);
    if (!Array.isArray(data)) return;
    tables.value = data
      .map((row) => ({
        id: String(row.id),
        number: String(row.number || row.tableNumber || row.id),
        capacity: Number(row.capacity) || 4,
        status: (row.isActive === false
          ? "maintenance"
          : row.isOccupied
            ? "occupied"
            : "available") as Table["status"],
        occupiedSince: row.occupiedAt
          ? new Date(row.occupiedAt as string | number).toISOString()
          : null,
      }))
      .sort((a, b) => a.number.localeCompare(b.number));
    tablesKnown.value = true;
    tablesFailed.value = false;
  } catch (err) {
    console.error("Failed to fetch tables:", err);
    tablesFailed.value = true;
  }
};

const refreshQueue = async () => {
  if (!authStore.restaurantId) return;

  loading.value = true;
  try {
    const [queueData] = await Promise.all([
      read(() => queueService.getQueue(authStore.restaurantId!)),
      fetchTables(),
    ]);
    queueItems.value = queueData;
    error.value = null;
  } catch (err) {
    error.value = t("queue.alerts.refreshFailed");
    console.error("Failed to refresh queue:", err);
  } finally {
    loading.value = false;
    loaded.value = true;
  }
};

/** The call answer has only the ticket's new state, so keep what we know. */
const markCalled = (called: QueueItem) => {
  queueItems.value = queueItems.value.map((item) =>
    item.id === called.id
      ? {
          ...item,
          status: "called",
          assignedTableId: called.assignedTableId,
        }
      : item,
  );
};

const call = async (target?: QueueItem) => {
  if (!authStore.restaurantId || calling.value) return;

  calling.value = true;
  try {
    const result = await track(() =>
      queueService.callNext(authStore.restaurantId!, {
        specificQueueId: target?.id,
      }),
    );
    if (result.success && result.data) {
      markCalled(result.data);
      const item = queueItems.value.find((i) => i.id === result.data!.id);
      toast.success(
        t("queue.alerts.called", {
          name:
            (target ?? item)
              ? partyName((target ?? item)!)
              : result.data.queueDisplay,
        }),
      );
      if (result.skipped?.length) {
        const list = result.skipped
          .map(
            ({ queueDisplay, partySize }) =>
              `${queueDisplay} ${t("waitingList.noTableFor", { count: partySize })}`,
          )
          .join("、");
        toast.warning(t("waitingList.skipped", { list }));
      }
      notifySeatingChanged();
    } else {
      toast.error(result.error || t("queue.alerts.callFailed"));
    }
  } catch (err) {
    const { code } = parseUserFacingError(err);
    const details = (
      err as {
        response?: { data?: { error?: { details?: { partySize?: number } } } };
      }
    ).response?.data?.error?.details;
    toast.error(
      code === "NO_TABLE_AVAILABLE"
        ? t("waitingList.noTableFor", {
            count: details?.partySize ?? target?.partySize ?? 0,
          })
        : t("queue.alerts.callRetry"),
    );
    console.error("Failed to call customer:", err);
  } finally {
    calling.value = false;
  }
};

const callNextCustomer = () => call();
const callCustomer = (item: QueueItem) => call(item);

// The table was assigned when the party was called; seating uses that one.
const seatCustomer = (item: QueueItem) =>
  run(item.id, async () => {
    const assigned = heldTable(item);
    const params = { name: partyName(item), table: assigned?.number ?? "" };
    const confirmed = await confirmModal({
      type: "warning",
      title: t("queue.assignSeat"),
      message: t(
        assigned ? "queue.seatConfirmAtTable" : "queue.seatConfirm",
        params,
      ),
      confirmLabel: t("queue.confirmAssignment"),
    });
    if (!confirmed) return;

    try {
      const result = await track(() =>
        queueService.seatCustomer(item.id, {
          tableId: Number(item.assignedTableId),
        }),
      );
      if (!result.success) {
        toast.error(result.error || t("queue.alerts.seatFailed"));
        return;
      }
      queueItems.value = queueItems.value.filter((i) => i.id !== item.id);
      const table = heldTable(item);
      if (table) {
        table.status = "occupied";
        table.occupiedSince = new Date().toISOString();
      }
      toast.success(t("queue.alerts.seatSuccess"));
      notifySeatingChanged();
    } catch (err) {
      toast.error(t("queue.alerts.seatRetry"));
      console.error("Failed to seat customer:", err);
    }
  });

// Nothing expires a party that never came, and its table stays held until then.
const expireTicket = (item: QueueItem) =>
  run(item.id, async () => {
    const prompt = t("waitingList.expirePrompt");
    const confirmed = await confirmModal({
      type: "danger",
      title: t("waitingList.expireTitle"),
      message: item.hasPaidPreOrder
        ? `${prompt} ${t("waitingList.paidPreOrderWarning")}`
        : prompt,
      confirmLabel: t("waitingList.expireAction"),
    });
    if (!confirmed) return;

    try {
      await track(() => WaitingListService.expireWaiting(item.id));
      queueItems.value = queueItems.value.filter((i) => i.id !== item.id);
      toast.success(t("waitingList.expireSuccess"));
      notifySeatingChanged();
    } catch (err) {
      toast.error(t("waitingList.expireError"));
      console.error("Failed to expire ticket:", err);
    }
  });

const releaseTable = (table: Table) =>
  run(`table:${table.id}`, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("queue.releaseTable"),
      message: t("queue.releaseConfirm", { number: table.number }),
      confirmLabel: t("queue.releaseTable"),
    });
    if (!confirmed) return;

    const find = () => tables.value.find((row) => row.id === table.id);
    const row = find();
    if (!row) return;
    const { status, occupiedSince } = row;
    row.status = "available";
    row.occupiedSince = null;
    try {
      await track(() => api.post(`/tables/${table.id}/release`));
      toast.success(t("queue.alerts.cleanDone", { number: table.number }));
      notifySeatingChanged();
    } catch (err) {
      const current = find();
      if (current?.status === "available") {
        current.status = status;
        current.occupiedSince = occupiedSince;
      }
      toast.error(t("queue.alerts.cleanFailed"));
      console.error("Failed to release table:", err);
    }
  });

const phoneError = ref(false);
const confirmDiscard = useDiscardGuard();

const addToQueue = () => {
  newQueueItem.value = emptyForm();
  phoneError.value = false;
  showAddDialog.value = true;
};

const closeAddDialog = async () => {
  const { customerName, customerPhone, specialRequests } = newQueueItem.value;
  const dirty = Boolean(customerName || customerPhone || specialRequests);
  if (await confirmDiscard(dirty)) showAddDialog.value = false;
};

const submitAddToQueue = async () => {
  const form = newQueueItem.value;
  const restaurantId = authStore.restaurantId;
  if (!restaurantId || submitting.value) return;
  if (!form.customerName || !form.customerPhone) return;

  submitting.value = true;
  try {
    const result = await track(() =>
      queueService.joinQueue({
        restaurantId,
        customerName: form.customerName,
        customerPhone: form.customerPhone,
        partySize: form.partySize,
        specialRequests: form.specialRequests || undefined,
        queueType: "walkin",
      }),
    );

    if (result.success && result.data?.alreadyJoined) {
      // The same phone already holds a ticket: nothing was added.
      toast.warning(
        t("waitingList.alreadyJoined", {
          number: result.data.queueDisplay ?? result.data.queueNumber,
          name: (result.data as { customerName?: string }).customerName ?? "",
          count: (result.data as { partySize?: number }).partySize ?? 0,
        }),
      );
    } else if (result.success && result.data) {
      showAddDialog.value = false;
      toast.success(
        t("queue.alerts.addedToQueue", {
          number: result.data.queueDisplay ?? result.data.queueNumber,
          minutes: result.data.estimatedWaitMinutes,
        }),
      );
      await refreshQueue();
      notifySeatingChanged();
    } else {
      toast.error(result.error || t("queue.alerts.addFailed"));
    }
  } catch (err) {
    if (parseUserFacingError(err).code === "INVALID_PHONE_FORMAT") {
      phoneError.value = true;
      markErrorHandled(err);
      return;
    }
    toast.error(t("queue.alerts.addRetry"));
    console.error("Failed to add to queue:", err);
  } finally {
    submitting.value = false;
  }
};

// A bare setInterval here was never cleared, so it kept polling after the tab
// was left and stacked another timer on every return.
const queuePoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: () => {
    if (loading.value) return;
    return refreshQueue();
  },
});

onMounted(() => {
  queuePoller.start();
  return refreshQueue();
});
onBeforeUnmount(() => queuePoller.stop());
</script>
