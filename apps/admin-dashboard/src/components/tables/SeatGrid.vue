<template>
  <div>
    <div v-if="!seats.length" class="ui-empty-state">
      <Squares2X2Icon aria-hidden="true" />
      <h3>{{ t("seatGrid.noSeats") }}</h3>
      <p>{{ t("seatGrid.noSeatsHint") }}</p>
    </div>

    <template v-else>
      <p class="px-4 pb-3 text-xs text-ios-secondary">
        {{ t("seatGrid.availableSeats") }} {{ stats.available }} ·
        {{ t("seatGrid.occupied") }} {{ stats.occupied }} ·
        {{ t("seatGrid.unavailable") }} {{ stats.inactive }}
      </p>
      <div
        class="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 p-4 pt-0"
      >
        <button
          v-for="seat in seats"
          :key="seat.id"
          type="button"
          class="flex min-w-0 flex-col items-center gap-1 rounded-xl p-3 text-center"
          :class="
            seat.isActive && seat.isOccupied
              ? 'bg-ios-orange-soft'
              : 'bg-ios-bg'
          "
          @click="emit('seatClick', seat)"
        >
          <span class="max-w-full font-semibold [overflow-wrap:anywhere]">
            {{ seat.seatNumber }}
          </span>
          <span v-if="seat.seatName" class="text-xs text-ios-secondary">
            {{ seat.seatName }}
          </span>
          <span v-if="!seat.isActive" class="badge">
            {{ t("seatGrid.unavailable") }}
          </span>
          <span v-else-if="seat.isOccupied" class="badge badge-info">
            {{ t("seatGrid.occupied") }}
          </span>
        </button>
      </div>
    </template>
  </div>
</template>

<script lang="ts">
export interface Seat {
  id: number;
  seatNumber: string;
  seatName?: string;
  isOccupied: boolean;
  isActive: boolean;
}
</script>

<script setup lang="ts" generic="T extends Seat">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { Squares2X2Icon } from "@heroicons/vue/24/outline";

const { t } = useI18n();

const props = defineProps<{ seats: T[] }>();
const emit = defineEmits<{ seatClick: [seat: T] }>();

const stats = computed(() => ({
  available: props.seats.filter((s) => s.isActive && !s.isOccupied).length,
  occupied: props.seats.filter((s) => s.isActive && s.isOccupied).length,
  inactive: props.seats.filter((s) => !s.isActive).length,
}));
</script>
