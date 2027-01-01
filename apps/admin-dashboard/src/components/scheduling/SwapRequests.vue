<template>
  <div
    v-if="loading"
    class="ui-panel space-y-3 p-4"
    role="status"
    :aria-label="t('swapRequests.loading')"
  >
    <div v-for="n in 4" :key="n" class="ui-skeleton h-12" />
  </div>

  <section v-else class="ui-panel">
    <div class="ui-toolbar p-4">
      <div class="ui-tabs">
        <button
          v-for="value in STATUSES"
          :key="value"
          type="button"
          :aria-pressed="selectedStatus === value"
          @click="selectedStatus = value"
        >
          {{
            value === "all"
              ? t("swapRequests.filterAll")
              : getStatusLabel(value)
          }}
          <span v-if="count(value)" class="tabular-nums">
            {{ count(value) }}
          </span>
        </button>
      </div>
    </div>

    <div
      v-if="!filteredRequests.length"
      class="ui-empty-state border-t border-ios-separator"
    >
      <ArrowPathIcon aria-hidden="true" />
      <h2>
        {{
          selectedStatus === "all"
            ? t("swapRequests.noRequests")
            : t("swapRequests.noRequestsWithStatus", {
                status: getStatusLabel(selectedStatus),
              })
        }}
      </h2>
      <p>
        {{
          selectedStatus === "all"
            ? t("swapRequests.noRequestsHint")
            : t("swapRequests.switchFilterHint")
        }}
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-ios-separator border-t border-ios-separator"
    >
      <li
        v-for="request in filteredRequests"
        :key="request.id"
        class="space-y-2 p-4 text-sm"
      >
        <p class="flex flex-wrap items-center gap-2">
          <span class="font-semibold">
            {{ request.requesterName || request.requesterEmployeeName }}
          </span>
          <span :class="STATUS_BADGE[request.status] ?? 'badge'">
            {{ getStatusLabel(request.status) }}
          </span>
          <span class="text-xs text-ios-secondary">
            {{ formatDateTime(request.createdAt) }}
          </span>
        </p>
        <dl class="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <div>
            <dt class="text-xs text-ios-secondary">
              {{ t("swapRequests.form.originalShift") }}
            </dt>
            <dd class="tabular-nums">
              {{
                shift(
                  request.originalShiftDate,
                  request.originalStartTime,
                  request.originalEndTime,
                )
              }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-ios-secondary">
              {{ t("swapRequests.form.targetShift") }}
              <template
                v-if="request.targetEmployeeName || request.acceptedByName"
              >
                ·
                {{ request.targetEmployeeName || request.acceptedByName }}
              </template>
            </dt>
            <dd class="tabular-nums">
              {{
                shift(
                  request.targetShiftDate,
                  request.targetStartTime,
                  request.targetEndTime,
                )
              }}
            </dd>
          </div>
        </dl>
        <p v-if="request.reason" class="text-ios-secondary">
          {{ t("swapRequests.form.reason") }}: {{ request.reason }}
        </p>
        <p
          v-if="request.status !== 'pending' && request.responseNote"
          class="text-ios-secondary"
        >
          {{ t("swapRequests.responseNote") }}: {{ request.responseNote }}
        </p>
        <div v-if="isOpen(request.status)" class="flex gap-2">
          <button
            type="button"
            class="btn-primary btn-sm"
            :disabled="isBusy?.(request.id)"
            @click="emit('approve', request)"
          >
            {{
              isBusy?.(request.id)
                ? t("common.processing")
                : t("swapRequests.approve")
            }}
          </button>
          <button
            type="button"
            class="btn-ghost btn-sm text-ios-red"
            :disabled="isBusy?.(request.id)"
            @click="emit('reject', request)"
          >
            {{ t("swapRequests.reject") }}
          </button>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import type { SwapRequest } from "@/types/scheduling";

const { t } = useI18n();
const { formatDateTime } = useDateFormatter();
import { ArrowPathIcon } from "@heroicons/vue/24/outline";

interface Props {
  requests: SwapRequest[];
  loading?: boolean;
  /** Whether this request's approval is being saved. */
  isBusy?: (requestId: SwapRequest["id"]) => boolean;
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
});

const emit = defineEmits<{
  approve: [request: SwapRequest];
  reject: [request: SwapRequest];
}>();

// State
const selectedStatus = ref<string>("all");

const STATUSES = ["all", "pending", "approved", "rejected"];
const STATUS_BADGE: Record<string, string> = {
  pending: "badge badge-warning",
  accepted: "badge badge-warning",
  approved: "badge badge-success",
  rejected: "badge badge-danger",
};

// Computed
/** An accepted request still waits for the manager, so it counts as pending. */
const isOpen = (status: string) =>
  status === "pending" || status === "accepted";
const matching = (status: string) =>
  status === "all"
    ? props.requests
    : props.requests.filter((r) =>
        status === "pending" ? isOpen(r.status) : r.status === status,
      );
const filteredRequests = computed(() => matching(selectedStatus.value));
const count = (status: string): number => matching(status).length;

// Label Methods
const getStatusLabel = (status: string): string => {
  const key = `swapRequests.status.${status}`;
  const translated = t(key);
  return translated !== key ? translated : status;
};

const formatShiftDate = (dateString: string): string => {
  const date = new Date(dateString);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const dayNames = [
    t("weekdays.mini.sunday"),
    t("weekdays.mini.monday"),
    t("weekdays.mini.tuesday"),
    t("weekdays.mini.wednesday"),
    t("weekdays.mini.thursday"),
    t("weekdays.mini.friday"),
    t("weekdays.mini.saturday"),
  ];
  const weekday = dayNames[date.getDay()];
  return `${month}/${day} (${weekday})`;
};

const shift = (date?: string, start?: string, end?: string) =>
  date ? `${formatShiftDate(date)} ${start ?? ""}–${end ?? ""}` : "—";
</script>
