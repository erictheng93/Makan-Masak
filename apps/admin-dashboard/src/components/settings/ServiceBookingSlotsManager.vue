<template>
  <section class="ui-panel" data-testid="service-booking-slots-manager">
    <div class="flex items-start justify-between gap-3 p-4 sm:px-6 sm:pt-6">
      <div>
        <h2 class="text-base font-semibold">
          {{ t("settings.bookingSlots.title") }}
        </h2>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t("settings.bookingSlots.subtitle") }}
        </p>
      </div>
      <button
        type="button"
        class="btn-ghost btn-sm shrink-0"
        :disabled="isLoading"
        @click="loadData"
      >
        {{ t("settings.markets.refresh") }}
      </button>
    </div>

    <div class="space-y-4 px-4 pb-4 sm:px-6 sm:pb-6">
      <p v-if="!restaurantId" class="text-sm text-ios-orange">
        {{ t("settings.serviceItems.selectRestaurant") }}
      </p>
      <p
        v-else-if="bookableServices.length === 0 && !isLoading"
        class="text-sm text-ios-orange"
      >
        {{ t("settings.bookingSlots.noServices") }}
      </p>

      <template v-if="restaurantId">
        <form class="space-y-4" @submit.prevent="createSlot">
          <div class="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div class="col-span-2 sm:col-span-3">
              <label class="label" for="slot-service">
                {{ t("settings.bookingSlots.service") }}
              </label>
              <select
                id="slot-service"
                v-model.number="form.serviceItemId"
                data-testid="slot-service-select"
                required
                class="w-full"
              >
                <option :value="0" disabled>
                  {{ t("settings.bookingSlots.selectService") }}
                </option>
                <option
                  v-for="service in bookableServices"
                  :key="service.id"
                  :value="service.id"
                >
                  {{ service.name }}
                </option>
              </select>
            </div>
            <div>
              <label class="label" for="slot-date">
                {{ t("settings.bookingSlots.date") }}
              </label>
              <input
                id="slot-date"
                v-model="form.date"
                data-testid="slot-date-input"
                type="date"
                required
                class="w-full"
              />
            </div>
            <div>
              <label class="label" for="slot-time">
                {{ t("settings.bookingSlots.time") }}
              </label>
              <input
                id="slot-time"
                v-model="form.timeSlot"
                data-testid="slot-time-input"
                type="time"
                required
                class="w-full"
              />
            </div>
            <div>
              <label class="label" for="slot-capacity">
                {{ t("settings.bookingSlots.capacity") }}
              </label>
              <input
                id="slot-capacity"
                v-model.number="form.maxCapacity"
                data-testid="slot-capacity-input"
                type="number"
                min="1"
                max="1000"
                required
                class="w-full"
              />
            </div>
          </div>
          <SettingSwitch
            v-model="form.isAvailable"
            :label="t('settings.bookingSlots.open')"
          />
          <button
            type="submit"
            data-testid="slot-create-submit"
            class="btn-primary"
            :disabled="isSaving || !canSubmitSingle"
          >
            {{ t("settings.bookingSlots.save") }}
          </button>
        </form>

        <section class="border-t border-ios-separator pt-4">
          <h3 class="text-base font-semibold">
            {{ t("settings.bookingSlots.batchTitle") }}
          </h3>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("settings.bookingSlots.batchHint") }}
          </p>
          <div class="mt-3 grid grid-cols-2 gap-4">
            <div>
              <label class="label" for="slot-start">
                {{ t("settings.bookingSlots.startDate") }}
              </label>
              <input
                id="slot-start"
                v-model="batch.startDate"
                data-testid="slot-batch-start"
                type="date"
                class="w-full"
              />
            </div>
            <div>
              <label class="label" for="slot-end">
                {{ t("settings.bookingSlots.endDate") }}
              </label>
              <input
                id="slot-end"
                v-model="batch.endDate"
                data-testid="slot-batch-end"
                type="date"
                class="w-full"
              />
            </div>
            <div class="col-span-2">
              <label class="label" for="slot-times">
                {{ t("settings.bookingSlots.times") }}
              </label>
              <input
                id="slot-times"
                v-model="batch.timeSlotsText"
                data-testid="slot-batch-times"
                type="text"
                placeholder="10:00, 11:00, 14:30"
                class="w-full"
              />
            </div>
          </div>
          <button
            type="button"
            data-testid="slot-batch-submit"
            class="btn-secondary mt-4"
            :disabled="isSaving || !canSubmitBatch"
            @click="batchCreateSlots"
          >
            {{ t("settings.bookingSlots.batchTitle") }}
          </button>
        </section>

        <p v-if="errorMessage" class="text-sm text-ios-red" role="alert">
          {{ errorMessage }}
        </p>
        <p v-if="successMessage" class="text-sm text-ios-green" role="status">
          {{ successMessage }}
        </p>

        <section class="border-t border-ios-separator pt-4">
          <label class="label" for="slot-filter">
            {{ t("settings.bookingSlots.filterDate") }}
          </label>
          <input
            id="slot-filter"
            v-model="filters.date"
            data-testid="slot-filter-date"
            type="date"
            @change="loadSlots"
          />

          <p v-if="slots.length === 0" class="mt-3 text-sm text-ios-secondary">
            {{ t("settings.bookingSlots.empty") }}
          </p>
          <ul v-else class="mt-2 divide-y divide-ios-separator">
            <li
              v-for="slot in slots"
              :key="slot.id"
              data-testid="service-booking-slot-row"
              class="flex items-center justify-between gap-3 py-3"
            >
              <div class="min-w-0 text-sm">
                <p class="font-medium">{{ serviceName(slot.serviceItemId) }}</p>
                <p class="tabular-nums text-ios-secondary">
                  {{ slot.date }} {{ slot.timeSlot }} ·
                  {{
                    t("settings.bookingSlots.booked", {
                      booked: slot.currentBookings,
                      capacity: slot.maxCapacity,
                    })
                  }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span
                  class="badge"
                  :class="{ 'badge-success': slot.isAvailable }"
                >
                  {{
                    slot.isAvailable
                      ? t("settings.bookingSlots.available")
                      : t("settings.bookingSlots.blocked")
                  }}
                </span>
                <button
                  type="button"
                  :data-testid="`slot-block-${slot.id}`"
                  class="btn-ghost btn-sm text-ios-red"
                  :disabled="isSaving || !slot.isAvailable"
                  @click="blockSlot(slot)"
                >
                  {{ t("settings.bookingSlots.block") }}
                </button>
              </div>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { computed, onMounted, reactive, ref, watch } from "vue";
import SettingSwitch from "@/components/settings/SettingSwitch.vue";
import { useRowWrites } from "@/composables/useRowWrites";
import { useI18n } from "@/i18n";
import type { RestaurantServiceItem } from "@makanmasak/shared-types";
import { restaurantServiceItemsService } from "@/services/restaurantServiceItemsService";
import {
  serviceBookingsService,
  type ServiceBookingSlot,
} from "@/services/serviceBookingsService";

const props = defineProps<{
  restaurantId?: string | null;
}>();

const { t } = useI18n();
const services = ref<RestaurantServiceItem[]>([]);
const slots = ref<ServiceBookingSlot[]>([]);
const isLoading = ref(false);
const isSaving = ref(false);
const rows = useRowWrites<string>();
const errorMessage = ref("");
const successMessage = ref("");

const today = toLocalDateStr(new Date());

const form = reactive({
  serviceItemId: 0,
  date: today,
  timeSlot: "10:00",
  maxCapacity: 1,
  isAvailable: true,
});

const batch = reactive({
  startDate: today,
  endDate: today,
  timeSlotsText: "10:00, 11:00, 14:00",
});

const filters = reactive({
  date: today,
});

const bookableServices = computed(() =>
  services.value.filter((service) => service.requiresBooking),
);

const canSubmitSingle = computed(
  () =>
    Boolean(props.restaurantId) &&
    form.serviceItemId > 0 &&
    Boolean(form.date) &&
    Boolean(form.timeSlot) &&
    form.maxCapacity > 0,
);

const batchTimeSlots = computed(() =>
  batch.timeSlotsText
    .split(",")
    .map((slot) => slot.trim())
    .filter(Boolean),
);

const canSubmitBatch = computed(
  () =>
    canSubmitSingle.value &&
    Boolean(batch.startDate) &&
    Boolean(batch.endDate) &&
    batchTimeSlots.value.length > 0,
);

watch(
  () => props.restaurantId,
  () => {
    void loadData();
  },
);

onMounted(() => {
  void loadData();
});

defineExpose({ loadData });

async function loadData() {
  if (!props.restaurantId) return;
  isLoading.value = true;
  errorMessage.value = "";
  try {
    services.value = await restaurantServiceItemsService.list(
      props.restaurantId,
    );
    // The chosen item may be new to the list, or gone from it.
    if (!bookableServices.value.some((s) => s.id === form.serviceItemId)) {
      form.serviceItemId = bookableServices.value[0]?.id ?? 0;
    }
    await loadSlots();
  } catch (error) {
    console.error("Load service booking slots failed:", error);
    errorMessage.value = t("settings.bookingSlots.loadFailed");
  } finally {
    isLoading.value = false;
  }
}

async function loadSlots() {
  if (!props.restaurantId) return;
  const restaurantId = props.restaurantId;
  slots.value = await rows.read(() =>
    serviceBookingsService.listSlots({
      restaurantId,
      date: filters.date || undefined,
    }),
  );
}

async function createSlot() {
  if (!props.restaurantId || !canSubmitSingle.value) return;
  await runSaving(async () => {
    const slot = await serviceBookingsService.createSlot({
      restaurantId: props.restaurantId as string,
      serviceItemId: form.serviceItemId,
      date: form.date,
      timeSlot: form.timeSlot,
      maxCapacity: form.maxCapacity,
      isAvailable: form.isAvailable,
    });
    filters.date = slot.date;
    successMessage.value = t("settings.bookingSlots.saved");
    await loadSlots();
  });
}

async function batchCreateSlots() {
  if (!props.restaurantId || !canSubmitBatch.value) return;
  await runSaving(async () => {
    const result = await serviceBookingsService.batchCreateSlots({
      restaurantId: props.restaurantId as string,
      serviceItemId: form.serviceItemId,
      startDate: batch.startDate,
      endDate: batch.endDate,
      timeSlots: batchTimeSlots.value,
      maxCapacity: form.maxCapacity,
      isAvailable: form.isAvailable,
    });
    filters.date = batch.startDate;
    successMessage.value = t("settings.bookingSlots.created", {
      count: result.created,
    });
    await loadSlots();
  });
}

async function blockSlot(slot: ServiceBookingSlot) {
  const restaurantId = props.restaurantId;
  if (!restaurantId) return;
  await rows.run(slot.id, async () => {
    const find = () => slots.value.find((row) => row.id === slot.id);
    const previous = slot.isAvailable;
    const row = find();
    if (row) row.isAvailable = 0;
    errorMessage.value = "";
    successMessage.value = "";
    try {
      await rows.track(() =>
        serviceBookingsService.blockSlot({
          restaurantId,
          serviceItemId: slot.serviceItemId,
          date: slot.date,
          timeSlot: slot.timeSlot,
          blockReason: "Admin blocked",
        }),
      );
    } catch (error) {
      console.error("Block service booking slot failed:", error);
      const current = find();
      if (current?.isAvailable === 0) current.isAvailable = previous;
      errorMessage.value = t("settings.bookingSlots.saveFailed");
      return;
    }
    successMessage.value = t("settings.bookingSlots.blockedDone");
    // The block is saved; a failed refresh must not say otherwise.
    void loadSlots().catch((error) =>
      console.error("Refresh service booking slots failed:", error),
    );
  });
}

async function runSaving(action: () => Promise<void>) {
  isSaving.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  try {
    await action();
  } catch (error) {
    console.error("Save service booking slot failed:", error);
    errorMessage.value = t("settings.bookingSlots.saveFailed");
  } finally {
    isSaving.value = false;
  }
}

function serviceName(serviceItemId: number): string {
  return (
    services.value.find((service) => service.id === serviceItemId)?.name ??
    t("settings.bookingSlots.serviceNumber", { id: serviceItemId })
  );
}
</script>
