<template>
  <div class="ui-page">
    <section class="ui-panel">
      <div class="ui-toolbar justify-between p-4">
        <div>
          <h2 class="text-base font-semibold">{{ t("seating.tableList") }}</h2>
          <p v-if="!isUnknown" class="text-xs text-ios-secondary" role="status">
            {{ t("tables.totalCount", { count: tablePagination.total }) }}
            <span
              v-if="tables.length < tablePagination.total"
              class="text-ios-red"
            >
              {{ t("tables.listTruncated", { limit: tables.length }) }}
            </span>
          </p>
        </div>
        <div class="ui-toolbar">
          <button
            type="button"
            class="btn-ghost"
            data-testid="open-deleted-tables"
            @click="showDeletedTables = true"
          >
            {{ t("deletedItems.open") }}
          </button>
          <button
            type="button"
            class="btn-secondary"
            @click="printAllTableQRCodes"
          >
            <Printer class="h-4 w-4" aria-hidden="true" />
            {{ t("tables.qrModal.printAll") }}
          </button>
          <button
            type="button"
            class="btn-primary"
            data-testid="open-create-table"
            @click="showTableModal = true"
          >
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t("tables.addTable") }}
          </button>
        </div>
      </div>

      <div class="ui-toolbar px-4 pb-4">
        <div class="ui-tabs">
          <button
            v-for="option in statusOptions"
            :key="option.value"
            type="button"
            :aria-pressed="statusFilter === option.value"
            @click="statusFilter = option.value"
          >
            {{ option.label }}
          </button>
        </div>
        <div class="relative min-w-52 flex-1">
          <Search
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model="searchQuery"
            type="search"
            :placeholder="t('tables.searchPlaceholder')"
            :aria-label="t('tables.searchPlaceholder')"
            class="w-full pl-10"
          />
        </div>
        <select
          v-model="capacityFilter"
          :aria-label="t('tables.capacity')"
          class="max-sm:flex-1"
        >
          <option value="">{{ t("tables.filter.allCapacity") }}</option>
          <option value="2">{{ t("tables.filter.seats2") }}</option>
          <option value="4">{{ t("tables.filter.seats4") }}</option>
          <option value="6">{{ t("tables.filter.seats6") }}</option>
          <option value="8">{{ t("tables.filter.seats8plus") }}</option>
        </select>
      </div>

      <div
        v-if="filteredTables.length"
        class="ui-toolbar border-t border-ios-separator px-4 py-2"
      >
        <label class="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            :checked="allFilteredSelected"
            @change="toggleSelectAllFiltered"
          />
          {{ t("tables.qrModal.selectAllFiltered") }}
        </label>
        <template v-if="selectedTableIds.length">
          <button
            v-if="selectedPrintableCount > 0"
            type="button"
            class="btn-secondary btn-sm"
            @click="printSelectedTableQRCodes"
          >
            {{
              t("tables.qrModal.printSelected", {
                count: selectedPrintableCount,
              })
            }}
          </button>
          <button
            type="button"
            class="btn-secondary btn-sm"
            :disabled="isPending('bulk')"
            @click="prepareSelectedTableQRCodes"
          >
            {{ t("qrRotation.prepare") }}
          </button>
          <button
            type="button"
            class="btn-ghost btn-sm text-ios-red"
            :disabled="isPending('bulk')"
            @click="generateAllQRCodes"
          >
            {{ t("tables.batchGenerateQR") }}
          </button>
          <button
            type="button"
            class="btn-ghost btn-sm"
            @click="selectedTableIds = []"
          >
            {{ t("common.deselectAll") }}
          </button>
        </template>
      </div>

      <div
        v-if="pendingTableCount > 0"
        class="ui-toolbar border-t border-ios-separator px-4 py-2 text-sm"
      >
        <span class="text-ios-orange">
          {{ t("qrRotation.pendingCount", { count: pendingTableCount }) }}
        </span>
        <button
          type="button"
          class="btn-ghost btn-sm"
          :disabled="isPending('bulk')"
          @click="discardAllPreparedTableQRCodes"
        >
          {{ t("qrRotation.discardAll") }}
        </button>
      </div>

      <div
        v-if="tablesToReprint.length"
        data-testid="reprint-replaced"
        class="ui-toolbar border-t border-ios-separator px-4 py-2 text-sm"
      >
        <span class="text-ios-orange">
          {{ t("tables.reprintCount", { count: tablesToReprint.length }) }}
        </span>
        <button
          type="button"
          class="btn-secondary btn-sm"
          @click="printTableQRCodes(tablesToReprint)"
        >
          {{ t("tables.reprint") }}
        </button>
        <button type="button" class="btn-ghost btn-sm" @click="reprintIds = []">
          {{ t("common.close") }}
        </button>
      </div>

      <div
        v-if="!loaded"
        class="space-y-3 p-4"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="isUnknown"
        :title="t('tables.alert.loadFailed')"
        @retry="fetchTables()"
      />

      <div v-else-if="!filteredTables.length" class="ui-empty-state">
        <TableProperties aria-hidden="true" />
        <h3>{{ t("tables.empty.title") }}</h3>
        <p>
          {{ t(tables.length ? "seating.noMatches" : "tables.empty.subtitle") }}
        </p>
        <button
          v-if="tables.length"
          type="button"
          class="btn-secondary mt-2"
          @click="clearFilters"
        >
          {{ t("seating.clearFilters") }}
        </button>
        <button
          v-else
          type="button"
          class="btn-primary mt-2"
          data-testid="open-create-table-empty"
          @click="showTableModal = true"
        >
          {{ t("tables.addTable") }}
        </button>
      </div>

      <!-- One row per table; on narrow screens the same cells stack. -->
      <ul v-else class="grid 2xl:grid-cols-2 2xl:gap-x-4">
        <li
          v-for="table in filteredTables"
          :key="table.id"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-ios-separator px-4 py-2"
        >
          <input
            type="checkbox"
            :checked="isTableSelected(table.id)"
            :aria-label="
              t('tables.qrModal.selectForPrint', { number: table.tableNumber })
            "
            :data-testid="`select-table-${table.id}`"
            @change="toggleTableSelection(table.id)"
          />
          <div class="min-w-0 flex-1 basis-40">
            <p class="font-semibold [overflow-wrap:anywhere]">
              {{ table.tableNumber }}
              <span
                v-if="table.tableName && table.tableName !== table.tableNumber"
                class="font-normal"
                >· {{ table.tableName }}</span
              >
            </p>
            <p class="text-xs text-ios-secondary">
              {{ table.capacity }} {{ t("tables.people") }}
              <template v-if="table.location"> · {{ table.location }}</template>
              <template v-if="table.currentOrderId">
                · {{ t("tables.order") }} #{{ table.currentOrderId }}
              </template>
            </p>
          </div>
          <span v-if="tableHasPendingQr(table)" class="badge badge-warning">
            {{ t("qrRotation.pending") }}
          </span>
          <span v-else-if="!tableQrIsReady(table)" class="badge badge-danger">
            {{ t("qrReadiness.notReady") }}
          </span>
          <span :class="statusBadge(table.status)">
            {{ getStatusText(table.status) }}
          </span>
          <div class="ml-auto flex items-center gap-1">
            <button
              type="button"
              class="btn-secondary btn-sm min-w-24 whitespace-nowrap"
              :disabled="isPending(table.id)"
              :data-testid="`status-table-${table.id}`"
              @click="changeTableStatus(table)"
            >
              {{ t(`tables.statusAction.${table.status}`) }}
            </button>
            <button
              v-if="table.qrMode === 'seat'"
              type="button"
              class="btn-ghost btn-icon"
              :title="t('seatManagement.title')"
              :aria-label="`${t('seatManagement.title')} ${table.tableNumber}`"
              :data-testid="`manage-seats-${table.id}`"
              @click="manageSeats(table)"
            >
              <Armchair class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="btn-ghost btn-icon"
              :title="
                t('tables.qrPreview.enlarge', { number: table.tableNumber })
              "
              :aria-label="
                t('tables.qrPreview.enlarge', { number: table.tableNumber })
              "
              :data-testid="`open-qr-${table.id}`"
              @click="viewQRCode(table)"
            >
              <QrCode class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="btn-ghost btn-icon"
              :title="t('common.edit')"
              :aria-label="`${t('common.edit')} ${table.tableNumber}`"
              :data-testid="`edit-table-${table.id}`"
              @click="editTable(table)"
            >
              <Pencil class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="btn-ghost btn-icon text-ios-red"
              :disabled="!canDeleteTable(table) || isPending(table.id)"
              :title="
                canDeleteTable(table)
                  ? t('common.delete')
                  : t('tables.deleteBlocked')
              "
              :aria-label="`${t('common.delete')} ${table.tableNumber}`"
              :data-testid="`delete-table-${table.id}`"
              @click="deleteTable(table)"
            >
              <Trash2 class="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ul>
    </section>

    <DeletedItemsModal
      v-if="showDeletedTables"
      :title="t('deletedItems.tablesTitle')"
      :hint="t('deletedItems.tablesHint')"
      :list-url="`/tables/deleted?restaurantId=${authStore.restaurantId}`"
      item-url="/tables"
      :describe="describeDeletedTable"
      @restored="fetchTables"
      @close="showDeletedTables = false"
    />

    <AppDialog
      :open="showTableModal"
      :title="editingTable ? t('tables.editTable') : t('tables.addTable')"
      size="lg"
      form
      persistent
      @close="cancelTableModal"
      @submit="saveTable"
    >
      <fieldset :disabled="isSavingTable" class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="table-number">
            {{ t("tables.form.tableNumber") }}
          </label>
          <input
            id="table-number"
            v-model="tableForm.tableNumber"
            data-testid="table-number"
            maxlength="50"
            type="text"
            required
            autofocus
            class="input"
            :aria-invalid="numberTaken"
            @input="numberTaken = false"
          />
          <p v-if="numberTaken" class="ui-field-error" role="alert">
            {{ t("tables.alert.numberTaken") }}
          </p>
        </div>
        <div v-if="!editingTable">
          <label class="label" for="table-count">{{
            t("tables.batchCount")
          }}</label>
          <input
            id="table-count"
            v-model.number="batchCount"
            type="number"
            min="1"
            :max="MAX_BATCH_TABLES"
            required
            class="input"
          />
          <p class="mt-1 text-xs text-ios-secondary" role="status">
            <template v-if="batchCount > 1 && batchNumbers.length">
              {{ batchNumbers[0] }} – {{ batchNumbers.at(-1) }}
            </template>
            <template v-else>{{ t("tables.batchHint") }}</template>
          </p>
        </div>
        <div>
          <label class="label" for="table-name">{{
            t("tables.form.tableName")
          }}</label>
          <input
            id="table-name"
            v-model="tableForm.tableName"
            data-testid="table-name"
            type="text"
            class="input"
          />
        </div>
        <div>
          <label class="label" for="table-capacity">{{
            t("tables.form.capacity")
          }}</label>
          <select
            id="table-capacity"
            v-model.number="tableForm.capacity"
            data-testid="table-capacity"
            required
            class="input"
          >
            <option v-for="n in capacityOptions" :key="n" :value="n">
              {{ t("tables.form.persons", { count: n }) }}
            </option>
          </select>
        </div>
        <!-- A new table is always available, so only an edit can choose. -->
        <div v-if="editingTable">
          <label class="label" for="table-status">{{
            t("tables.form.status")
          }}</label>
          <select id="table-status" v-model="tableForm.status" class="input">
            <option
              v-for="status in formStatuses"
              :key="status"
              :value="status"
            >
              {{ getStatusText(status) }}
            </option>
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="label" for="table-location">{{
            t("tables.form.location")
          }}</label>
          <input
            id="table-location"
            v-model="tableForm.location"
            data-testid="table-location"
            type="text"
            :placeholder="t('tables.form.locationPlaceholder')"
            class="input"
          />
        </div>
        <div class="mt-2 sm:col-span-2">
          <QRModeSelector
            v-model="tableForm.qrMode"
            v-model:seat-config="tableForm.seatConfig"
            :max-seat-count="tableForm.capacity"
            :seat-count-read-only="
              Boolean(
                editingTable &&
                editingTable.qrMode === 'seat' &&
                tableForm.qrMode === 'seat',
              )
            "
          />
        </div>
      </fieldset>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          :disabled="isSavingTable"
          @click="cancelTableModal"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="table-submit"
          :disabled="isSavingTable"
          class="btn-primary"
        >
          {{
            isSavingTable
              ? t("tables.alert.saving")
              : editingTable
                ? t("common.save")
                : t("tables.addTable")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showQRModal"
      :title="
        t('tables.qrModal.title', { number: selectedTable?.tableNumber ?? '' })
      "
      size="sm"
      @close="showQRModal = false"
    >
      <div v-if="selectedTable" class="flex flex-col items-center gap-3">
        <div v-if="tableQrIsReady(selectedTable)" class="ui-qr">
          <QRCodeRenderer
            ref="qrModalRef"
            :content="printableTableQrCode(selectedTable)"
            :size="200"
            :padding="12"
          />
        </div>
        <p v-else class="text-center text-sm text-ios-red" role="alert">
          {{ t("qrReadiness.notReadyDescription") }}
        </p>
        <p v-if="tableHasPendingQr(selectedTable)" class="text-sm">
          {{ t("qrRotation.pendingHint") }}
        </p>
        <div class="flex flex-wrap justify-center gap-2">
          <button
            v-if="!tableQrIsReady(selectedTable)"
            type="button"
            class="btn-primary"
            :disabled="isPending(selectedTable.id)"
            @click="regenerateTableQRCode(selectedTable)"
          >
            {{ t("tableDetail.qrCode.regenerate") }}
          </button>
          <template v-if="tableHasPendingQr(selectedTable)">
            <button
              type="button"
              class="btn-secondary"
              :disabled="isPending(selectedTable.id)"
              @click="activateTableQRCode(selectedTable)"
            >
              {{ t("qrRotation.activate") }}
            </button>
            <button
              type="button"
              class="btn-ghost text-ios-red"
              :disabled="isPending(selectedTable.id)"
              @click="discardTableQRCode(selectedTable)"
            >
              {{ t("qrRotation.discard") }}
            </button>
          </template>
          <button
            v-else
            type="button"
            class="btn-ghost"
            :disabled="isPending(selectedTable.id)"
            @click="prepareTableQRCode(selectedTable)"
          >
            {{ t("qrRotation.prepare") }}
          </button>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          :disabled="
            !selectedTable ||
            !tableQrIsReady(selectedTable) ||
            isPending(selectedTable.id)
          "
          @click="downloadQRCode"
        >
          {{ t("tables.qrModal.download") }}
        </button>
        <button
          type="button"
          class="btn-primary"
          :disabled="
            !selectedTable ||
            !tableQrIsReady(selectedTable) ||
            isPending(selectedTable.id)
          "
          @click="printQRCode"
        >
          {{ t("tables.qrModal.print") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted, watch } from "vue";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { api, unwrapApiList } from "@/services/api";
import {
  parseUserFacingError,
  resolveUserFacingError,
} from "@makanmasak/shared/utils/user-facing-error";
import { markErrorHandled } from "@/utils/errorHandler";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { useAuthStore } from "@/stores/auth";
import {
  Plus,
  Search,
  QrCode,
  Printer,
  TableProperties,
  Pencil,
  Trash2,
  Armchair,
} from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import DeletedItemsModal from "@/components/common/DeletedItemsModal.vue";
import QRModeSelector from "@/components/tables/QRModeSelector.vue";
import QRCodeRenderer from "@/components/tables/QRCodeRenderer.vue";
import {
  printQRCodeSheet,
  printQRCodeSheetInWindow,
  toPrintableDataUrl,
} from "@/utils/qrPrintSheet";
import { getPrintableQrCode, isQrReady } from "@/utils/qrReadiness";
import { useRowWrites } from "@/composables/useRowWrites";

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const authStore = useAuthStore();
const router = useRouter();
const route = useRoute();
const { run, isPending, track, read } = useRowWrites<number | "bulk">();
let latestLoad = 0;
const qrModalRef = ref<InstanceType<typeof QRCodeRenderer> | null>(null);

const searchQuery = ref("");
const statusFilter = ref("");
const capacityFilter = ref("");
const showTableModal = ref(false);
const showDeletedTables = ref(false);
const showQRModal = ref(false);

type TableStatus = "available" | "occupied" | "maintenance";
type QRMode = "table" | "seat";
type SeatNumberingStyle = "numeric" | "alphabetic";

interface ApiTable {
  id: number;
  number?: string;
  tableNumber?: string;
  name?: string | null;
  tableName?: string | null;
  capacity?: number | null;
  location?: string | null;
  isActive?: boolean;
  isOccupied?: boolean;
  qrCode?: string | null;
  pendingQrCode?: string | null;
  pendingQrCodeVersion?: number | null;
  pendingQrPreparedAt?: string | number | null;
  qrMode?: QRMode | null;
  seatCount?: number | null;
  seatNumberingStyle?: SeatNumberingStyle | null;
  currentOrderId?: string | number | null;
  orderId?: string | number | null;
}

interface TableViewModel {
  id: number;
  tableNumber: string;
  tableName: string;
  capacity: number;
  location: string;
  status: TableStatus;
  qrCode: string;
  pendingQrCode: string;
  pendingQrCodeVersion: number | null;
  pendingQrPreparedAt: string | number | null;
  qrMode: QRMode;
  seatCount: number;
  seatNumberingStyle: SeatNumberingStyle;
  currentOrderId: string | number | null;
}

const STATUSES = ["available", "occupied", "maintenance"] as const;
const loaded = ref(false);
const loadFailed = ref(false);
/** No list yet: nothing here may claim "no tables" or "0 free". */
const isUnknown = computed(
  () => !tables.value.length && (!loaded.value || loadFailed.value),
);
const editingTable = ref<TableViewModel | null>(null);
const selectedTable = ref<TableViewModel | null>(null);

/** Map API table object to the shape used by this view */
const mapTable = (t: ApiTable): TableViewModel => ({
  id: t.id,
  tableNumber: t.number || t.tableNumber || "",
  tableName: t.name || t.tableName || "",
  capacity: t.capacity ?? 0,
  location: t.location || "",
  status: !t.isActive ? "maintenance" : t.isOccupied ? "occupied" : "available",
  qrCode: t.qrCode || "",
  pendingQrCode: t.pendingQrCode || "",
  pendingQrCodeVersion: t.pendingQrCodeVersion ?? null,
  pendingQrPreparedAt: t.pendingQrPreparedAt ?? null,
  qrMode: t.qrMode || "table",
  seatCount: t.seatCount ?? 0,
  seatNumberingStyle: t.seatNumberingStyle || "numeric",
  currentOrderId: t.currentOrderId || t.orderId || null,
});

const tables = ref<TableViewModel[]>([]);
const TABLE_FETCH_LIMIT = 100;
const BULK_QR_BATCH_SIZE = 50;
const tablePagination = ref({
  page: 1,
  limit: TABLE_FETCH_LIMIT,
  total: 0,
  totalPages: 0,
});
const handledRouteEditId = ref<number | null>(null);

const defaultTableForm = () => ({
  tableNumber: "",
  tableName: "",
  capacity: 4,
  location: "",
  status: "available",
  qrMode: "table" as "table" | "seat",
  seatConfig: {
    count: 4,
    numberingStyle: "numeric" as "numeric" | "alphabetic",
  },
});

const tableForm = ref(defaultTableForm());

const numberTaken = ref(false);
// Guests or the row's own button occupy a table, never this form. An occupied
// table keeps showing it, or the form would claim it is free.
const formStatuses = computed(() => [
  editingTable.value?.status === "occupied" ? "occupied" : "available",
  "maintenance",
]);

// A table saved with 5 or 12 seats must still show its own number.
const capacityOptions = computed(() =>
  [...new Set([2, 4, 6, 8, 10, tableForm.value.capacity])].sort(
    (a, b) => a - b,
  ),
);

watch(
  () => tableForm.value.capacity,
  (capacity, previousCapacity) => {
    if (
      !(
        editingTable.value?.qrMode === "seat" &&
        tableForm.value.qrMode === "seat"
      ) &&
      (tableForm.value.seatConfig.count === previousCapacity ||
        tableForm.value.seatConfig.count > capacity)
    ) {
      tableForm.value.seatConfig.count = capacity;
    }
  },
);

const MAX_BATCH_TABLES = 200;
const batchCount = ref(1);
const batchNumbers = computed(() => {
  const first = tableForm.value.tableNumber.trim();
  const count = batchCount.value;
  if (count === 1) return [first];
  const digits = first.match(/\d+$/)?.[0];
  if (
    !digits ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > MAX_BATCH_TABLES
  )
    return [];
  const prefix = first.slice(0, -digits.length);
  return Array.from(
    { length: count },
    (_, index) =>
      prefix +
      (BigInt(digits) + BigInt(index)).toString().padStart(digits.length, "0"),
  );
});

const tableNumberOrder = new Intl.Collator(undefined, { numeric: true });
const filteredTables = computed(() => {
  const query = searchQuery.value.toLowerCase();
  const status = statusFilter.value;
  const capVal = capacityFilter.value ? parseInt(capacityFilter.value) : 0;

  return tables.value
    .filter((table) => {
      if (
        query &&
        !(
          table.tableNumber.toLowerCase().includes(query) ||
          table.tableName?.toLowerCase().includes(query) ||
          table.location?.toLowerCase().includes(query)
        )
      )
        return false;
      if (status && table.status !== status) return false;
      if (capVal) {
        if (capVal === 8 ? table.capacity < 8 : table.capacity !== capVal)
          return false;
      }
      return true;
    })
    .sort((a, b) => tableNumberOrder.compare(a.tableNumber, b.tableNumber));
});

const statusOptions = computed(() =>
  (["", ...STATUSES] as const).map((value) => {
    const count = tables.value.filter(
      (table) => !value || table.status === value,
    ).length;
    const label = value ? getStatusText(value) : t("queue.all");
    return { value, label: isUnknown.value ? label : `${label} ${count}` };
  }),
);

const clearFilters = () => {
  searchQuery.value = "";
  statusFilter.value = "";
  capacityFilter.value = "";
};

/**
 * QR print selection.
 *
 * Kept independent of the active filter on purpose: building a print run
 * section by section (filter to 1F, select, filter to 2F, add more) is the
 * reason to select at all, so changing the filter must not silently discard
 * what is already picked. Select-all, by contrast, acts on what is visible.
 */
const selectedTableIds = ref<number[]>([]);

const isTableSelected = (id: number) => selectedTableIds.value.includes(id);
type QrCodeSource = {
  pendingQrCode?: string;
  qrCode?: string;
};

const printableTableQrCode = (table: QrCodeSource) =>
  getPrintableQrCode(table.pendingQrCode, table.qrCode);
const tableQrIsReady = (table: QrCodeSource) =>
  isQrReady(printableTableQrCode(table));
const tableHasPendingQr = (table: Pick<QrCodeSource, "pendingQrCode">) =>
  Boolean(table.pendingQrCode);

const toggleTableSelection = (id: number) => {
  selectedTableIds.value = isTableSelected(id)
    ? selectedTableIds.value.filter((selected) => selected !== id)
    : [...selectedTableIds.value, id];
};

const allFilteredSelected = computed(
  () =>
    filteredTables.value.length > 0 &&
    filteredTables.value.every((table) => isTableSelected(table.id)),
);

const toggleSelectAllFiltered = () => {
  const visibleIds = filteredTables.value.map((table) => table.id);
  if (allFilteredSelected.value) {
    selectedTableIds.value = selectedTableIds.value.filter(
      (id) => !visibleIds.includes(id),
    );
    return;
  }
  const merged = new Set([...selectedTableIds.value, ...visibleIds]);
  selectedTableIds.value = [...merged];
};

const selectedPrintableTables = computed(() =>
  tables.value.filter(
    (table) => isTableSelected(table.id) && tableQrIsReady(table),
  ),
);

const selectedPrintableCount = computed(
  () => selectedPrintableTables.value.length,
);
const pendingTableCount = computed(
  () => tables.value.filter(tableHasPendingQr).length,
);

// Replaced by a run that stopped part-way: no longer selected, still to reprint.
const reprintIds = ref<number[]>([]);
const tablesToReprint = computed(() =>
  tables.value.filter((table) => reprintIds.value.includes(table.id)),
);

const printSelectedTableQRCodes = async () => {
  await printTableQRCodes(
    tables.value.filter((table) => isTableSelected(table.id)),
  );
};

// mapTable derives status from isActive/isOccupied only, so the reachable set
// is exactly available | occupied | maintenance. There is no reserved column.
const STATUS_BADGES: Record<TableStatus, string> = {
  available: "badge badge-success",
  occupied: "badge badge-info",
  maintenance: "badge",
};
const statusBadge = (status: TableStatus) => STATUS_BADGES[status];
const getStatusText = (status: string) => t(`tables.status.${status}`);

const generateAllQRCodes = () =>
  run("bulk", async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("tables.confirm.regenerateAllQRTitle"),
      message: t("tables.confirm.regenerateAllQR"),
      confirmLabel: t("tables.confirm.regenerateAllQRAction"),
    });
    if (!confirmed) return;

    const restaurantId = authStore.restaurantId;
    if (!restaurantId) return;

    const tableIds = selectedTableIds.value.length
      ? [...selectedTableIds.value]
      : tables.value.map((t) => t.id);
    if (tableIds.length === 0) return;

    // A successful response can omit tables that changed during the write.
    const replaced = new Set<number>();
    try {
      await track(async () => {
        for (let i = 0; i < tableIds.length; i += BULK_QR_BATCH_SIZE) {
          const batch = tableIds.slice(i, i + BULK_QR_BATCH_SIZE);
          const { data } = await api.post<{ tableId: number }[]>(
            "/tables/bulk-qr",
            { restaurantId, tableIds: batch },
          );
          if (!data.success || !data.data) break;
          for (const { tableId } of data.data) replaced.add(tableId);
          if (data.data.length < batch.length) break;
        }
      });
    } catch (error) {
      markErrorHandled(error);
      console.error("Failed to generate QR codes:", error);
    }

    if (!replaced.size) {
      toast.error(t("tables.alert.qrGenerateFailed"));
      return;
    }
    await fetchTables();
    if (replaced.size < tableIds.length || reprintIds.value.length) {
      reprintIds.value = [...new Set([...reprintIds.value, ...replaced])];
    }
    if (replaced.size === tableIds.length) {
      toast.success(t("tables.alert.qrGenerated"));
    } else {
      selectedTableIds.value = selectedTableIds.value.filter(
        (id) => !replaced.has(id),
      );
      toast.warning(
        t("tables.alert.qrGeneratePartial", {
          count: replaced.size,
          total: tableIds.length,
        }),
      );
    }
  });

const regenerateTableQRCode = (table: TableViewModel) =>
  run(table.id, async () => {
    try {
      await track(() => api.post(`/tables/${table.id}/regenerate-qr`, {}));
      await fetchTables();
      toast.success(t("tables.alert.qrGenerated"));
    } catch (error) {
      markErrorHandled(error);
      console.error("Failed to regenerate table QR code:", error);
      toast.error(t("tables.alert.qrGenerateFailed"));
    }
  });

const prepareTableQRCode = (table: TableViewModel) =>
  run(table.id, async () => {
    try {
      await track(() => api.post(`/tables/${table.id}/qr/prepare`));
      await fetchTables();
      toast.success(t("qrRotation.alerts.prepared"));
    } catch (error) {
      console.error("Failed to prepare QR rotation:", error);
      toast.error(t("qrRotation.alerts.prepareFailed"));
    }
  });

const activateTableQRCode = (table: TableViewModel) =>
  run(table.id, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("qrRotation.activate"),
      message: t("qrRotation.confirmActivate"),
      confirmLabel: t("qrRotation.activate"),
    });
    if (!confirmed) return;

    try {
      await track(() => api.post(`/tables/${table.id}/qr/activate`));
      await fetchTables();
      toast.success(t("qrRotation.alerts.activated"));
    } catch (error) {
      console.error("Failed to activate QR rotation:", error);
      toast.error(t("qrRotation.alerts.activateFailed"));
    }
  });

const discardTableQRCode = (table: TableViewModel) =>
  run(table.id, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("qrRotation.discard"),
      message: t("qrRotation.confirmDiscard"),
      confirmLabel: t("qrRotation.discard"),
    });
    if (!confirmed) return;

    try {
      await track(() => api.post(`/tables/${table.id}/qr/discard`));
      await fetchTables();
      toast.success(t("qrRotation.alerts.discarded"));
    } catch (error) {
      console.error("Failed to discard QR rotation:", error);
      toast.error(t("qrRotation.alerts.discardFailed"));
    }
  });

const prepareSelectedTableQRCodes = () =>
  run("bulk", async () => {
    const targets = tables.value.filter(
      (table) => isTableSelected(table.id) && !tableHasPendingQr(table),
    );
    if (targets.length === 0) {
      toast.warning(t("qrRotation.alerts.noneToPrepare"));
      return;
    }

    try {
      await track(() =>
        Promise.all(
          targets.map((table) => api.post(`/tables/${table.id}/qr/prepare`)),
        ),
      );
      await fetchTables();
      toast.success(t("qrRotation.alerts.prepared"));
    } catch (error) {
      console.error("Failed to prepare table QR rotations:", error);
      toast.error(t("qrRotation.alerts.prepareFailed"));
    }
  });

const discardAllPreparedTableQRCodes = () =>
  run("bulk", async () => {
    const targets = tables.value.filter(tableHasPendingQr);
    if (targets.length === 0) return;

    const confirmed = await confirmModal({
      type: "warning",
      title: t("qrRotation.discardAll"),
      message: t("qrRotation.confirmDiscardAll"),
      confirmLabel: t("qrRotation.discardAll"),
    });
    if (!confirmed) return;

    try {
      await track(() =>
        Promise.all(
          targets.map((table) => api.post(`/tables/${table.id}/qr/discard`)),
        ),
      );
      await fetchTables();
      toast.success(t("qrRotation.alerts.discarded"));
    } catch (error) {
      console.error("Failed to discard table QR rotations:", error);
      toast.error(t("qrRotation.alerts.discardFailed"));
    }
  });

const viewQRCode = (table: TableViewModel) => {
  selectedTable.value = table;
  showQRModal.value = true;
};

const manageSeats = (table: TableViewModel) => {
  router.push({
    name: "TableDetail",
    params: { id: table.id },
  });
};

const editTable = (table: TableViewModel) => {
  editingTable.value = { ...table };
  tableForm.value = {
    ...table,
    qrMode: table.qrMode || "table",
    seatConfig: {
      count: table.seatCount || table.capacity || 4,
      numberingStyle: table.seatNumberingStyle || "numeric",
    },
  };
  showTableModal.value = true;
};

const canDeleteTable = (table: TableViewModel) =>
  table.status !== "occupied" && !table.currentOrderId;

const describeDeletedTable = (table: {
  id: number;
  deletedAt: string;
  number: string;
  name: string | null;
  capacity: number;
}) => ({
  name: [table.number, table.name].filter(Boolean).join(" · "),
  detail: t("deletedItems.capacity", { count: table.capacity }),
});

const deleteTable = (table: TableViewModel) =>
  run(table.id, async () => {
    if (!canDeleteTable(table)) {
      toast.error(t("tables.deleteBlocked"));
      return;
    }

    const confirmed = await confirmModal({
      type: "danger",
      title: t("tables.confirm.deleteTitle"),
      message: t("tables.confirm.delete", { number: table.tableNumber }),
      confirmLabel: t("tables.confirm.deleteAction"),
    });
    if (!confirmed) return;

    try {
      await track(() => api.delete(`/tables/${table.id}`));
      if (selectedTable.value?.id === table.id) {
        selectedTable.value = null;
        showQRModal.value = false;
      }
      selectedTableIds.value = selectedTableIds.value.filter(
        (id) => id !== table.id,
      );
      tables.value = tables.value.filter((item) => item.id !== table.id);
      tablePagination.value.total = Math.max(
        0,
        tablePagination.value.total - 1,
      );
      toast.success(t("tables.alert.deleteSuccess"));
    } catch (error) {
      markErrorHandled(error);
      console.error("Failed to delete table:", error);
      toast.error(t("tables.alert.deleteFailed"));
    }
  });

const patchTable = (id: number, patch: Partial<TableViewModel>) => {
  tables.value = tables.value.map((item) =>
    item.id === id ? { ...item, ...patch } : item,
  );
};

// Release and reactivate show at once; occupying claims the table, so it waits.
// The endpoints answer with no table, so only the one card is patched.
const changeTableStatus = (table: TableViewModel) =>
  run(table.id, async () => {
    const claim = table.status === "available";
    const previous = {
      status: table.status,
      currentOrderId: table.currentOrderId,
    };
    if (!claim) {
      patchTable(table.id, { status: "available", currentOrderId: null });
    }
    try {
      await track(() => {
        if (table.status === "occupied") {
          return api.post(`/tables/${table.id}/release`);
        }
        if (table.status === "maintenance") {
          return api.put(`/tables/${table.id}`, { isActive: true });
        }
        // Manual seating from the floor plan: no order yet, so omit orderId
        return api.post(`/tables/${table.id}/occupy`, {
          occupiedBy: "manual",
        });
      });
      if (claim) patchTable(table.id, { status: "occupied" });
      toast.success(
        t("tables.alert.statusChanged", { number: table.tableNumber }),
      );
    } catch (error) {
      const current = tables.value.find((item) => item.id === table.id);
      if (!claim && current?.status === "available") {
        patchTable(table.id, previous);
      }
      markErrorHandled(error);
      console.error("Failed to change table status:", error);
      toast.error(t("tables.alert.statusChangeFailed"));
    }
  });

/** Set when the form was opened from a table's own page, to go back there. */
let returnToTableId: number | null = null;

const closeTableModal = () => {
  showTableModal.value = false;
  editingTable.value = null;
  numberTaken.value = false;
  tableForm.value = defaultTableForm();
  batchCount.value = 1;
  if (returnToTableId !== null) {
    const id = returnToTableId;
    returnToTableId = null;
    router.push({ name: "TableDetail", params: { id } });
  }
};

const confirmDiscard = useDiscardGuard();
let openedForm = "";
const formState = () => JSON.stringify([tableForm.value, batchCount.value]);
watch(showTableModal, (open) => {
  if (open) openedForm = formState();
});
const cancelTableModal = async () => {
  if (isSavingTable.value) return;
  if (await confirmDiscard(formState() !== openedForm)) {
    closeTableModal();
  }
};

const isSavingTable = ref(false);

const saveTable = async () => {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId || isSavingTable.value) return;

  const trimmedNumber = tableForm.value.tableNumber.trim();
  if (!trimmedNumber) {
    toast.warning(t("tables.alert.numberRequired"));
    return;
  }

  // Captured before closeTableModal() clears editingTable
  const isEdit = Boolean(editingTable.value);
  const numbers = batchNumbers.value;
  const batch = !isEdit && numbers.length > 1;
  let completed = 0;
  let created: ApiTable | undefined;
  if (
    !isEdit &&
    (!numbers.length || numbers.some((number) => number.length > 50))
  ) {
    toast.warning(t("tables.batchHint"));
    return;
  }
  if (batch) {
    const existing = new Set(tables.value.map((table) => table.tableNumber));
    const duplicate = numbers.find((number) => existing.has(number));
    if (duplicate) {
      toast.warning(`${duplicate} · ${t("tables.alert.numberTaken")}`);
      return;
    }
  }

  try {
    const isExistingSeatMode =
      editingTable.value?.qrMode === "seat" &&
      tableForm.value.qrMode === "seat";
    const isModeSwitch =
      editingTable.value &&
      editingTable.value.qrMode !== tableForm.value.qrMode;
    if (isModeSwitch) {
      const confirmed = await confirmModal({
        type: "warning",
        title: t("tableDetail.confirm.switchModeTitle"),
        message: t("tables.modeSwitchWarning"),
        confirmLabel: t("tableDetail.confirm.switchModeAction"),
      });
      if (!confirmed) return;
    }
    isSavingTable.value = true;
    const trimmedName = tableForm.value.tableName.trim();
    const trimmedLocation = tableForm.value.location.trim();
    const isActive = tableForm.value.status !== "maintenance";
    const isOccupied = tableForm.value.status === "occupied";

    if (editingTable.value) {
      const payload = {
        number: trimmedNumber,
        name: trimmedName || null,
        capacity: tableForm.value.capacity,
        location: trimmedLocation || null,
        // Guests may have sat down since this form opened: an untouched
        // status must not free their table.
        ...(tableForm.value.status !== editingTable.value.status && {
          isActive,
          isOccupied,
        }),
        qrMode: tableForm.value.qrMode,
        seatNumberingStyle: tableForm.value.seatConfig.numberingStyle,
      } as Record<string, unknown>;
      if (!isExistingSeatMode) {
        payload.seatCount =
          tableForm.value.qrMode === "seat"
            ? tableForm.value.seatConfig.count
            : 0;
      }
      const { id } = editingTable.value;
      await track(() => api.put(`/tables/${id}`, payload));
    } else {
      const details = {
        restaurantId,
        name: trimmedName || undefined,
        capacity: tableForm.value.capacity,
        location: trimmedLocation || undefined,
        isActive,
        isOccupied,
        qrMode: tableForm.value.qrMode,
        seatCount:
          tableForm.value.qrMode === "seat"
            ? tableForm.value.seatConfig.count
            : 0,
        seatNumberingStyle: tableForm.value.seatConfig.numberingStyle,
      };
      created = await track(async () => {
        let last: ApiTable | undefined;
        for (const number of numbers) {
          const response = await api.post<ApiTable>("/tables", {
            ...details,
            number,
          });
          last = response.data?.data;
          completed++;
        }
        return last;
      });
    }
    closeTableModal();
    if (!batch && created?.id) {
      tables.value = [...tables.value, mapTable(created)];
      tablePagination.value.total += 1;
    } else {
      await fetchTables();
    }
    toast.success(
      isEdit
        ? t("tables.alert.updateSuccess")
        : t("tables.alert.createSuccess"),
    );
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to save table:", error);
    if (batch && completed < numbers.length) {
      tableForm.value.tableNumber = numbers[completed];
      batchCount.value = numbers.length - completed;
      await fetchTables();
      toast.warning(
        t("tables.batchStopped", {
          count: completed,
          number: numbers[completed],
        }),
      );
    }
    if (parseUserFacingError(error).code === "TABLE_NUMBER_TAKEN") {
      numberTaken.value = true;
      return;
    }
    // The API answers these with a 409 and a specific code. Showing only
    // "儲存失敗" left the owner retrying forever with no idea that the seat
    // count is managed elsewhere, capacity cannot drop below it, or the table
    // number already exists.
    toast.error(
      resolveUserFacingError(error, t, {
        codeKeys: {
          SEAT_COUNT_VIA_SEAT_MANAGEMENT: "qrMode.seatCountManaged",
          SEAT_COUNT_EXCEEDS_CAPACITY: "qrMode.seatCountExceedsCapacity",
        },
        fallbackKey: "tables.alert.saveFailed",
      }).message,
    );
  } finally {
    isSavingTable.value = false;
  }
};

const downloadQRCode = () => {
  if (!selectedTable.value || !tableQrIsReady(selectedTable.value)) {
    toast.warning(t("qrReadiness.notReadyDescription"));
    return;
  }

  const dataUrl = qrModalRef.value?.getDataUrl();
  if (!dataUrl) return;
  const link = document.createElement("a");
  link.download = `QR-${selectedTable.value?.tableNumber || "table"}.png`;
  link.href = dataUrl;
  link.click();
};

const printQRCode = () => {
  if (!selectedTable.value || !tableQrIsReady(selectedTable.value)) {
    toast.warning(t("qrReadiness.notReadyDescription"));
    return;
  }

  const dataUrl = qrModalRef.value?.getDataUrl();
  if (!dataUrl) return;
  const label = t("tables.qrModal.title", {
    number: selectedTable.value?.tableNumber || "",
  });
  if (!printQRCodeSheet(label, [{ label, dataUrl }])) {
    toast.error(t("tables.alert.printFailed"));
  }
};

interface ApiSeat {
  seatNumber: string;
  seatName?: string | null;
  qrCode?: string | null;
  pendingQrCode?: string | null;
}

/**
 * Re-stickering a venue means printing many codes at once — one sheet per table
 * is not workable for a rollout (#88 phase 2).
 */
const printTableQRCodes = async (
  targets: Array<{
    id?: number;
    tableNumber: string;
    qrMode?: QRMode;
    qrCode?: string;
    pendingQrCode?: string;
  }>,
) => {
  if (targets.length === 0) {
    toast.warning(t("tables.alert.nothingToPrint"));
    return;
  }

  const hasSeatModeTarget = targets.some(
    (table) => table.qrMode === "seat" && table.id !== undefined,
  );

  // When there are no seat-mode tables to fetch asynchronously, check readiness
  // before opening a blank print window.
  if (!hasSeatModeTarget) {
    const readyTargets = targets.filter(tableQrIsReady);
    const skippedCount = targets.length - readyTargets.length;
    if (skippedCount > 0) {
      toast.warning(t("qrReadiness.skippedNotReady", { count: skippedCount }));
    }
    if (readyTargets.length === 0) {
      toast.warning(t("tables.alert.nothingToPrint"));
      return;
    }
  }

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    toast.error(t("tables.alert.printFailed"));
    return;
  }

  try {
    const printableEntries: Array<{ label: string; qrCode: string }> = [];
    let skippedCount = 0;

    for (const table of targets) {
      if (table.qrMode === "seat" && table.id !== undefined) {
        const seatResponse = await api.get("/seats", {
          tableId: table.id,
          limit: 100,
        });
        const seats = unwrapApiList<ApiSeat>(seatResponse.data.data);
        if (seats.length === 0) {
          skippedCount += 1;
          continue;
        }
        for (const seat of seats) {
          const seatCode = getPrintableQrCode(
            seat.pendingQrCode || undefined,
            seat.qrCode || undefined,
          );
          if (!isQrReady(seatCode)) {
            skippedCount += 1;
            continue;
          }
          const seatLabel = seat.seatName || seat.seatNumber;
          printableEntries.push({
            label: `${t("tables.qrModal.title", { number: table.tableNumber })} · ${seatLabel}`,
            qrCode: seatCode,
          });
        }
        continue;
      }

      if (!tableQrIsReady(table)) {
        skippedCount += 1;
        continue;
      }
      printableEntries.push({
        label: t("tables.qrModal.title", { number: table.tableNumber }),
        qrCode: printableTableQrCode(table),
      });
    }

    if (hasSeatModeTarget && skippedCount > 0) {
      toast.warning(t("qrReadiness.skippedNotReady", { count: skippedCount }));
    }

    if (printableEntries.length === 0) {
      printWindow.close();
      toast.warning(t("tables.alert.nothingToPrint"));
      return;
    }

    const qrCodes = await Promise.all(
      printableEntries.map(async (entry) => ({
        label: entry.label,
        dataUrl: await toPrintableDataUrl(entry.qrCode),
      })),
    );
    if (
      !printQRCodeSheetInWindow(
        printWindow,
        t("tables.qrModal.printAllTitle"),
        qrCodes,
      )
    ) {
      toast.error(t("tables.alert.printFailed"));
    }
  } catch (error) {
    printWindow.close();
    markErrorHandled(error);
    console.error("Failed to prepare table QR codes for printing:", error);
    toast.error(t("tables.alert.printFailed"));
  }
};

const printAllTableQRCodes = async () => {
  await printTableQRCodes(tables.value);
};

const fetchTables = async ({ background = false } = {}) => {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;

  const load = ++latestLoad;
  try {
    const response = await read(() =>
      api.get("/tables", { restaurantId, page: 1, limit: TABLE_FETCH_LIMIT }),
    );
    if (load !== latestLoad) return;
    if (response.data.success && response.data.data) {
      loadFailed.value = false;
      const firstPage = unwrapApiList<ApiTable>(response.data.data);
      const pagination = response.data.pagination ?? {
        page: 1,
        limit: TABLE_FETCH_LIMIT,
        total: firstPage.length,
        totalPages: 1,
      };

      const allRawTables = [...firstPage];
      const totalPages = Math.max(1, pagination.totalPages ?? 1);
      if (totalPages > 1) {
        const pageNumbers = Array.from(
          { length: totalPages - 1 },
          (_, index) => index + 2,
        );
        const extraResponses = await read(() =>
          Promise.all(
            pageNumbers.map((page) =>
              api.get("/tables", {
                restaurantId,
                page,
                limit: TABLE_FETCH_LIMIT,
              }),
            ),
          ),
        );
        if (load !== latestLoad) return;
        for (const pageResponse of extraResponses) {
          if (pageResponse.data.success && pageResponse.data.data) {
            allRawTables.push(
              ...unwrapApiList<ApiTable>(pageResponse.data.data),
            );
          }
        }
      }

      tables.value = allRawTables.map(mapTable);
      // The open QR dialog must show what the server holds now.
      selectedTable.value =
        tables.value.find((item) => item.id === selectedTable.value?.id) ??
        null;
      tablePagination.value = {
        ...pagination,
        total: Math.max(pagination.total ?? 0, tables.value.length),
      };
      // A selected id whose table has since been deleted would print a QR that
      // no longer resolves, so drop anything the server no longer returns.
      const liveIds = new Set(tables.value.map((table) => table.id));
      selectedTableIds.value = selectedTableIds.value.filter((id) =>
        liveIds.has(id),
      );
      const editId = Number(route.query.editTable);
      if (
        editId &&
        handledRouteEditId.value !== editId &&
        !showTableModal.value
      ) {
        const tableToEdit = tables.value.find((table) => table.id === editId);
        if (tableToEdit) {
          handledRouteEditId.value = editId;
          editTable(tableToEdit);
          returnToTableId = editId;
          // Used up: a reload must not open the form again.
          void router.replace({
            query: { ...route.query, editTable: undefined },
          });
        }
      }
    }
  } catch (error) {
    if (load !== latestLoad) return;
    console.error("Failed to fetch tables:", error);
    loadFailed.value = true;
    if (!background && tables.value.length) {
      toast.error(t("tables.alert.loadFailed"));
    }
  } finally {
    loaded.value = true;
  }
};

// Occupied / available follows orders and seating, not this page. Hold the
// poll while a table or QR modal is open so the list does not shift under it.
const tablesPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: () => {
    if (showTableModal.value || showQRModal.value) return;
    return fetchTables({ background: true });
  },
});

onMounted(() => {
  fetchTables();
  tablesPoller.start();
});
onBeforeUnmount(() => tablesPoller.stop());
</script>
