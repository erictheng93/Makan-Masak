<template>
  <section class="ui-panel">
    <div class="ui-toolbar justify-between p-4">
      <h2 class="text-base font-semibold">{{ t("seatManagement.title") }}</h2>
      <div class="ui-toolbar">
        <button
          type="button"
          class="btn-ghost text-ios-red"
          :disabled="!seats.length || isPending('bulk')"
          @click="regenerateAllQR"
        >
          {{ t("seatManagement.regenerateQR") }}
        </button>
        <button
          v-if="pendingSeatCount > 0"
          type="button"
          class="btn-ghost"
          :disabled="isPending('bulk')"
          @click="discardAllSeatQR"
        >
          {{ t("qrRotation.discardAll") }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          :disabled="!seats.length || isPending('bulk')"
          @click="prepareAllSeatQR"
        >
          {{ t("qrRotation.prepareAll") }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          :disabled="printableSeats.length === 0"
          @click="printAllSeatQRCodes"
        >
          <PrinterIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("seatManagement.printAllQR") }}
        </button>
        <button
          type="button"
          class="btn-primary"
          @click="showBatchCreateModal = true"
        >
          <PlusIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("seatManagement.batchCreate") }}
        </button>
      </div>
    </div>

    <SeatGrid :seats="seats" @seat-click="handleSeatClick" />

    <AppDialog
      :open="showSeatModal"
      :title="`${t('seatManagement.seatDetail')} ${selectedSeat?.seatNumber ?? ''}`"
      size="lg"
      form
      persistent
      @close="cancelSeatModal"
      @submit="updateSeat"
    >
      <div v-if="selectedSeat" class="grid gap-6 sm:grid-cols-2">
        <div class="space-y-4">
          <div>
            <label class="label" for="seat-number">{{
              t("seatManagement.seatNumber")
            }}</label>
            <input
              id="seat-number"
              v-model="seatForm.seatNumber"
              type="text"
              class="input"
              required
              :aria-invalid="numberTaken"
              @input="numberTaken = false"
            />
            <p v-if="numberTaken" class="ui-field-error" role="alert">
              {{ t("seatManagement.alerts.numberTaken") }}
            </p>
          </div>
          <div>
            <label class="label" for="seat-name">{{
              t("seatManagement.seatName")
            }}</label>
            <input
              id="seat-name"
              v-model="seatForm.seatName"
              type="text"
              class="input"
            />
          </div>
          <div>
            <label class="label" for="seat-position">{{
              t("seatManagement.positionDesc")
            }}</label>
            <input
              id="seat-position"
              v-model="seatForm.position"
              type="text"
              :placeholder="t('seatManagement.positionPlaceholder')"
              class="input"
            />
          </div>
          <label class="flex min-h-11 items-center justify-between text-sm">
            {{ t("seatManagement.enableSeat") }}
            <input
              v-model="seatForm.isActive"
              type="checkbox"
              role="switch"
              class="ui-switch"
            />
          </label>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between gap-3">
              <dt class="text-ios-secondary">
                {{ t("seatManagement.statusLabel") }}
              </dt>
              <dd>
                <span
                  :class="
                    selectedSeat.isOccupied
                      ? 'badge badge-info'
                      : 'badge badge-success'
                  "
                >
                  {{
                    selectedSeat.isOccupied
                      ? t("seatManagement.occupied")
                      : t("seatManagement.available")
                  }}
                </span>
              </dd>
            </div>
            <div class="flex justify-between gap-3">
              <dt class="text-ios-secondary">
                {{ t("seatManagement.usageCount") }}
              </dt>
              <dd>{{ selectedSeat.totalUsage }}</dd>
            </div>
            <div
              v-if="selectedSeat.currentOrderId"
              class="flex justify-between gap-3"
            >
              <dt class="text-ios-secondary">
                {{ t("seatManagement.currentOrder") }}
              </dt>
              <dd>#{{ selectedSeat.currentOrderId }}</dd>
            </div>
            <div
              v-if="selectedSeat.occupiedBy"
              class="flex justify-between gap-3"
            >
              <dt class="text-ios-secondary">
                {{ t("seatManagement.occupiedBy") }}
              </dt>
              <dd>{{ selectedSeat.occupiedBy }}</dd>
            </div>
          </dl>
          <button
            v-if="selectedSeat.isOccupied"
            type="button"
            class="btn-secondary"
            :disabled="seatBusy"
            @click="releaseSeat"
          >
            {{ t("seatManagement.releaseSeat") }}
          </button>
        </div>

        <div class="flex flex-col items-center gap-3">
          <div v-if="seatQrIsReady(selectedSeat)" class="ui-qr">
            <QRCodeRenderer
              ref="seatQrRef"
              :content="printableSeatQrCode(selectedSeat)"
              :label="selectedSeat.seatNumber"
              :size="160"
              :padding="8"
            />
          </div>
          <p v-else class="text-center text-sm text-ios-red">
            {{ t("qrReadiness.notReadyDescription") }}
          </p>
          <p v-if="seatHasPendingQr(selectedSeat)" class="text-sm">
            {{ t("qrRotation.pendingHint") }}
          </p>
          <div class="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              class="btn-secondary"
              :disabled="!seatQrIsReady(selectedSeat) || seatBusy"
              @click="printSeatQRCode"
            >
              {{ t("tables.qrModal.print") }}
            </button>
            <button
              type="button"
              class="btn-secondary"
              :disabled="!seatQrIsReady(selectedSeat) || seatBusy"
              @click="downloadSeatQRCode"
            >
              {{ t("tables.qrModal.download") }}
            </button>
            <template v-if="seatHasPendingQr(selectedSeat)">
              <button
                type="button"
                class="btn-secondary"
                :disabled="seatBusy"
                @click="activateSeatQR"
              >
                {{ t("qrRotation.activate") }}
              </button>
              <button
                type="button"
                class="btn-ghost"
                :disabled="seatBusy"
                @click="discardSeatQR"
              >
                {{ t("qrRotation.discard") }}
              </button>
            </template>
            <button
              v-else
              type="button"
              class="btn-ghost"
              :disabled="seatBusy"
              @click="prepareSeatQR"
            >
              {{ t("qrRotation.prepare") }}
            </button>
            <button
              type="button"
              class="btn-ghost text-ios-red"
              :disabled="seatBusy"
              @click="regenerateSeatQR"
            >
              {{ t("seatManagement.regenerateQR") }}
            </button>
          </div>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-ghost mr-auto text-ios-red"
          :disabled="seatBusy"
          @click="deleteSeat"
        >
          {{ t("seatManagement.deleteSeat") }}
        </button>
        <button type="button" class="btn-secondary" @click="cancelSeatModal">
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          class="btn-primary"
          :disabled="savingSeat || seatBusy"
        >
          {{ t("seatManagement.updateSeat") }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showBatchCreateModal"
      :title="t('seatManagement.batchCreate')"
      size="sm"
      form
      persistent
      @close="showBatchCreateModal = false"
      @submit="batchCreateSeats"
    >
      <div class="space-y-4">
        <p v-if="atSeatCapacity" class="text-sm text-ios-orange" role="alert">
          {{ t("seatManagement.atCapacity", { capacity: tableCapacityLimit }) }}
        </p>
        <div>
          <label class="label" for="batch-count">{{
            t("seatManagement.seatCount")
          }}</label>
          <input
            id="batch-count"
            v-model.number="batchForm.count"
            type="number"
            min="1"
            :max="batchSeatLimit"
            :disabled="atSeatCapacity"
            required
            class="input"
          />
        </div>
        <div>
          <label class="label" for="batch-numbering">{{
            t("seatManagement.numberingStyle")
          }}</label>
          <select
            id="batch-numbering"
            v-model="batchForm.numberingStyle"
            class="input"
          >
            <option value="numeric">{{ t("seatManagement.numeric") }}</option>
            <option value="alphabetic">
              {{ t("seatManagement.alphabetic") }}
            </option>
          </select>
        </div>
        <div>
          <label class="label" for="batch-prefix">{{
            t("seatManagement.prefix")
          }}</label>
          <input
            id="batch-prefix"
            v-model="batchForm.prefix"
            type="text"
            :placeholder="t('seatManagement.prefixPlaceholder')"
            maxlength="10"
            class="input"
          />
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("seatManagement.preview") }}: {{ batchForm.prefix }}01,
            {{ batchForm.prefix }}02…
          </p>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showBatchCreateModal = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          class="btn-primary"
          :disabled="atSeatCapacity || creating"
        >
          {{ t("seatManagement.create") }}
        </button>
      </template>
    </AppDialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { api } from "@/services/api";
import { markErrorHandled } from "@/utils/errorHandler";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { parseUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import type { Table } from "@/types";
import { PlusIcon, PrinterIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
import {
  printQRCodeSheet,
  printQRCodeSheetInWindow,
  toPrintableDataUrl,
} from "@/utils/qrPrintSheet";
import { getPrintableQrCode, isQrReady } from "@/utils/qrReadiness";
import QRCodeRenderer from "./QRCodeRenderer.vue";
import SeatGrid from "./SeatGrid.vue";
import { useRowWrites } from "@/composables/useRowWrites";

interface Seat {
  id: number;
  tableId: number;
  seatNumber: string;
  seatName?: string;
  position?: string;
  qrCode: string;
  pendingQrCode?: string | null;
  pendingQrCodeVersion?: number | null;
  pendingQrPreparedAt?: string | Date | null;
  isOccupied: boolean;
  isActive: boolean;
  currentOrderId?: number;
  occupiedBy?: string;
  totalUsage: number;
}

interface Props {
  tableId: number;
  tableNumber: string;
  tableCapacity?: number;
  seats: Seat[];
  /** The parent's `useRowWrites().track`, so its seat reload cannot undo a write. */
  track?: <T>(request: () => Promise<T>) => Promise<T>;
}

interface Emits {
  (e: "update"): void;
  (e: "seatUpdated", seat: Seat): void;
  (e: "seatDeleted", seatId: number): void;
  (e: "seatsCreated", seats: Seat[]): void;
}

const props = defineProps<Props>();

const emit = defineEmits<Emits>();
const { run, isPending } = useRowWrites<number | "bulk">();
const track = <T,>(request: () => Promise<T>) =>
  props.track ? props.track(request) : request();

const savingSeat = ref(false);
const creating = ref(false);
const showSeatModal = ref(false);
const showBatchCreateModal = ref(false);
const selectedSeat = ref<Seat | null>(null);
const seatQrRef = ref<InstanceType<typeof QRCodeRenderer> | null>(null);
const seatBusy = computed(() =>
  selectedSeat.value ? isPending(selectedSeat.value.id) : false,
);
// The open dialog must print what the seat holds now, not what it held when opened.
watch(
  () => props.seats,
  (seats) => {
    const id = selectedSeat.value?.id;
    selectedSeat.value =
      seats.find((seat) => seat.id === id) ?? selectedSeat.value;
  },
);
const printableSeatQrCode = (seat: Seat) =>
  getPrintableQrCode(seat.pendingQrCode, seat.qrCode);
const seatQrIsReady = (seat: Seat) => isQrReady(printableSeatQrCode(seat));
const seatHasPendingQr = (seat: Seat) => Boolean(seat.pendingQrCode);
const printableSeats = computed(() =>
  props.seats.filter((seat) => seat.isActive && seatQrIsReady(seat)),
);
const pendingSeatCount = computed(
  () => props.seats.filter(seatHasPendingQr).length,
);

const seatForm = ref({
  seatNumber: "",
  seatName: "",
  position: "",
  isActive: true,
});

const batchForm = ref({
  count: 10,
  numberingStyle: "numeric" as "numeric" | "alphabetic",
  prefix: "",
});
const resolvedTableCapacity = ref<number | undefined>(props.tableCapacity);

const activeSeatCount = computed(
  () => props.seats.filter((seat) => seat.isActive).length,
);
const tableCapacityLimit = computed(() =>
  Math.max(resolvedTableCapacity.value ?? 100, 1),
);
const remainingSeatCapacity = computed(() =>
  Math.max(tableCapacityLimit.value - activeSeatCount.value, 0),
);
// A full table has room for nothing, and the input has to say so. Clamping the
// ceiling up to 1 made the field offer a seat the server then refused with a
// 400, and typing anything above it tripped silent HTML5 validation -- the
// submit handler never ran and the dialog just sat there.
const atSeatCapacity = computed(() => remainingSeatCapacity.value === 0);
const batchSeatLimit = computed(() => remainingSeatCapacity.value);
const batchSeatDefault = computed(() =>
  Math.min(remainingSeatCapacity.value, tableCapacityLimit.value),
);

watch(
  () => props.tableCapacity,
  (capacity) => {
    resolvedTableCapacity.value = capacity;
  },
);

const loadTableCapacity = async () => {
  if (props.tableCapacity !== undefined) return;

  try {
    const response = await api.get<Table>(`/tables/${props.tableId}`);
    const capacity = response.data?.data?.capacity;
    if (typeof capacity === "number") {
      resolvedTableCapacity.value = capacity;
    }
  } catch (error) {
    console.error("Failed to load table capacity:", error);
  }
};

watch(showBatchCreateModal, async (isOpen) => {
  if (isOpen) {
    await loadTableCapacity();
    batchForm.value.count = batchSeatDefault.value;
  }
});

const extractApiErrorMessage = (error: unknown): string | undefined => {
  if (typeof error === "object" && error !== null) {
    const candidate = error as {
      message?: unknown;
      response?: { data?: { error?: unknown; message?: unknown } };
    };
    const apiError = candidate.response?.data?.error;

    if (typeof apiError === "string" && apiError.trim()) {
      return apiError;
    }
    if (
      typeof apiError === "object" &&
      apiError !== null &&
      "message" in apiError &&
      typeof (apiError as { message?: unknown }).message === "string"
    ) {
      return (apiError as { message: string }).message;
    }
    if (typeof candidate.response?.data?.message === "string") {
      return candidate.response.data.message;
    }
    if (typeof candidate.message === "string") {
      return candidate.message;
    }
  }

  return undefined;
};

// 處理座位點擊
const numberTaken = ref(false);

const handleSeatClick = (seat: Seat) => {
  numberTaken.value = false;
  selectedSeat.value = seat;
  seatForm.value = {
    seatNumber: seat.seatNumber,
    seatName: seat.seatName || "",
    position: seat.position || "",
    isActive: seat.isActive,
  };
  showSeatModal.value = true;
};

// 關閉座位詳情 Modal
const closeSeatModal = () => {
  showSeatModal.value = false;
  selectedSeat.value = null;
  seatForm.value = {
    seatNumber: "",
    seatName: "",
    position: "",
    isActive: true,
  };
};

const confirmDiscard = useDiscardGuard();
const cancelSeatModal = async () => {
  const seat = selectedSeat.value;
  const dirty =
    seat !== null &&
    (seatForm.value.seatNumber !== seat.seatNumber ||
      seatForm.value.seatName !== (seat.seatName || "") ||
      seatForm.value.position !== (seat.position || "") ||
      seatForm.value.isActive !== seat.isActive);
  if (await confirmDiscard(dirty)) closeSeatModal();
};

const closeSeatModalFor = (id: number) => {
  if (selectedSeat.value?.id === id) closeSeatModal();
};

// 更新座位
const updateSeat = async () => {
  const seat = selectedSeat.value;
  if (!seat) return;

  // The seat number is the seat's identity in its QR; the server reissues the
  // code on a renumber, so the printed one stops working.
  if (seatForm.value.seatNumber !== seat.seatNumber) {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("seatManagement.seatDetail"),
      message: t("seatManagement.alerts.renumberConfirm", {
        seat: seatForm.value.seatNumber,
      }),
      confirmLabel: t("common.save"),
    });
    if (!confirmed) return;
  }

  if (savingSeat.value) return;
  savingSeat.value = true;
  try {
    const response = await track(() =>
      api.put(`/seats/${seat.id}`, {
        seatNumber: seatForm.value.seatNumber,
        seatName: seatForm.value.seatName || undefined,
        position: seatForm.value.position || undefined,
        isActive: seatForm.value.isActive,
      }),
    );

    emit("seatUpdated", {
      ...seat,
      ...(response.data?.data || seatForm.value),
    });

    closeSeatModalFor(seat.id);
    toast.success(t("seatManagement.alerts.updateSuccess"));
    emit("update");
  } catch (error) {
    console.error("Failed to update seat:", error);
    if (parseUserFacingError(error).code === "SEAT_NUMBER_TAKEN") {
      numberTaken.value = true;
      markErrorHandled(error);
      return;
    }
    toast.error(t("seatManagement.alerts.updateFailed"));
  } finally {
    savingSeat.value = false;
  }
};

// 刪除座位
const deleteSeat = () => {
  const seat = selectedSeat.value;
  if (!seat) return;

  return run(seat.id, async () => {
    if (seat.isOccupied) {
      toast.warning(t("seatManagement.alerts.cannotDeleteOccupied"));
      return;
    }

    const confirmed = await confirmModal({
      type: "danger",
      title: t("seatManagement.deleteSeat"),
      message: t("seatManagement.alerts.deleteConfirm", {
        seat: seat.seatNumber,
      }),
      confirmLabel: t("common.delete"),
    });
    if (!confirmed) return;

    try {
      await track(() => api.delete(`/seats/${seat.id}`));

      emit("seatDeleted", seat.id);
      closeSeatModalFor(seat.id);
      toast.success(t("seatManagement.alerts.deleteSuccess"));
      emit("update");
    } catch (error) {
      console.error("Failed to delete seat:", error);
      toast.error(t("seatManagement.alerts.deleteFailed"));
    }
  });
};

// 釋放座位
const releaseSeat = () => {
  const seat = selectedSeat.value;
  if (!seat) return;

  return run(seat.id, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("seatManagement.releaseSeat"),
      message: t("seatManagement.alerts.releaseConfirm", {
        seat: seat.seatNumber,
      }),
      confirmLabel: t("seatManagement.releaseSeat"),
    });
    if (!confirmed) return;

    const { isOccupied, currentOrderId, occupiedBy } = seat;
    emit("seatUpdated", {
      ...seat,
      isOccupied: false,
      currentOrderId: undefined,
      occupiedBy: undefined,
    });
    closeSeatModalFor(seat.id);

    try {
      await track(() => api.post(`/seats/${seat.id}/release`));
      emit("update");
    } catch (error) {
      const current = props.seats.find((item) => item.id === seat.id);
      if (current && !current.isOccupied) {
        emit("seatUpdated", {
          ...current,
          isOccupied,
          currentOrderId,
          occupiedBy,
        });
      }
      console.error("Failed to release seat:", error);
      toast.error(t("seatManagement.alerts.releaseFailed"));
    }
  });
};

// 重新生成座位 QR
const regenerateSeatQR = () => {
  const seat = selectedSeat.value;
  if (!seat) return;

  return run(seat.id, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("seatManagement.regenerateQR"),
      message: t("seatManagement.alerts.regenerateConfirm", {
        seat: seat.seatNumber,
      }),
      confirmLabel: t("seatManagement.regenerateQR"),
    });
    if (!confirmed) return;

    try {
      const response = await track(() =>
        api.post<{ qrCode?: string }>(`/seats/${seat.id}/regenerate-qr`),
      );
      // The old code is dead now, even if the reload below fails.
      const qrCode = response?.data?.data?.qrCode;
      if (qrCode) {
        const fresh = { ...seat, qrCode, pendingQrCode: null };
        if (selectedSeat.value?.id === seat.id) selectedSeat.value = fresh;
        emit("seatUpdated", fresh);
      }

      emit("update");
      toast.success(t("seatManagement.alerts.regenerateSuccess"));
    } catch (error) {
      console.error("Failed to regenerate QR:", error);
      toast.error(t("seatManagement.alerts.regenerateFailed"));
    }
  });
};

const prepareSeatQR = () => {
  const seat = selectedSeat.value;
  if (!seat) return;

  return run(seat.id, async () => {
    try {
      await track(() => api.post(`/seats/${seat.id}/qr/prepare`));
      emit("update");
      closeSeatModalFor(seat.id);
      toast.success(t("qrRotation.alerts.prepared"));
    } catch (error) {
      console.error("Failed to prepare seat QR rotation:", error);
      toast.error(t("qrRotation.alerts.prepareFailed"));
    }
  });
};

const activateSeatQR = () => {
  const seat = selectedSeat.value;
  if (!seat) return;

  return run(seat.id, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("qrRotation.activate"),
      message: t("qrRotation.confirmActivate"),
      confirmLabel: t("qrRotation.activate"),
    });
    if (!confirmed) return;

    try {
      await track(() => api.post(`/seats/${seat.id}/qr/activate`));
      emit("update");
      closeSeatModalFor(seat.id);
      toast.success(t("qrRotation.alerts.activated"));
    } catch (error) {
      console.error("Failed to activate seat QR rotation:", error);
      toast.error(t("qrRotation.alerts.activateFailed"));
    }
  });
};

const discardSeatQR = () => {
  const seat = selectedSeat.value;
  if (!seat) return;

  return run(seat.id, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("qrRotation.discard"),
      message: t("qrRotation.confirmDiscard"),
      confirmLabel: t("qrRotation.discard"),
    });
    if (!confirmed) return;

    try {
      await track(() => api.post(`/seats/${seat.id}/qr/discard`));
      emit("update");
      closeSeatModalFor(seat.id);
      toast.success(t("qrRotation.alerts.discarded"));
    } catch (error) {
      console.error("Failed to discard seat QR rotation:", error);
      toast.error(t("qrRotation.alerts.discardFailed"));
    }
  });
};

const downloadSeatQRCode = () => {
  if (!selectedSeat.value || !seatQrIsReady(selectedSeat.value)) {
    toast.warning(t("qrReadiness.notReadyDescription"));
    return;
  }

  const dataUrl = seatQrRef.value?.getDataUrl();
  if (!dataUrl) return;
  const link = document.createElement("a");
  link.download = `QR-${props.tableNumber}-${selectedSeat.value.seatNumber}.png`;
  link.href = dataUrl;
  link.click();
};

const printSeatQRCode = () => {
  if (!selectedSeat.value || !seatQrIsReady(selectedSeat.value)) {
    toast.warning(t("qrReadiness.notReadyDescription"));
    return;
  }

  const dataUrl = seatQrRef.value?.getDataUrl();
  if (!dataUrl) return;
  const label = t("seatManagement.printLabel", {
    table: props.tableNumber,
    seat: selectedSeat.value.seatNumber,
  });
  if (!printQRCodeSheet(label, [{ label, dataUrl }])) {
    toast.error(t("seatManagement.alerts.printFailed"));
  }
};

const printAllSeatQRCodes = async () => {
  const skippedCount =
    props.seats.filter((seat) => seat.isActive).length -
    printableSeats.value.length;
  if (skippedCount > 0) {
    toast.warning(t("qrReadiness.skippedNotReady", { count: skippedCount }));
  }
  if (printableSeats.value.length === 0) return;

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    toast.error(t("seatManagement.alerts.printFailed"));
    return;
  }

  try {
    const qrCodes = await Promise.all(
      printableSeats.value.map(async (seat) => ({
        label: t("seatManagement.printLabel", {
          table: props.tableNumber,
          seat: seat.seatNumber,
        }),
        dataUrl: await toPrintableDataUrl(printableSeatQrCode(seat)),
      })),
    );
    const title = t("seatManagement.printAllTitle", {
      table: props.tableNumber,
    });
    if (!printQRCodeSheetInWindow(printWindow, title, qrCodes)) {
      toast.error(t("seatManagement.alerts.printFailed"));
    }
  } catch (error) {
    console.error("Failed to prepare seat QR codes for printing:", error);
    toast.error(t("seatManagement.alerts.printFailed"));
  }
};

// 批量創建座位
const batchCreateSeats = async () => {
  if (creating.value) return;
  creating.value = true;
  try {
    const response = await track(() =>
      api.post("/seats/batch-create", {
        tableId: props.tableId,
        seatCount: batchForm.value.count,
        numberingStyle: batchForm.value.numberingStyle,
        prefix: batchForm.value.prefix || undefined,
      }),
    );

    const createdSeats = (response.data?.data || []) as Seat[];
    emit("seatsCreated", createdSeats);
    showBatchCreateModal.value = false;
    emit("update");
    toast.success(
      t("seatManagement.alerts.batchCreateSuccess", {
        count: batchForm.value.count,
      }),
    );
  } catch (error) {
    console.error("Failed to batch create seats:", error);
    toast.error(
      extractApiErrorMessage(error) ||
        t("seatManagement.alerts.batchCreateFailed"),
    );
  } finally {
    creating.value = false;
  }
};

// 重新生成所有 QR
const regenerateAllQR = () =>
  run("bulk", async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("seatManagement.regenerateQR"),
      message: t("seatManagement.alerts.regenerateAllConfirm"),
      confirmLabel: t("seatManagement.regenerateQR"),
    });
    if (!confirmed) return;

    try {
      await track(() =>
        api.post("/seats/batch-regenerate-qr", { tableId: props.tableId }),
      );

      emit("update");
      toast.success(t("seatManagement.alerts.regenerateAllSuccess"));
    } catch (error) {
      console.error("Failed to regenerate all QR codes:", error);
      toast.error(t("seatManagement.alerts.regenerateFailed"));
    }
  });

const prepareAllSeatQR = () =>
  run("bulk", async () => {
    try {
      await track(() =>
        api.post("/seats/batch-prepare-qr", { tableId: props.tableId }),
      );

      emit("update");
      toast.success(t("qrRotation.alerts.prepared"));
    } catch (error) {
      console.error("Failed to prepare all seat QR rotations:", error);
      toast.error(t("qrRotation.alerts.prepareFailed"));
    }
  });

const discardAllSeatQR = () =>
  run("bulk", async () => {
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
          props.seats
            .filter(seatHasPendingQr)
            .map((seat) => api.post(`/seats/${seat.id}/qr/discard`)),
        ),
      );

      emit("update");
      toast.success(t("qrRotation.alerts.discarded"));
    } catch (error) {
      console.error("Failed to discard all seat QR rotations:", error);
      toast.error(t("qrRotation.alerts.discardFailed"));
    }
  });
</script>
