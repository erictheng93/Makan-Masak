<template>
  <div class="p-4">
    <div
      class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
    >
      <div class="min-w-0 space-y-1">
        <p class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-semibold">{{ employeeName }}</span>
          <span class="badge">
            {{ request.leaveType?.name || t("leaves.balance.unknownType") }}
          </span>
        </p>
        <p class="text-sm">
          {{ formatDateRange(request.startDate, request.endDate) }} ·
          {{ request.totalDays }} {{ t("leaves.balance.days") }}
        </p>

        <p
          v-if="balance"
          class="text-xs"
          :class="
            balance.remainingDays >= request.totalDays
              ? 'text-ios-secondary'
              : 'text-ios-red'
          "
        >
          {{ t("leaves.balance.remaining") }}: {{ balance.remainingDays }}
          {{ t("leaves.balance.days") }}
        </p>
        <p
          v-else
          data-testid="leave-quota-not-set"
          class="text-xs text-ios-orange"
        >
          {{ t("leaves.balance.notSet") }}
        </p>

        <p
          v-if="conflictLevel === 'understaffed'"
          class="flex items-center gap-1 text-xs text-ios-red"
        >
          <AlertTriangle class="h-4 w-4" aria-hidden="true" />
          {{ t("leaves.card.understaffed") }}
        </p>
        <p
          v-else-if="conflictLevel === 'has_colleagues'"
          class="flex items-center gap-1 text-xs text-ios-orange"
        >
          <AlertTriangle class="h-4 w-4" aria-hidden="true" />
          {{ t("leaves.card.colleagues", { count: sameDayColleagues.length }) }}
        </p>
        <p
          v-else-if="!hasUnrosteredDay"
          class="flex items-center gap-1 text-xs text-ios-secondary"
        >
          <Check class="h-4 w-4" aria-hidden="true" />
          {{ t("leaves.card.staffingOk") }}
        </p>
      </div>

      <div class="flex shrink-0 flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="leave-expand-toggle"
          class="btn-ghost btn-sm"
          :aria-expanded="isExpanded"
          @click="isExpanded = !isExpanded"
        >
          {{ t("common.viewDetails") }}
          <ChevronDown
            class="h-4 w-4 transition-transform duration-200"
            :class="isExpanded && 'rotate-180'"
            aria-hidden="true"
          />
        </button>
        <template v-if="!showRejectInput">
          <button
            type="button"
            class="btn-secondary btn-sm text-ios-red"
            :disabled="busy"
            data-testid="leave-reject-open"
            @click="showRejectInput = true"
          >
            {{ t("leaves.card.reject") }}
          </button>
          <button
            type="button"
            class="btn-primary btn-sm"
            :disabled="busy"
            data-testid="leave-approve"
            @click="emit('approve', request.id)"
          >
            {{ busy ? t("common.processing") : t("leaves.card.approve") }}
          </button>
        </template>
      </div>
    </div>

    <form v-if="showRejectInput" class="mt-3" @submit.prevent="handleReject">
      <label class="label" :for="`leave-reject-${request.id}`">
        {{ t("leaves.card.rejectReason") }}
      </label>
      <input
        :id="`leave-reject-${request.id}`"
        v-model="rejectReason"
        v-focus
        type="text"
        data-testid="leave-reject-reason"
        class="w-full"
        @keydown.esc="closeReject"
      />
      <div class="mt-2 flex justify-end gap-2">
        <button type="button" class="btn-ghost btn-sm" @click="closeReject">
          {{ t("common.cancel") }}
        </button>
        <button
          type="button"
          class="btn-danger btn-sm"
          :disabled="busy || !rejectReason.trim()"
          data-testid="leave-reject-confirm"
          @click="handleReject"
        >
          {{ busy ? t("common.processing") : t("leaves.card.confirmReject") }}
        </button>
      </div>
    </form>

    <div v-if="isExpanded" class="mt-4 space-y-3">
      <div>
        <p class="mb-2 text-xs text-ios-secondary">
          {{ t("leaves.card.roster") }}
        </p>
        <LeaveTimelineStrip
          :center-date="request.startDate"
          :leave-requests="teamLeaves"
          :current-request-id="request.id"
          :schedule-count="scheduleCount"
          :staffing-threshold="staffingThreshold"
        />
      </div>

      <div v-if="sameDayColleagues.length > 0">
        <p class="text-xs text-ios-secondary">{{ t("leaves.card.sameDay") }}</p>
        <p class="text-sm">
          {{
            sameDayColleagues
              .map(
                (c) => c.employee?.fullName || t("leaves.card.unknownEmployee"),
              )
              .join(", ")
          }}
        </p>
      </div>

      <div v-if="request.reason">
        <p class="text-xs text-ios-secondary">
          {{ t("leaves.request.reason") }}
        </p>
        <p class="text-sm [overflow-wrap:anywhere]">{{ request.reason }}</p>
      </div>

      <!-- Without this row an approver cannot see the proof document (#343). -->
      <div v-if="attachmentHref">
        <p class="mb-1 text-xs text-ios-secondary">
          {{ t("leaves.card.attachment") }}
        </p>
        <a
          :href="attachmentHref"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="leave-attachment-link"
          class="btn-secondary btn-sm"
        >
          <Paperclip class="h-4 w-4" aria-hidden="true" />
          {{ attachmentLabel }}
        </a>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { AlertTriangle, Check, ChevronDown, Paperclip } from "@lucide/vue";
import { useDateFormatter } from "@/composables/useDateFormatter";
import LeaveTimelineStrip from "./LeaveTimelineStrip.vue";
import { useI18n } from "@/i18n";
import { useLeaveConflict } from "@/composables/useLeaveConflict";
import { safeExternalHref } from "@/utils/safeExternalHref";
import type { LeaveRequest, LeaveBalance } from "@/services/leavesService";

const { t } = useI18n();
const { formatDateRange } = useDateFormatter();
const vFocus = { mounted: (el: HTMLElement) => el.focus() };

interface Props {
  request: LeaveRequest;
  balance: LeaveBalance | null;
  teamLeaves: LeaveRequest[];
  scheduleCount?: Record<string, number>;
  staffingThreshold?: number;
  /** The decision is being saved. */
  busy?: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  approve: [requestId: number];
  reject: [requestId: number, reason?: string];
}>();

const isExpanded = ref(false);
const showRejectInput = ref(false);
const rejectReason = ref("");
const employeeName = computed(
  () => props.request.employee?.fullName || t("leaves.card.unknownEmployee"),
);

// The URL is employee-supplied, so it goes through safeExternalHref before it
// reaches an href — javascript:/data: never becomes a link. Any http(s) host is
// allowed here, because the document lives on whatever drive the employee uses.
const attachmentHref = computed(() =>
  safeExternalHref(props.request.attachmentUrl, { allowAnyHttpHost: true }),
);

const attachmentLabel = computed(() => {
  if (!attachmentHref.value) return "";
  try {
    return new URL(attachmentHref.value).hostname;
  } catch {
    return attachmentHref.value;
  }
});

const { sameDayColleagues, hasUnrosteredDay, urgencyLevel } = useLeaveConflict(
  computed(() => props.request),
  computed(() => props.teamLeaves),
  computed(() => props.scheduleCount),
  computed(() => props.staffingThreshold),
);

const conflictLevel = urgencyLevel;

const closeReject = () => {
  showRejectInput.value = false;
  rejectReason.value = "";
};

// The typed reason stays until the request leaves the queue.
const handleReject = () => {
  const reason = rejectReason.value.trim();
  if (reason && !props.busy) emit("reject", props.request.id, reason);
};
</script>
