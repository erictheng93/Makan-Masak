<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <button type="button" class="ui-link text-start" @click="goBack">
          {{ t("tableDetail.backToList") }}
        </button>
        <h1>
          {{
            table.id
              ? t("tableDetail.tableNumber", { number: table.tableNumber })
              : t("tableDetail.title")
          }}
        </h1>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn-secondary" @click="editTable">
          {{ t("tableDetail.editTable") }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          data-testid="table-detail-switch-mode"
          @click="showModeSwitchModal = true"
        >
          {{ t("tableDetail.switchMode") }}
        </button>
      </div>
    </header>

    <div
      v-if="!table.id && isLoading"
      class="ui-skeleton h-40"
      role="status"
      :aria-label="t('common.loading')"
    />

    <LoadError
      v-else-if="!table.id"
      class="ui-panel"
      :title="t('tables.alert.loadFailed')"
      @retry="loadTableData"
    />

    <template v-else>
      <dl class="ui-stat-strip">
        <div class="ui-stat">
          <dt>{{ t("common.status") }}</dt>
          <dd>
            <span :class="statusBadge">{{ getStatusText(table.status) }}</span>
          </dd>
        </div>
        <div class="ui-stat">
          <dt>{{ t("tableDetail.capacity") }}</dt>
          <dd class="ui-stat-value">
            {{ t("tableDetail.capacityValue", { count: table.capacity }) }}
          </dd>
        </div>
        <div class="ui-stat">
          <dt>{{ t("tableDetail.location") }}</dt>
          <dd class="ui-stat-value">
            {{ table.location || t("tableDetail.locationNotSet") }}
          </dd>
        </div>
        <div v-if="table.qrMode === 'seat'" class="ui-stat">
          <dt>{{ t("tableDetail.seatCount") }}</dt>
          <dd class="ui-stat-value">
            {{ t("tableDetail.seatCountValue", { count: seats.length }) }}
          </dd>
        </div>
        <div class="ui-stat">
          <dt>{{ t("tableDetail.usageCount") }}</dt>
          <dd class="ui-stat-value">
            {{
              t("tableDetail.usageCountValue", { count: table.totalUsage || 0 })
            }}
          </dd>
        </div>
      </dl>

      <SeatManagement
        v-if="table.qrMode === 'seat'"
        :table-id="table.id"
        :table-number="table.tableNumber"
        :table-capacity="table.capacity"
        :seats="seats"
        :track="track"
        @seat-updated="patchSeat"
        @update="loadSeats"
      />

      <section v-else class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("tableDetail.qrCode.title") }}
        </h2>
        <div class="flex flex-col items-center gap-3 p-4 pt-0">
          <div v-if="isTableQrReady" class="ui-qr">
            <QRCodeRenderer
              :content="printableTableQrCode"
              :size="240"
              :padding="8"
            />
          </div>
          <p v-else class="text-center text-sm text-ios-red">
            {{ t("qrReadiness.notReadyDescription") }}
          </p>
          <p v-if="table.pendingQrCode" class="badge badge-warning">
            {{ t("qrRotation.pending") }}
          </p>
          <div class="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              class="btn-primary"
              :disabled="!isTableQrReady || isPending('qr')"
              @click="printQRCode"
            >
              {{ t("tableDetail.qrCode.print") }}
            </button>
            <button
              type="button"
              class="btn-secondary"
              :disabled="!isTableQrReady || isPending('qr')"
              @click="downloadQRCode"
            >
              {{ t("tableDetail.qrCode.download") }}
            </button>
            <button
              type="button"
              class="btn-ghost text-ios-red"
              :disabled="isPending('qr')"
              @click="regenerateQRCode"
            >
              {{ t("tableDetail.qrCode.regenerate") }}
            </button>
          </div>
        </div>
      </section>
    </template>

    <AppDialog
      :open="showModeSwitchModal"
      :title="t('tableDetail.modeSwitch.title')"
      form
      @close="showModeSwitchModal = false"
      @submit="switchQRMode"
    >
      <QRModeSelector
        v-model="newQRMode"
        v-model:seat-config="newSeatConfig"
        :max-seat-count="table.capacity"
      />
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showModeSwitchModal = false"
        >
          {{ t("tableDetail.modeSwitch.cancel") }}
        </button>
        <button
          type="submit"
          class="btn-primary"
          :disabled="newQRMode === table.qrMode || isPending('mode')"
        >
          {{ t("tableDetail.modeSwitch.confirm") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onBeforeUnmount, onMounted } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useRouter, useRoute } from "vue-router";
import { api, unwrapApiList, unwrapApiPayload } from "@/services/api";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import type { Seat } from "@makanmasak/shared-types";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import SeatManagement from "../components/tables/SeatManagement.vue";
import QRModeSelector from "../components/tables/QRModeSelector.vue";
import QRCodeRenderer from "../components/tables/QRCodeRenderer.vue";
import { getPrintableQrCode, isQrReady } from "@/utils/qrReadiness";
import {
  printQRCodeSheetInWindow,
  toPrintableDataUrl,
} from "@/utils/qrPrintSheet";
import { useRowWrites } from "@/composables/useRowWrites";

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const router = useRouter();
const route = useRoute();
const { run, isPending, track, read } = useRowWrites<"qr" | "mode">();

// 響應式數據
const isLoading = ref(true);

const table = ref({
  id: 0,
  tableNumber: "",
  tableName: "",
  capacity: 0,
  location: "",
  status: "available",
  qrMode: "table" as "table" | "seat",
  qrCode: "",
  pendingQrCode: "",
  pendingQrCodeVersion: null as number | null,
  pendingQrPreparedAt: null as string | null,
  totalUsage: 0,
});

const seats = ref<Seat[]>([]);
const showModeSwitchModal = ref(false);

const newQRMode = ref<"table" | "seat">("table");
const newSeatConfig = ref({
  count: 10,
  numberingStyle: "numeric" as "numeric" | "alphabetic",
});

// 方法
const goBack = () => {
  router.push({ name: "SeatingTableSetup" });
};

const editTable = () => {
  router.push({
    name: "SeatingTableSetup",
    query: { editTable: String(table.value.id) },
  });
};

const statusBadge = computed(
  () =>
    `badge ${
      {
        available: "badge-success",
        occupied: "badge-info",
      }[table.value.status] ?? ""
    }`,
);

const getStatusText = (status: string) => {
  const keys: Record<string, string> = {
    available: "tableDetail.status.available",
    occupied: "tableDetail.status.occupied",
    reserved: "tableDetail.status.reserved",
    maintenance: "tableDetail.status.maintenance",
  };
  return keys[status] ? t(keys[status]) : status;
};

const printableTableQrCode = computed(() =>
  getPrintableQrCode(table.value.pendingQrCode, table.value.qrCode),
);
const isTableQrReady = computed(() => isQrReady(printableTableQrCode.value));

const loadSeats = async () => {
  if (table.value.qrMode !== "seat" || !table.value.id) return;

  try {
    const response = await read(() =>
      api.get("/seats", { tableId: table.value.id }),
    );
    if (response.data.success && response.data.data) {
      seats.value = unwrapApiList<Seat>(response.data.data);
    }
  } catch (error) {
    console.error("Failed to load seats:", error);
  }
};

const patchSeat = (updated: { id: number }) => {
  seats.value = seats.value.map((seat) =>
    seat.id === updated.id ? ({ ...seat, ...updated } as Seat) : seat,
  );
};

const switchQRMode = () =>
  run("mode", async () => {
    if (table.value.status === "occupied") {
      toast.error(t("tableDetail.confirm.occupiedError"));
      return;
    }

    const modeName =
      newQRMode.value === "table"
        ? t("tableDetail.tableMode")
        : t("tableDetail.seatMode");
    const confirmed = await confirmModal({
      type: "warning",
      title: t("tableDetail.confirm.switchModeTitle"),
      message: t("tableDetail.confirm.switchMode", { mode: modeName }),
      confirmLabel: t("tableDetail.confirm.switchModeAction"),
    });
    if (!confirmed) return;

    try {
      await track(() =>
        api.put(`/tables/${table.value.id}`, {
          qrMode: newQRMode.value,
          seatCount: newQRMode.value === "seat" ? newSeatConfig.value.count : 0,
          seatNumberingStyle: newSeatConfig.value.numberingStyle,
        }),
      );
      showModeSwitchModal.value = false;
      toast.success(t("tableDetail.confirm.switchSuccess"));
      await loadTableData();
    } catch (error) {
      console.error("Failed to switch QR mode:", error);
      toast.error(t("tableDetail.confirm.switchFailed"));
    }
  });

const downloadQRCode = async () => {
  if (!isTableQrReady.value) {
    toast.warning(t("qrReadiness.notReadyDescription"));
    return;
  }
  const link = document.createElement("a");
  link.download = `QR-${table.value.tableNumber || "table"}.png`;
  link.href = await toPrintableDataUrl(printableTableQrCode.value);
  link.click();
};

const printQRCode = async () => {
  if (!isTableQrReady.value) {
    toast.warning(t("qrReadiness.notReadyDescription"));
    return;
  }

  const printWindow = window.open("", "_blank");
  if (!printWindow) return;
  const label = `${t("tableDetail.qrCode.title")} - ${table.value.tableNumber}`;
  const dataUrl = await toPrintableDataUrl(printableTableQrCode.value);
  if (!printQRCodeSheetInWindow(printWindow, label, [{ label, dataUrl }])) {
    toast.error(t("tables.alert.printFailed"));
  }
};

const regenerateQRCode = () =>
  run("qr", async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("tableDetail.confirm.regenerateTitle"),
      message: t("tableDetail.confirm.regenerateConfirm"),
      confirmLabel: t("tableDetail.confirm.regenerateAction"),
    });
    if (!confirmed) return;

    try {
      const response = await track(() =>
        api.post(`/tables/${table.value.id}/regenerate-qr`, {}),
      );
      if (response.data.success && response.data.data) {
        const result = response.data.data as { qrCode: string };
        table.value.qrCode = result.qrCode;
        table.value.pendingQrCode = "";
        table.value.pendingQrCodeVersion = null;
        table.value.pendingQrPreparedAt = null;
        toast.success(t("tables.alert.qrGenerated"));
      }
    } catch (error) {
      console.error("Failed to regenerate QR code:", error);
      toast.error(t("tableDetail.confirm.regenerateFailed"));
    }
  });

const loadTableData = async () => {
  const tableId = route.params.id;
  if (!tableId) return;

  isLoading.value = true;
  try {
    const response = await read(() => api.get(`/tables/${tableId}`));
    if (response.data.success && response.data.data) {
      const data = unwrapApiPayload<{
        id: number | string;
        number?: string;
        tableNumber?: string;
        name?: string;
        tableName?: string;
        capacity?: number;
        location?: string;
        isActive?: boolean;
        isOccupied?: boolean;
        qrMode?: "table" | "seat";
        seatCount?: number;
        seatNumberingStyle?: "numeric" | "alphabetic";
        qrCode?: string;
        pendingQrCode?: string | null;
        pendingQrCodeVersion?: number | null;
        pendingQrPreparedAt?: string | null;
        status?: string;
        totalUsage?: number;
        createdAt?: string;
        updatedAt?: string;
      }>(response.data.data);
      table.value = {
        id:
          typeof data.id === "number"
            ? data.id
            : Number.parseInt(String(data.id), 10) || 0,
        tableNumber: data.number || data.tableNumber || "",
        tableName: data.name || data.tableName || "",
        capacity: data.capacity ?? 0,
        location: data.location || "",
        status: !data.isActive
          ? "maintenance"
          : data.isOccupied
            ? "occupied"
            : "available",
        qrMode: data.qrMode || "table",
        qrCode: data.qrCode || "",
        pendingQrCode: data.pendingQrCode || "",
        pendingQrCodeVersion: data.pendingQrCodeVersion ?? null,
        pendingQrPreparedAt: data.pendingQrPreparedAt ?? null,
        totalUsage: data.totalUsage || 0,
      };

      // 初始化新模式為當前模式
      newQRMode.value = table.value.qrMode;
      newSeatConfig.value = {
        count: data.seatCount || data.capacity || 1,
        numberingStyle: data.seatNumberingStyle || "numeric",
      };

      // 如果是座位模式，載入座位數據
      if (table.value.qrMode === "seat") {
        await loadSeats();
      }
    }
  } catch (error) {
    console.error("Failed to load table:", error);
  } finally {
    isLoading.value = false;
  }
};

// Occupancy changes with orders. Hold the poll while the mode-switch modal is
// open: a reload resets the QR mode and seat config being edited there.
const tablePoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: () => {
    if (isLoading.value || showModeSwitchModal.value) return;
    return loadTableData();
  },
});

onMounted(() => {
  loadTableData();
  tablePoller.start();
});
onBeforeUnmount(() => tablePoller.stop());
</script>
