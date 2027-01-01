<template>
  <div class="space-y-5">
    <form
      v-if="isEditingFeedback"
      class="space-y-4"
      @submit.prevent="handleSaveFeedback"
    >
      <div>
        <label class="label" for="feedback-edit-subject">{{
          t("feedback.subjectLabel")
        }}</label>
        <input
          id="feedback-edit-subject"
          v-model="editForm.subject"
          type="text"
          maxlength="200"
          class="w-full"
        />
      </div>
      <div class="grid gap-4 sm:grid-cols-3">
        <div v-for="field in EDIT_SELECTS" :key="field.key">
          <label class="label" :for="`feedback-edit-${field.key}`">{{
            t(field.label)
          }}</label>
          <select
            :id="`feedback-edit-${field.key}`"
            v-model="editForm[field.key]"
            class="w-full"
          >
            <option v-for="value in field.values" :key="value" :value="value">
              {{ t(`feedback.${field.messages}.${value}`) }}
            </option>
          </select>
        </div>
      </div>
      <div>
        <label class="label" for="feedback-edit-description">{{
          t("feedback.descriptionLabel")
        }}</label>
        <textarea
          id="feedback-edit-description"
          v-model="editForm.description"
          rows="4"
          maxlength="5000"
          class="w-full resize-none"
        />
      </div>
      <div class="flex justify-end gap-2">
        <button
          type="button"
          class="btn-secondary"
          :disabled="isPending('ticket')"
          @click="cancelFeedbackEdit"
        >
          {{ t("feedback.cancelEdit") }}
        </button>
        <button
          type="submit"
          class="btn-primary"
          :disabled="!isEditFormValid || isPending('ticket')"
        >
          {{
            isPending("ticket") ? t("common.saving") : t("feedback.saveEdit")
          }}
        </button>
      </div>
    </form>

    <div v-else class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <span :class="statusBadge(feedback.status)">
          {{ t(`feedback.statuses.${feedback.status}`) }}
        </span>
        <span :class="priorityBadge(feedback.priority)">
          {{ t(`feedback.priorities.${feedback.priority}`) }}
        </span>
        <span class="text-xs text-ios-secondary">
          {{ t(`feedback.categories.${feedback.category}`) }} ·
          {{ t(`feedback.modules.${feedback.relatedModule}`) }}
        </span>
      </div>
      <p class="whitespace-pre-wrap break-words text-sm leading-relaxed">
        {{ feedback.description }}
      </p>
      <p class="text-xs text-ios-secondary">
        <template v-if="feedback.restaurant">
          {{ feedback.restaurant.name }} ·
        </template>
        <template v-if="feedback.user">
          {{ feedback.user.fullName || feedback.user.username }} ·
        </template>
        {{ formatDateTime(feedback.createdAt) }}
        <template v-if="feedback.resolvedAt">
          · {{ t("feedback.resolvedAt") }}
          {{ formatDateTime(feedback.resolvedAt) }}
        </template>
      </p>

      <div
        v-if="safeAttachmentUrls.length"
        data-testid="feedback-attachments"
        class="flex flex-wrap gap-x-4 gap-y-2"
      >
        <a
          v-for="(url, i) in safeAttachmentUrls"
          :key="i"
          :href="url"
          target="_blank"
          rel="noopener noreferrer"
          class="ui-link inline-flex min-h-11 items-center gap-1.5"
        >
          <Paperclip class="h-4 w-4" aria-hidden="true" />
          {{ t("feedback.attachment") }} {{ i + 1 }}
        </a>
      </div>

      <div v-if="isAdmin || canEditFeedback" class="ui-toolbar">
        <select
          v-if="isAdmin"
          :value="feedback.status"
          :disabled="statusBusy"
          :aria-label="t('feedback.allStatuses')"
          @change="handleStatusChange"
        >
          <option v-for="status in STATUSES" :key="status" :value="status">
            {{ t(`feedback.statuses.${status}`) }}
          </option>
        </select>
        <template v-if="canEditFeedback">
          <button
            type="button"
            class="btn-ghost btn-icon ms-auto"
            :title="t('feedback.editFeedback')"
            :aria-label="t('feedback.editFeedback')"
            @click="startFeedbackEdit"
          >
            <Pencil class="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="btn-ghost btn-icon text-ios-red"
            :title="t('feedback.deleteFeedback')"
            :aria-label="t('feedback.deleteFeedback')"
            :disabled="isPending('ticket')"
            @click="handleDeleteFeedback"
          >
            <Trash2 class="h-4 w-4" aria-hidden="true" />
          </button>
        </template>
      </div>
    </div>

    <div
      v-if="loading"
      data-testid="feedback-thread-loading"
      class="space-y-3 border-t border-ios-separator pt-4"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
    </div>
    <section v-else class="border-t border-ios-separator pt-4">
      <h3 class="text-sm font-semibold">
        {{ t("feedback.replies") }}
        <span class="font-normal text-ios-secondary">
          ({{ visibleResponses.length }})
        </span>
      </h3>

      <ul v-if="visibleResponses.length" class="divide-y divide-ios-separator">
        <li
          v-for="response in visibleResponses"
          :key="response.id"
          class="py-3"
        >
          <div class="flex items-center gap-2">
            <p class="min-w-0 flex-1 text-xs text-ios-secondary">
              <span class="font-semibold text-ios-text">
                {{ response.user?.fullName || response.user?.username || "—" }}
              </span>
              · {{ formatDateTime(response.createdAt) }}
            </p>
            <span v-if="response.isInternal" class="badge badge-warning">
              {{ t("feedback.internalNote") }}
            </span>
            <template v-if="canEditResponse(response)">
              <button
                v-if="editingResponseId !== response.id"
                type="button"
                class="btn-ghost btn-icon"
                :title="t('feedback.editReply')"
                :aria-label="t('feedback.editReply')"
                @click="startEdit(response)"
              >
                <Pencil class="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="btn-ghost btn-icon"
                :title="t('feedback.deleteReply')"
                :aria-label="t('feedback.deleteReply')"
                :disabled="isPending(`reply-${response.id}`)"
                @click="handleDeleteResponse(response.id)"
              >
                <Trash2 class="h-4 w-4" aria-hidden="true" />
              </button>
            </template>
          </div>

          <template v-if="editingResponseId === response.id">
            <textarea
              v-model="editingMessage"
              rows="3"
              maxlength="2000"
              class="w-full resize-none"
              :aria-label="t('feedback.editReply')"
            />
            <div class="mt-2 flex justify-end gap-2">
              <button
                type="button"
                class="btn-secondary btn-sm"
                :disabled="isPending(`reply-${response.id}`)"
                @click="cancelEdit"
              >
                {{ t("feedback.cancelEdit") }}
              </button>
              <button
                type="button"
                :disabled="
                  !editingMessage.trim() ||
                  editingMessage === response.message ||
                  isPending(`reply-${response.id}`)
                "
                class="btn-primary btn-sm"
                @click="handleUpdateResponse(response.id)"
              >
                {{
                  isPending(`reply-${response.id}`)
                    ? t("common.saving")
                    : t("feedback.saveEdit")
                }}
              </button>
            </div>
          </template>
          <p
            v-else
            class="whitespace-pre-wrap break-words text-sm leading-relaxed"
          >
            {{ response.message }}
          </p>
        </li>
      </ul>
      <p v-else class="py-3 text-sm text-ios-secondary">
        {{ t("feedback.noReplies") }}
      </p>

      <div class="space-y-3">
        <textarea
          v-model="replyMessage"
          :placeholder="t('feedback.replyPlaceholder')"
          :aria-label="t('feedback.replyPlaceholder')"
          rows="3"
          maxlength="2000"
          class="w-full resize-none"
        />
        <div class="flex flex-wrap items-center justify-end gap-3">
          <label v-if="isAdmin" class="me-auto flex items-center gap-2">
            <input v-model="replyIsInternal" type="checkbox" />
            <span class="text-xs">{{ t("feedback.markInternal") }}</span>
          </label>
          <button
            type="button"
            :disabled="isReplying || !replyMessage.trim()"
            class="btn-primary"
            @click="handleReply"
          >
            {{ t("feedback.sendReply") }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed } from "vue";
import { Paperclip, Pencil, Trash2 } from "@lucide/vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { priorityBadge, statusBadge } from "./badges";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useAuthStore } from "@/stores/auth";
import { UserRole } from "@/types";
import { useFeedback } from "@/composables/useFeedback";
import { useRowWrites } from "@/composables/useRowWrites";
import { safeExternalHref } from "@/utils/safeExternalHref";
import type {
  FeedbackItem,
  FeedbackResponseItem,
  UpdateFeedbackPayload,
} from "@/composables/useFeedback";

const STATUSES = ["open", "in_progress", "resolved", "closed"];
const EDIT_SELECTS = [
  {
    key: "category",
    label: "feedback.typeLabel",
    messages: "categories",
    values: [
      "bug_report",
      "feature_request",
      "usability",
      "performance",
      "billing",
      "other",
    ],
  },
  {
    key: "priority",
    label: "feedback.priorityLabel",
    messages: "priorities",
    values: ["low", "medium", "high", "urgent"],
  },
  {
    key: "relatedModule",
    label: "feedback.moduleLabel",
    messages: "modules",
    values: [
      "menu",
      "orders",
      "pos",
      "tables",
      "reservations",
      "scheduling",
      "analytics",
      "settings",
      "integrations",
      "other",
    ],
  },
] as const;

const props = defineProps<{
  feedback: FeedbackItem;
  statusBusy?: boolean;
  /** The replies are still on their way. */
  loading?: boolean;
}>();
const emit = defineEmits<{
  // The view writes the status: a rollback must survive this dialog closing.
  statusChange: [status: string];
  replyAdded: [];
  replyUpdated: [responseId: number, message: string];
  replyDeleted: [responseId: number];
  feedbackUpdated: [feedback: FeedbackItem];
  feedbackDeleted: [];
}>();

const { t } = useI18n();
const { formatDateTime } = useDateFormatter();
const { confirm } = useConfirmModal();
const authStore = useAuthStore();
const {
  addResponse,
  updateResponse,
  deleteResponse,
  updateFeedback,
  deleteFeedback,
} = useFeedback();
const { run, isPending } = useRowWrites<string>();

const isAdmin = computed(() => authStore.user?.role === UserRole.ADMIN);
const currentUserId = computed(() => authStore.user?.id);
const replyMessage = ref("");
const replyIsInternal = ref(false);

// Reply edit state
const editingResponseId = ref<number | null>(null);
const editingMessage = ref("");

// Feedback edit state
const isEditingFeedback = ref(false);
const editForm = reactive({
  subject: "",
  description: "",
  category: "",
  priority: "",
  relatedModule: "",
});

const canEditFeedback = computed(() => {
  if (isAdmin.value) return true;
  return (
    props.feedback.userId === currentUserId.value &&
    props.feedback.status === "open"
  );
});

const isEditFormValid = computed(() => {
  return editForm.subject.length >= 5 && editForm.description.length >= 10;
});

function startFeedbackEdit() {
  editForm.subject = props.feedback.subject;
  editForm.description = props.feedback.description;
  editForm.category = props.feedback.category;
  editForm.priority = props.feedback.priority;
  editForm.relatedModule = props.feedback.relatedModule;
  isEditingFeedback.value = true;
}

function cancelFeedbackEdit() {
  isEditingFeedback.value = false;
}

async function handleSaveFeedback() {
  const payload: UpdateFeedbackPayload = {};
  if (editForm.subject !== props.feedback.subject)
    payload.subject = editForm.subject;
  if (editForm.description !== props.feedback.description)
    payload.description = editForm.description;
  if (editForm.category !== props.feedback.category)
    payload.category = editForm.category;
  if (editForm.priority !== props.feedback.priority)
    payload.priority = editForm.priority;
  if (editForm.relatedModule !== props.feedback.relatedModule)
    payload.relatedModule = editForm.relatedModule;

  if (Object.keys(payload).length === 0) {
    cancelFeedbackEdit();
    return;
  }

  await run("ticket", async () => {
    const updated = await updateFeedback(props.feedback.id, payload);
    emit("feedbackUpdated", updated);
    isEditingFeedback.value = false;
  });
}

const confirmDelete = (title: string, message: string) =>
  confirm({ title, message, confirmLabel: t("feedback.confirmDelete") });

async function handleDeleteFeedback() {
  const confirmed = await confirmDelete(
    t("feedback.deleteFeedback"),
    t("feedback.deleteConfirm"),
  );
  if (!confirmed) return;
  await run("ticket", async () => {
    await deleteFeedback(props.feedback.id);
    emit("feedbackDeleted");
  });
}

/** Typed but not saved: the dialog asks before closing over it. */
const isDirty = computed(() => {
  const edited = props.feedback.responses?.find(
    (r) => r.id === editingResponseId.value,
  );
  return Boolean(
    replyMessage.value.trim() ||
    (edited && editingMessage.value !== edited.message) ||
    (isEditingFeedback.value &&
      (editForm.subject !== props.feedback.subject ||
        editForm.description !== props.feedback.description)),
  );
});
defineExpose({ isDirty });

const visibleResponses = computed(() => props.feedback.responses ?? []);
const safeAttachmentUrls = computed(() =>
  (props.feedback.attachmentUrls ?? []).flatMap((url) => {
    const href = safeExternalHref(url, { allowAnyHttpHost: true });
    return href ? [href] : [];
  }),
);

function canEditResponse(response: FeedbackResponseItem): boolean {
  if (isAdmin.value) return true;
  return response.userId === currentUserId.value;
}

function startEdit(response: FeedbackResponseItem) {
  editingResponseId.value = response.id;
  editingMessage.value = response.message;
}

function cancelEdit() {
  editingResponseId.value = null;
  editingMessage.value = "";
}

async function handleUpdateResponse(responseId: number) {
  const message = editingMessage.value.trim();
  if (!message) return;
  await run(`reply-${responseId}`, async () => {
    await updateResponse(props.feedback.id, responseId, message);
    emit("replyUpdated", responseId, message);
    // Another reply may have been opened for editing meanwhile.
    if (editingResponseId.value === responseId) cancelEdit();
  });
}

async function handleDeleteResponse(responseId: number) {
  const confirmed = await confirmDelete(
    t("feedback.deleteReply"),
    t("feedback.deleteReplyConfirm"),
  );
  if (!confirmed) return;
  await run(`reply-${responseId}`, async () => {
    await deleteResponse(props.feedback.id, responseId);
    emit("replyDeleted", responseId);
  });
}

function handleStatusChange(e: Event) {
  emit("statusChange", (e.target as HTMLSelectElement).value);
}

const isReplying = ref(false);

async function handleReply() {
  if (isReplying.value || !replyMessage.value.trim()) return;
  isReplying.value = true;
  try {
    await addResponse(
      props.feedback.id,
      replyMessage.value.trim(),
      replyIsInternal.value,
    );
  } finally {
    isReplying.value = false;
  }
  replyMessage.value = "";
  replyIsInternal.value = false;
  emit("replyAdded");
}
</script>
