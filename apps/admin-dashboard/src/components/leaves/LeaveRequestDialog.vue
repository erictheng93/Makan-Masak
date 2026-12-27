<template>
  <AppDialog
    :open="isOpen"
    :title="t('leaves.request.title')"
    form
    persistent
    @close="handleClose"
    @submit="handleSubmit"
  >
    <div class="space-y-4">
      <div>
        <label class="label" for="leave-type">
          {{ t("leaves.request.leaveType") }}
        </label>
        <select
          id="leave-type"
          v-model="formData.leaveTypeId"
          class="w-full"
          required
        >
          <option value="">{{ t("leaves.request.selectLeaveType") }}</option>
          <option v-for="type in leaveTypes" :key="type.id" :value="type.id">
            {{ type.name }} ({{ getTypeBalance(type.id) }})
          </option>
        </select>
      </div>

      <div
        v-for="edge in ['start', 'end'] as const"
        :key="edge"
        class="grid grid-cols-2 gap-3"
      >
        <div>
          <label class="label" :for="`leave-${edge}-date`">
            {{ t(`leaves.request.${edge}Date`) }}
          </label>
          <input
            :id="`leave-${edge}-date`"
            v-model="formData[`${edge}Date`]"
            type="date"
            class="w-full"
            :min="edge === 'end' ? formData.startDate || minDate : minDate"
            required
          />
        </div>
        <div>
          <label class="label" :for="`leave-${edge}-period`">
            {{ t(`leaves.request.${edge}Period`) }}
          </label>
          <select
            :id="`leave-${edge}-period`"
            v-model="formData[`${edge}Period`]"
            class="w-full"
            :disabled="
              !selectedLeaveType?.allowHalfDay ||
              (edge === 'end' && formData.startDate === formData.endDate)
            "
          >
            <option value="full">{{ t("leaves.request.fullDay") }}</option>
            <option value="am">{{ t("leaves.request.morning") }}</option>
            <option value="pm">{{ t("leaves.request.afternoon") }}</option>
          </select>
        </div>
      </div>

      <p v-if="endBeforeStart" role="alert" class="ui-field-error">
        {{ t("leaves.errors.endBeforeStart") }}
      </p>
      <p v-else-if="calculatedDays > 0" class="text-sm">
        {{ t("leaves.request.totalDuration") }}:
        <strong class="tabular-nums">{{ calculatedDays }}</strong>
        {{ t("leaves.balance.days") }}
      </p>

      <div>
        <label class="label" for="leave-reason">
          {{ t("leaves.request.reason") }}
        </label>
        <textarea
          id="leave-reason"
          v-model="formData.reason"
          class="w-full"
          :placeholder="t('leaves.request.reasonPlaceholder')"
          rows="4"
          required
          maxlength="500"
          aria-describedby="leave-reason-hint"
          :aria-invalid="reasonTooShort"
        />
        <div
          id="leave-reason-hint"
          class="mt-1 flex justify-between gap-3 text-xs"
          :class="reasonTooShort ? 'text-ios-red' : 'text-ios-secondary'"
        >
          <span>{{ t("leaves.errors.reasonMinLength") }}</span>
          <span class="tabular-nums">{{ formData.reason.length }} / 500</span>
        </div>
      </div>

      <!-- 證明文件連結（假別要求時） -->
      <div v-if="selectedLeaveType?.requiresDocumentation">
        <label class="label" for="leave-attachment-url">
          {{ t("leaves.request.attachments") }}
        </label>
        <input
          id="leave-attachment-url"
          v-model.trim="formData.attachmentUrl"
          type="url"
          class="w-full"
          inputmode="url"
          placeholder="https://..."
          data-testid="leave-attachment-url"
          aria-describedby="leave-attachment-hint"
          :aria-invalid="attachmentInvalid"
        />
        <p
          id="leave-attachment-hint"
          :class="
            attachmentInvalid
              ? 'ui-field-error'
              : 'mt-1 text-xs text-ios-secondary'
          "
        >
          {{
            attachmentInvalid
              ? t("leaves.errors.attachmentUrlInvalid")
              : t("leaves.request.attachmentUrlHint")
          }}
        </p>
      </div>

      <ul v-if="warnings.length" class="space-y-1 text-sm text-ios-orange">
        <li v-for="warning in warnings" :key="warning" class="flex gap-2">
          <AlertTriangle class="h-5 w-5 shrink-0" aria-hidden="true" />
          {{ warning }}
        </li>
      </ul>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="handleClose">
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        class="btn-primary"
        data-testid="leave-request-submit"
        :disabled="submitting || !isFormValid"
      >
        {{ submitting ? t("common.submitting") : t("leaves.request.submit") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { ref, computed, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { AlertTriangle } from "lucide-vue-next";
import { useI18n } from "@/i18n";
import type { LeaveType } from "@makanmasak/shared-types";

const { t } = useI18n();

// Exactly the fields this dialog reads. Both callers now pass the same
// LeaveType, so this is a Pick of it rather than a structural stand-in: a
// column rename reaches this list through shared-types (#330).
type RequestDialogLeaveType = Pick<
  LeaveType,
  "id" | "name" | "minNoticeDays" | "requiresDocumentation" | "allowHalfDay"
>;

interface RequestDialogLeaveBalance {
  leaveTypeId: number;
  remainingDays: number;
}

interface Props {
  isOpen: boolean;
  leaveTypes: RequestDialogLeaveType[];
  balances: RequestDialogLeaveBalance[];
  preselectedTypeId?: number;
  /** Owned by the caller: true while the request is being saved. */
  submitting?: boolean;
}

export interface LeaveRequestFormData {
  leaveTypeId: number | string;
  startDate: string;
  startPeriod: "full" | "am" | "pm";
  endDate: string;
  endPeriod: "full" | "am" | "pm";
  reason: string;
  // Single http(s) link, matching leave_requests.attachment_url — the column is
  // one TEXT field, not a list, and the API only ever accepted a URL. The
  // dialog used to collect File[] that no caller could send (#343).
  attachmentUrl?: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  close: [];
  submit: [data: LeaveRequestFormData];
}>();

// 表單資料
const formData = ref<LeaveRequestFormData>({
  leaveTypeId: "",
  startDate: "",
  startPeriod: "full",
  endDate: "",
  endPeriod: "full",
  reason: "",
  attachmentUrl: "",
});

// 最小日期（今天）
const minDate = computed(() => {
  return toLocalDateStr(new Date());
});

// 選中的請假類型
const selectedLeaveType = computed(() => {
  return props.leaveTypes.find((t) => t.id === formData.value.leaveTypeId);
});

// 附件連結驗證。與後端 createLeaveRequestSchema 的 httpUrlSchema 對齊：
// 只收 http/https 絕對網址，其他一律擋在前端，避免送出後才吃 400。
const isHttpUrl = (value: string | undefined): boolean => {
  if (!value) return false;
  try {
    const protocol = new URL(value).protocol.toLowerCase();
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};

const endBeforeStart = computed(() => {
  const { startDate, endDate } = formData.value;
  return !!startDate && !!endDate && endDate < startDate;
});

// 計算天數（簡化版，實際應考慮工作日、假日等）
const calculatedDays = computed(() => {
  const { startDate, endDate, startPeriod, endPeriod } = formData.value;
  if (!startDate || !endDate || endBeforeStart.value) return 0;
  let days =
    Math.ceil(
      (new Date(endDate).getTime() - new Date(startDate).getTime()) /
        86_400_000,
    ) + 1;
  if (startPeriod !== "full") days -= 0.5;
  if (endPeriod !== "full") days -= 0.5;
  return days;
});

const reasonTooShort = computed(() => {
  const length = formData.value.reason.trim().length;
  return length > 0 && length < 10;
});

const attachmentInvalid = computed(
  () =>
    !!formData.value.attachmentUrl && !isHttpUrl(formData.value.attachmentUrl),
);

// 表單驗證
const isFormValid = computed(() => {
  return (
    formData.value.leaveTypeId &&
    formData.value.startDate &&
    formData.value.endDate &&
    formData.value.reason.trim().length >= 10 &&
    calculatedDays.value > 0 &&
    (!selectedLeaveType.value?.requiresDocumentation ||
      isHttpUrl(formData.value.attachmentUrl))
  );
});

// 獲取某個請假類型的剩餘天數
const getTypeBalance = (typeId: number): string => {
  const balance = props.balances.find((b) => b.leaveTypeId === typeId);
  // No quota is not a quota of zero: the request goes through for approval.
  return balance
    ? `${t("leaves.balance.remaining")}: ${balance.remainingDays} ${t("leaves.balance.days")}`
    : t("leaves.balance.notSet");
};

// 餘額與提前申請天數的提醒（不擋送出）
const warnings = computed(() => {
  const type = selectedLeaveType.value;
  const list: string[] = [];
  if (!type || !calculatedDays.value) return list;

  const balance = props.balances.find((b) => b.leaveTypeId === type.id);
  if (balance && calculatedDays.value > balance.remainingDays) {
    list.push(
      t("leaves.warnings.insufficientBalance", {
        remaining: balance.remainingDays,
        requested: calculatedDays.value,
      }),
    );
  }

  if (type.minNoticeDays) {
    const noticeDays = Math.ceil(
      (new Date(formData.value.startDate).getTime() - Date.now()) / 86_400_000,
    );
    if (noticeDays < type.minNoticeDays) {
      list.push(
        t("leaves.warnings.noticeRequired", {
          required: type.minNoticeDays,
          actual: noticeDays,
        }),
      );
    }
  }
  return list;
});

// 處理提交：按鈕在表單不完整時停用，Enter 鍵仍會送出表單，所以這裡再擋一次
const handleSubmit = () => {
  if (props.submitting || !isFormValid.value) return;
  emit("submit", {
    ...formData.value,
    leaveTypeId: Number(formData.value.leaveTypeId),
    // "" would fail the API's z.url(); send nothing instead.
    attachmentUrl: formData.value.attachmentUrl || undefined,
  });
};

// 處理關閉
const handleClose = () => {
  if (!props.submitting) {
    emit("close");
    resetForm();
  }
};

// 重置表單
const resetForm = () => {
  formData.value = {
    leaveTypeId: "",
    startDate: "",
    startPeriod: "full",
    endDate: "",
    endPeriod: "full",
    reason: "",
    attachmentUrl: "",
  };
};

// 監聽預選類型
watch(
  () => props.preselectedTypeId,
  (newVal) => {
    if (newVal) {
      formData.value.leaveTypeId = newVal;
    }
  },
  { immediate: true },
);

// 監聽對話框開啟
watch(
  () => props.isOpen,
  (newVal) => {
    if (!newVal) {
      resetForm();
    }
  },
);
</script>
