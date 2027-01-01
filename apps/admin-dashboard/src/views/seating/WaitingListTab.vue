<template>
  <div class="ui-page">
    <section class="ui-panel">
      <div class="ui-toolbar justify-between p-4">
        <h2 class="text-base font-semibold">{{ t("waitingList.queue") }}</h2>
        <div class="ui-toolbar">
          <button
            type="button"
            class="btn-secondary"
            data-testid="waiting-add"
            @click="openAddDialog"
          >
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t("waitingList.addCustomer") }}
          </button>
          <button
            type="button"
            class="btn-primary"
            :disabled="batchCalling"
            @click="batchCallNext"
          >
            <Bell class="h-4 w-4" aria-hidden="true" />
            {{
              batchCalling
                ? t("waitingList.calling")
                : t("waitingList.callNext")
            }}
          </button>
        </div>
      </div>

      <!-- The phone filter matches the whole number, so it waits for Enter. -->
      <form class="ui-toolbar px-4 pb-4" @submit.prevent="applyFilters">
        <select
          v-model="filters.status"
          :aria-label="t('waitingList.filter.status')"
          class="max-sm:w-full"
          @change="applyFilters"
        >
          <option value="">{{ t("waitingList.filter.allStatus") }}</option>
          <option v-for="status in STATUSES" :key="status" :value="status">
            {{ getStatusText(status) }}
          </option>
        </select>
        <div class="relative min-w-36 flex-1">
          <Search
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model="filters.phone"
            type="search"
            inputmode="tel"
            :placeholder="t('waitingList.filter.enterPhone')"
            :aria-label="t('waitingList.filter.phone')"
            class="w-full pl-10"
          />
        </div>
        <button type="submit" class="btn-secondary">
          {{ t("common.search") }}
        </button>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-ghost"
          @click="resetFilters"
        >
          {{ t("seating.clearFilters") }}
        </button>
        <button
          type="button"
          class="btn-ghost btn-icon"
          :aria-label="t('common.refresh')"
          :title="t('common.refresh')"
          @click="loadWaitingList"
        >
          <RefreshCw class="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      <div
        v-if="loading && !waitingList.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 5" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="loadFailed && !waitingList.length"
        :title="t('waitingList.loadError')"
        @retry="loadWaitingList"
      />

      <div v-else-if="!waitingList.length" class="ui-empty-state">
        <Users aria-hidden="true" />
        <h3>{{ t("waitingList.noQueue") }}</h3>
        <p>
          {{ t(hasFilters ? "seating.noMatches" : "waitingList.emptyHint") }}
        </p>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary mt-2"
          @click="resetFilters"
        >
          {{ t("seating.clearFilters") }}
        </button>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li v-for="entry in waitingList" :key="entry.id" class="p-4">
          <div class="flex items-center justify-between gap-3">
            <p class="min-w-0 truncate">
              <span class="text-xl font-semibold tabular-nums">{{
                formatQueueNumber(entry)
              }}</span>
              <span class="ml-2 font-medium">{{ entry.customerName }}</span>
              <span v-if="heldTable(entry)" class="ml-2 text-sm font-semibold">
                {{ t("queue.heldTable", { table: heldTable(entry) }) }}
              </span>
            </p>
            <span :class="statusBadge(entry.status)">
              {{ getStatusText(entry.status) }}
            </span>
          </div>
          <p class="text-sm">
            {{ entry.partySize }} {{ t("waitingList.people") }} ·
            <a class="ui-link" :href="`tel:${entry.customerPhone}`">{{
              entry.customerPhone
            }}</a>
          </p>
          <p class="text-xs text-ios-secondary">
            {{ formatTime(entry.createdAt) }} {{ t("waitingList.joinedAt") }}
            <template v-if="entry.estimatedWaitMinutes">
              ·
              {{
                t("waitingList.estimatedWaitMinutes", {
                  minutes: entry.estimatedWaitMinutes,
                })
              }}
            </template>
          </p>
          <div class="mt-3 flex flex-wrap gap-2 empty:hidden">
            <button
              v-if="nextStep(entry)"
              type="button"
              class="btn-primary flex-1"
              :disabled="isPending(entry.id)"
              @click="nextStep(entry)!.run()"
            >
              {{ nextStep(entry)!.label }}
            </button>
            <button
              v-if="entry.status === 'called'"
              type="button"
              class="btn-secondary flex-1"
              :disabled="isPending(entry.id)"
              @click="markExpired(entry)"
            >
              {{ t("waitingList.expire") }}
            </button>
            <button
              v-if="canCancel(entry)"
              type="button"
              class="btn-secondary text-ios-red"
              :disabled="isPending(entry.id)"
              @click="cancelEntry(entry)"
            >
              {{ t("waitingList.cancel") }}
            </button>
          </div>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("waitingList.queueNumber") }}</th>
              <th>{{ t("waitingList.customerName") }}</th>
              <th class="text-end">{{ t("waitingList.partySize") }}</th>
              <th class="text-end">{{ t("waitingList.estimatedWait") }}</th>
              <th>{{ t("common.status") }}</th>
              <th>{{ t("waitingList.joinedAt") }}</th>
              <th>
                <span class="sr-only">{{ t("common.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in waitingList" :key="entry.id">
              <td class="text-lg font-semibold">
                {{ formatQueueNumber(entry) }}
              </td>
              <td>
                <p class="font-medium">{{ entry.customerName }}</p>
                <p class="text-ios-secondary">{{ entry.customerPhone }}</p>
              </td>
              <td class="text-end">{{ entry.partySize }}</td>
              <td class="text-end whitespace-nowrap">
                {{
                  entry.estimatedWaitMinutes
                    ? `${entry.estimatedWaitMinutes} ${t("reservation.minutes")}`
                    : "–"
                }}
              </td>
              <td>
                <span :class="statusBadge(entry.status)">
                  {{ getStatusText(entry.status) }}
                </span>
                <p v-if="heldTable(entry)" class="mt-1 text-sm font-semibold">
                  {{ t("queue.heldTable", { table: heldTable(entry) }) }}
                </p>
              </td>
              <td class="text-ios-secondary">
                {{ formatTime(entry.createdAt) }}
              </td>
              <td>
                <div class="flex items-center justify-end gap-1">
                  <button
                    v-if="nextStep(entry)"
                    type="button"
                    class="btn-secondary btn-sm whitespace-nowrap"
                    :disabled="isPending(entry.id)"
                    @click="nextStep(entry)!.run()"
                  >
                    {{ nextStep(entry)!.label }}
                  </button>
                  <button
                    v-if="entry.status === 'called'"
                    type="button"
                    class="btn-ghost btn-sm whitespace-nowrap"
                    :disabled="isPending(entry.id)"
                    @click="markExpired(entry)"
                  >
                    {{ t("waitingList.expire") }}
                  </button>
                  <button
                    v-if="canCancel(entry)"
                    type="button"
                    class="btn-ghost btn-icon text-ios-red"
                    :title="t('waitingList.cancel')"
                    :aria-label="t('waitingList.cancel')"
                    :disabled="isPending(entry.id)"
                    @click="cancelEntry(entry)"
                  >
                    <X class="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="pagination.page"
        :pages="Math.ceil(pagination.total / pagination.limit)"
        :total="pagination.total"
        test-id="waiting"
        @change="goToPage"
      />
    </section>

    <AppDialog
      :open="showAddDialog"
      :title="t('waitingList.addCustomer')"
      form
      persistent
      @close="closeAddDialog"
      @submit="addToQueue"
    >
      <div class="space-y-4">
        <div>
          <label class="label" for="waiting-name">{{
            t("waitingList.customerNameRequired")
          }}</label>
          <input
            id="waiting-name"
            v-model="form.customerName"
            type="text"
            class="input"
            required
            autofocus
          />
        </div>
        <div>
          <label class="label" for="waiting-phone">{{
            t("waitingList.customerPhoneRequired")
          }}</label>
          <input
            id="waiting-phone"
            v-model="form.customerPhone"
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
          <label class="label" for="waiting-party">{{
            t("waitingList.partySizeRequired")
          }}</label>
          <input
            id="waiting-party"
            v-model.number="form.partySize"
            type="number"
            min="1"
            max="20"
            class="input"
            required
          />
          <p
            v-if="largestTable && (form.partySize ?? 0) > largestTable"
            class="mt-1 text-sm text-ios-orange"
            role="status"
          >
            {{
              t("waitingList.overLargestTable", {
                count: largestTable,
              })
            }}
          </p>
        </div>
        <div>
          <label class="label" for="waiting-notes">{{
            t("waitingList.notes")
          }}</label>
          <textarea
            id="waiting-notes"
            v-model="form.notes"
            rows="3"
            class="input"
            :placeholder="t('waitingList.notesPlaceholder')"
          />
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="closeAddDialog">
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn-primary" :disabled="submitting">
          {{
            submitting
              ? t("waitingList.processing")
              : t("waitingList.confirmAdd")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showCallDialog"
      :title="t('waitingList.callCustomer')"
      size="sm"
      form
      @close="showCallDialog = false"
      @submit="confirmCall"
    >
      <div v-if="selectedEntry" class="space-y-4">
        <div>
          <p class="text-2xl font-semibold tabular-nums">
            {{ formatQueueNumber(selectedEntry) }}
          </p>
          <p class="font-medium">{{ selectedEntry.customerName }}</p>
          <p class="text-sm text-ios-secondary">
            {{ selectedEntry.partySize }} {{ t("waitingList.people") }} ·
            {{ selectedEntry.customerPhone }}
          </p>
        </div>
        <div>
          <label class="label" for="waiting-table">{{
            t("waitingList.assignTableRequired")
          }}</label>
          <select
            id="waiting-table"
            v-model="callForm.tableId"
            class="input"
            autofocus
          >
            <option :value="null">{{ t("waitingList.selectTable") }}</option>
            <option
              v-for="table in availableTables"
              :key="table.id"
              :value="table.id"
            >
              {{ table.number }} ({{ table.capacity }}
              {{ t("waitingList.people") }})
            </option>
          </select>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showCallDialog = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn-primary" :disabled="calling">
          {{
            calling ? t("waitingList.calling") : t("waitingList.confirmCallBtn")
          }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, onUnmounted, computed } from "vue";
import { Plus, Bell, Users, Search, RefreshCw, X } from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useAuthStore } from "@/stores/auth";
import { api, unwrapApiData } from "@/services/api";
import {
  WaitingListService,
  type BatchCallResult,
} from "@/services/waitingListService";
import { markErrorHandled } from "@/utils/errorHandler";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { notifySeatingChanged } from "./seatingEvents";
import { useWebSocketService } from "@/services/websocketService";
import { useRowWrites } from "@/composables/useRowWrites";
import { format } from "date-fns";
import {
  parseUserFacingError,
  resolveUserFacingError,
} from "@makanmasak/shared/utils/user-facing-error";
import {
  RealtimeEventType,
  WaitingStatus,
  type WaitingListEntry,
  type WaitingListResponse,
  type JoinWaitingListRequest,
  type QueueStatus,
} from "@makanmasak/shared-types";

type WaitingFilterStatus = "" | WaitingStatus;

interface WaitingFiltersState {
  status: WaitingFilterStatus;
  phone: string;
}

interface WaitingListResponseWithPagination {
  data?: WaitingListEntry[];
  pagination?: {
    total?: number;
  };
}

const toast = useToast();
const authStore = useAuthStore();
const wsService = useWebSocketService();
const { t } = useI18n();
const { confirm: confirmModal } = useConfirmModal();

const WAITING_LIST_REALTIME_EVENTS: RealtimeEventType[] = [
  RealtimeEventType.WAITING_LIST_JOINED,
  RealtimeEventType.WAITING_LIST_CALLED,
  RealtimeEventType.WAITING_LIST_CONFIRMED,
  RealtimeEventType.WAITING_LIST_SEATED,
  RealtimeEventType.WAITING_LIST_CANCELLED,
  RealtimeEventType.WAITING_LIST_EXPIRED,
];

const STATUSES = [
  "waiting",
  "called",
  "confirmed",
  "seated",
  "cancelled",
  "expired",
] as const;
const isCompact = useIsCompactViewport();
const { run, isPending, track, read } = useRowWrites<string>();
let latestLoad = 0;

// State
const loading = ref(false);
const loadFailed = ref(false);
const submitting = ref(false);
const calling = ref(false);
const batchCalling = ref(false);
const showAddDialog = ref(false);
const showCallDialog = ref(false);
const waitingList = ref<WaitingListEntry[]>([]);
const queueStatus = ref<QueueStatus | null>(null);
const selectedEntry = ref<WaitingListEntry | null>(null);
interface AvailableTable {
  id: number;
  number: string;
  capacity: number;
}

const availableTables = ref<AvailableTable[]>([]);

// Filters
const filters = reactive<WaitingFiltersState>({
  status: "",
  phone: "",
});

// Pagination
const pagination = reactive({
  page: 1,
  limit: 50,
  total: 0,
});

// Form
const form = reactive<Partial<JoinWaitingListRequest>>({
  customerName: "",
  customerPhone: "",
  partySize: 2,
  notes: "",
});

// Call form
const callForm = reactive({
  tableId: null as number | null,
});

let waitingRealtimeSubscriptionId: string | null = null;
let waitingRealtimeRefreshTimer: number | null = null;
let waitingRealtimeActive = false;

const hasFilters = computed(() => Boolean(filters.status || filters.phone));

// Restaurant ID — use authStore.restaurantId which handles admin managing other restaurants
const restaurantId = computed(() => authStore.restaurantId || "");

/**
 * Load waiting list
 */
async function loadWaitingList() {
  loading.value = true;
  const load = ++latestLoad;
  try {
    const response: WaitingListResponseWithPagination = await read(() =>
      WaitingListService.listWaitingList({
        restaurantId: restaurantId.value,
        status: filters.status || undefined,
        customerPhone: filters.phone || undefined,
        page: pagination.page,
        limit: pagination.limit,
      }),
    );
    if (load !== latestLoad) return;

    // API returns { success, data: [...], pagination: {...} }
    waitingList.value = response.data ?? [];
    pagination.total = response.pagination?.total ?? waitingList.value.length;
    loadFailed.value = false;
  } catch (error) {
    if (load !== latestLoad) return;
    console.error("Load waiting list error:", error);
    loadFailed.value = true;
    toast.error(t("waitingList.loadError"));
  } finally {
    if (load === latestLoad) loading.value = false;
  }
}

/**
 * Load queue status
 */
async function loadQueueStatus({ initial = false } = {}) {
  try {
    queueStatus.value =
      (await WaitingListService.getQueueStatus(restaurantId.value)) ?? null;
    // Every waiting-list action and realtime event ends in this reload.
    // The page entry already loaded the stat cards; only later reloads recount.
    if (!initial) notifySeatingChanged();
  } catch (error) {
    console.error("Load queue status error:", error);
  }
}

async function refreshWaitingData() {
  await Promise.all([loadWaitingList(), loadQueueStatus()]);
}

function scheduleRealtimeRefresh() {
  if (waitingRealtimeRefreshTimer !== null) return;

  waitingRealtimeRefreshTimer = window.setTimeout(() => {
    waitingRealtimeRefreshTimer = null;
    void refreshWaitingData();
  }, 250);
}

async function startWaitingRealtime() {
  const currentRestaurantId = restaurantId.value;
  if (!currentRestaurantId || waitingRealtimeSubscriptionId) return;

  waitingRealtimeActive = true;

  try {
    await wsService.connect(currentRestaurantId);

    if (
      !waitingRealtimeActive ||
      waitingRealtimeSubscriptionId ||
      restaurantId.value !== currentRestaurantId
    ) {
      return;
    }

    waitingRealtimeSubscriptionId = wsService.subscribe(
      WAITING_LIST_REALTIME_EVENTS,
      (event) => {
        if (event.restaurantId !== restaurantId.value) return;
        scheduleRealtimeRefresh();
      },
    );
  } catch (error) {
    console.error("Waiting list realtime connect error:", error);
  }
}

function stopWaitingRealtime() {
  waitingRealtimeActive = false;

  if (waitingRealtimeSubscriptionId) {
    wsService.unsubscribe(waitingRealtimeSubscriptionId);
    waitingRealtimeSubscriptionId = null;
  }

  if (waitingRealtimeRefreshTimer !== null) {
    window.clearTimeout(waitingRealtimeRefreshTimer);
    waitingRealtimeRefreshTimer = null;
  }
}

/**
 * Add to queue
 */
async function addToQueue() {
  if (!form.customerName || !form.customerPhone || !form.partySize) {
    toast.warning(t("common.fillRequired"));
    return;
  }

  submitting.value = true;
  try {
    const request: JoinWaitingListRequest = {
      restaurantId: restaurantId.value,
      customerName: form.customerName,
      customerPhone: form.customerPhone,
      partySize: form.partySize,
      notes: form.notes,
    };

    const response = await WaitingListService.joinWaitingList(request);
    const joined = response?.data as WaitingListResponse | undefined;
    // The same phone already holds a ticket: nothing was added.
    if (joined?.alreadyJoined) {
      toast.warning(
        t("waitingList.alreadyJoined", {
          number: formatQueueNumber(joined),
          name: joined.customerName,
          count: joined.partySize,
        }),
      );
      return;
    }
    toast.success(t("waitingList.addSuccess"));
    showAddDialog.value = false;
    resetForm();
    scheduleRealtimeRefresh();
  } catch (error: unknown) {
    console.error("Add to queue error:", error);
    if (parseUserFacingError(error).code === "INVALID_PHONE_FORMAT") {
      phoneError.value = true;
      markErrorHandled(error);
      return;
    }
    toast.error(
      resolveUserFacingError(error, t, { fallbackKey: "waitingList.addError" })
        .message,
    );
  } finally {
    submitting.value = false;
  }
}

// Only for the warning on the add form, so a failure just leaves it out.
const largestTable = ref(0);
const phoneError = ref(false);
const confirmDiscard = useDiscardGuard();

async function openAddDialog() {
  showAddDialog.value = true;
  phoneError.value = false;
  try {
    const response = await api.get("/tables", {
      restaurantId: restaurantId.value,
      limit: 100,
    });
    largestTable.value = Math.max(
      0,
      ...unwrapApiData<Array<{ capacity?: number; isActive?: boolean }>>(
        response,
      )
        .filter((table) => table.isActive !== false)
        .map((table) => Number(table.capacity) || 0),
    );
  } catch (error) {
    markErrorHandled(error);
    largestTable.value = 0;
  }
}

async function closeAddDialog() {
  const dirty = Boolean(form.customerName || form.customerPhone || form.notes);
  if (!(await confirmDiscard(dirty))) return;
  showAddDialog.value = false;
  resetForm();
}

/**
 * Call customer
 */
function callCustomer(entry: WaitingListEntry) {
  return run(entry.id, () => openCallDialog(entry));
}

async function openCallDialog(entry: WaitingListEntry) {
  selectedEntry.value = entry;
  callForm.tableId = null;
  availableTables.value = [];
  const shop = restaurantId.value;
  try {
    const response = await api.get(`/waiting-list/${entry.id}/tables`);
    if (selectedEntry.value?.id !== entry.id || shop !== restaurantId.value)
      return;
    availableTables.value = unwrapApiData<AvailableTable[]>(response);
    if (!availableTables.value.length) {
      toast.warning(t("waitingList.noTableFor", { count: entry.partySize }));
      return;
    }
    showCallDialog.value = true;
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, { fallbackKey: "waitingList.callError" })
        .message,
    );
  }
}

/**
 * Confirm call
 */
async function confirmCall() {
  if (!callForm.tableId) {
    toast.warning(t("waitingList.selectTableRequired"));
    return;
  }

  calling.value = true;
  try {
    const id = selectedEntry.value!.id;
    const tableId = callForm.tableId;
    const response = await track(() =>
      WaitingListService.callWaiting(id, { tableId }),
    );

    patchRow(id, {
      status: WaitingStatus.CALLED,
      ...(response?.data as Partial<WaitingListEntry> | undefined),
    });
    toast.success(t("waitingList.callSuccess"));
    showCallDialog.value = false;
    scheduleRealtimeRefresh();
  } catch (error: unknown) {
    console.error("Call waiting error:", error);
    toast.error(
      resolveUserFacingError(error, t, { fallbackKey: "waitingList.callError" })
        .message,
    );
  } finally {
    calling.value = false;
  }
}

/**
 * Batch call next
 */
async function batchCallNext() {
  batchCalling.value = true;
  try {
    const response = await track(() =>
      WaitingListService.batchCall(restaurantId.value, 1),
    );
    reportBatchCall((response?.data as BatchCallResult[] | undefined) ?? []);
    scheduleRealtimeRefresh();
  } catch (error: unknown) {
    console.error("Batch call error:", error);
    toast.error(
      resolveUserFacingError(error, t, { fallbackKey: "waitingList.callError" })
        .message,
    );
  } finally {
    batchCalling.value = false;
  }
}

/** The server answers 200 even when it could call nobody. */
function reportBatchCall(results: BatchCallResult[]) {
  const why = (result: BatchCallResult) =>
    result.reason === "NO_TABLE"
      ? t("waitingList.noTableFor", { count: result.partySize ?? 0 })
      : t("waitingList.callError");
  const called = results.filter((result) => result.success);
  const skipped = results.filter((result) => !result.success);
  if (!called.length) {
    // The head of the queue speaks for it: listing everyone would not help.
    toast.warning(skipped[0] ? why(skipped[0]) : t("waitingList.noQueue"));
    return;
  }
  for (const { id, tableNumber } of called) {
    patchRow(id, {
      status: WaitingStatus.CALLED,
      ...(tableNumber && { table: { number: tableNumber } }),
    } as Partial<WaitingListEntry>);
  }
  toast.success(t("waitingList.callSuccess"));
  if (skipped.length) {
    const list = skipped
      .map((result) => `${result.queueDisplay} ${why(result)}`)
      .join("、");
    toast.warning(t("waitingList.skipped", { list }));
  }
}

/** Applies a finished write to its row, which may then fall outside the filter. */
function patchRow(id: string, patch: Partial<WaitingListEntry>) {
  const row = waitingList.value.find((entry) => entry.id === id);
  if (!row) return;
  Object.assign(row, patch);
  if (filters.status && filters.status !== row.status) {
    waitingList.value = waitingList.value.filter((entry) => entry.id !== id);
    pagination.total--;
    // Other pages exist: pull the next rows up behind the ones shown.
    if (pagination.total > waitingList.value.length) {
      pagination.page = Math.min(
        pagination.page,
        Math.ceil(pagination.total / pagination.limit),
      );
      void loadWaitingList();
    }
  }
}

/** Waits for the server, then patches the row; the counts follow on their own. */
async function transition(
  id: string,
  status: WaitingStatus,
  request: () => Promise<unknown>,
  successKey: string,
  errorKey: string,
) {
  try {
    await track(request);
    patchRow(id, { status });
    toast.success(t(successKey));
    scheduleRealtimeRefresh();
  } catch (error: unknown) {
    console.error("Waiting list action error:", error);
    toast.error(
      resolveUserFacingError(error, t, { fallbackKey: errorKey }).message,
    );
  }
}

/**
 * Mark seated
 */
function markSeated(id: string) {
  return run(id, () =>
    transition(
      id,
      WaitingStatus.SEATED,
      () => WaitingListService.markSeated(id),
      "waitingList.seatSuccess",
      "waitingList.seatedError",
    ),
  );
}

// Neither action touches a paid pre-order, so staff have to know it is there.
const withPaidPreOrderWarning = (entry: WaitingListEntry, message: string) =>
  entry.hasPaidPreOrder
    ? `${message} ${t("waitingList.paidPreOrderWarning")}`
    : message;

/**
 * Mark expired
 */
function markExpired(entry: WaitingListEntry) {
  return run(entry.id, async () => {
    const confirmed = await confirmModal({
      type: "danger",
      title: t("waitingList.expireTitle"),
      message: withPaidPreOrderWarning(entry, t("waitingList.expirePrompt")),
      confirmLabel: t("waitingList.expireAction"),
    });
    if (!confirmed) return;
    await transition(
      entry.id,
      WaitingStatus.EXPIRED,
      () => WaitingListService.expireWaiting(entry.id),
      "waitingList.expireSuccess",
      "waitingList.expireError",
    );
  });
}

/**
 * Cancel entry
 */
function cancelEntry(entry: WaitingListEntry) {
  return run(entry.id, async () => {
    const confirmed = await confirmModal({
      type: "danger",
      title: t("waitingList.cancelTitle"),
      message: withPaidPreOrderWarning(entry, t("waitingList.cancelPrompt")),
      confirmLabel: t("waitingList.cancelAction"),
    });
    if (!confirmed) return;
    await transition(
      entry.id,
      WaitingStatus.CANCELLED,
      () => WaitingListService.cancelWaiting(entry.id, entry.customerPhone),
      "waitingList.cancelSuccess",
      "waitingList.cancelError",
    );
  });
}

/** The one thing staff do next with a ticket in this state. */
function nextStep(entry: WaitingListEntry) {
  if (entry.status === "waiting") {
    return { label: t("waitingList.call"), run: () => callCustomer(entry) };
  }
  if (entry.status === "called" || entry.status === "confirmed") {
    return { label: t("waitingList.seat"), run: () => markSeated(entry.id) };
  }
  return undefined;
}

const canCancel = (entry: WaitingListEntry) =>
  ["waiting", "called"].includes(entry.status);

function applyFilters() {
  pagination.page = 1;
  loadWaitingList();
}

function goToPage(page: number) {
  pagination.page = page;
  loadWaitingList();
}

/**
 * Reset filters
 */
function resetFilters() {
  filters.status = "";
  filters.phone = "";
  pagination.page = 1;
  loadWaitingList();
}

/**
 * Reset form
 */
function resetForm() {
  form.customerName = "";
  form.customerPhone = "";
  form.partySize = 2;
  form.notes = "";
}

/** A005: each party size has its own sequence, so the letter is the ticket. */
function formatQueueNumber(entry: WaitingListEntry): string {
  return entry.queueNumber
    ? (entry as Partial<WaitingListResponse>).queueDisplay ||
        `${entry.queueLetter ?? ""}${entry.queueNumber}`
    : `#${entry.id.slice(0, 6)}`;
}

const heldTable = (entry: WaitingListEntry) =>
  entry.status === "called" || entry.status === "confirmed"
    ? ((entry as { table?: { number?: string | null } }).table?.number ?? "")
    : "";

/**
 * Format time
 */
function formatTime(date: string | Date | number): string {
  return format(new Date(date), "HH:mm");
}

/**
 * Get status text
 */
function getStatusText(status: string): string {
  const key = `waitingList.statusText.${status}`;
  const result = t(key);
  return result === key ? status : result;
}

const STATUS_TONES: Record<string, string> = {
  waiting: "badge-warning",
  called: "badge-info",
  confirmed: "badge-info",
  seated: "badge-success",
  expired: "badge-danger",
};
const statusBadge = (status: string) => `badge ${STATUS_TONES[status] ?? ""}`;

// Initialize
onMounted(async () => {
  await loadWaitingList();
  await loadQueueStatus({ initial: true });
  await startWaitingRealtime();
});

onUnmounted(() => {
  stopWaitingRealtime();
});
</script>
