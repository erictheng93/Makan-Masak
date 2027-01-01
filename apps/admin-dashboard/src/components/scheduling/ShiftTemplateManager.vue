<template>
  <AppDialog
    :open="isOpen"
    :title="t('shiftTemplates.management')"
    size="lg"
    form
    persistent
    @close="$emit('close')"
    @submit="handleSave"
  >
    <ul v-if="visibleTemplates.length" class="divide-y divide-ios-separator">
      <li
        v-for="tpl in visibleTemplates"
        :key="tpl.id"
        class="flex items-center gap-3 py-2"
      >
        <span
          class="h-3 w-3 shrink-0 rounded-full"
          :style="{ backgroundColor: tpl.colorCode || chartSeriesColor(0) }"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium">{{ tpl.name }}</p>
          <p class="text-xs tabular-nums text-ios-secondary">
            {{ tpl.startTime }}–{{ tpl.endTime }}
          </p>
        </div>
        <button
          type="button"
          class="btn-ghost btn-icon"
          :aria-label="`${t('shiftTemplates.editTemplate')} ${tpl.name}`"
          @click="startEdit(tpl)"
        >
          <Pencil class="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="btn-ghost btn-icon text-ios-red"
          :aria-label="`${t('shiftTemplates.deleteTemplate')} ${tpl.name}`"
          @click="handleDelete(tpl)"
        >
          <Trash2 class="h-4 w-4" aria-hidden="true" />
        </button>
      </li>
    </ul>

    <div
      class="space-y-4"
      :class="{
        'mt-4 border-t border-ios-separator pt-4': visibleTemplates.length,
      }"
    >
      <h3 class="text-sm font-semibold">
        {{
          editingId
            ? t("shiftTemplates.editTemplate")
            : t("shiftTemplates.addTemplate")
        }}
      </h3>
      <div>
        <label class="label" for="quick-template-name">
          {{ t("shiftTemplates.form.name") }}
        </label>
        <input
          id="quick-template-name"
          v-model="form.name"
          type="text"
          class="input"
          :placeholder="t('shiftTemplates.form.namePlaceholder')"
        />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="label" for="quick-template-start">
            {{ t("shiftTemplates.form.startTime") }}
          </label>
          <input
            id="quick-template-start"
            v-model="form.startTime"
            type="time"
            class="input"
          />
        </div>
        <div>
          <label class="label" for="quick-template-end">
            {{ t("shiftTemplates.form.endTime") }}
          </label>
          <input
            id="quick-template-end"
            v-model="form.endTime"
            type="time"
            class="input"
          />
        </div>
      </div>
      <ShiftColorField :key="editingId ?? 'new'" v-model="form.colorCode" />
      <p v-if="formError" role="alert" class="ui-field-error">
        {{ formError }}
      </p>
    </div>

    <template #footer>
      <button
        v-if="editingId"
        type="button"
        class="btn-secondary"
        @click="resetForm"
      >
        {{ t("common.cancel") }}
      </button>
      <button type="submit" class="btn-primary" :disabled="saving">
        {{
          saving
            ? t("common.saving")
            : editingId
              ? t("common.save")
              : t("common.add")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, reactive } from "vue";
import { Pencil, Trash2 } from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { chartSeriesColor } from "@makanmasak/shared/utils/chart-palette";
import ShiftColorField from "./ShiftColorField.vue";
import { useRowWrites } from "@/composables/useRowWrites";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { schedulingService } from "@/services/schedulingService";
import type { ShiftTemplate } from "@/types/scheduling";
import { useI18n } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const props = defineProps<{
  isOpen: boolean;
  templates: ShiftTemplate[];
  restaurantId: string;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  (e: "template-created", template: ShiftTemplate): void;
  (e: "template-updated", template: ShiftTemplate): void;
  (e: "template-deleted", id: number): void;
}>();

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();

const rows = useRowWrites<number>();
/** A template being deleted is hidden at once, and comes back if that fails. */
const visibleTemplates = computed(() =>
  props.templates.filter((tpl) => !rows.isPending(tpl.id)),
);

// ── Form state ──────────────────────────────────────────
const editingId = ref<number | null>(null);
const saving = ref(false);
const formError = ref("");

const form = reactive({
  name: "",
  startTime: "08:00",
  endTime: "16:00",
  colorCode: chartSeriesColor(0),
});

function resetForm() {
  form.name = "";
  form.startTime = "08:00";
  form.endTime = "16:00";
  form.colorCode = chartSeriesColor(0);
  editingId.value = null;
  formError.value = "";
}

function startEdit(tpl: ShiftTemplate) {
  editingId.value = tpl.id;
  form.name = tpl.name;
  form.startTime = tpl.startTime;
  form.endTime = tpl.endTime;
  form.colorCode = tpl.colorCode || chartSeriesColor(0);
  formError.value = "";
}

// ── CRUD ────────────────────────────────────────────────
async function handleSave() {
  if (!form.name.trim()) {
    formError.value = t("shiftTemplates.form.nameRequired");
    return;
  }
  if (!form.startTime || !form.endTime) {
    formError.value = t("scheduleForm.errorSetTime");
    return;
  }

  // Calculate duration in minutes
  const [sh, sm] = form.startTime.split(":").map(Number);
  const [eh, em] = form.endTime.split(":").map(Number);
  let durationMinutes = eh * 60 + em - (sh * 60 + sm);
  if (durationMinutes <= 0) durationMinutes += 24 * 60; // overnight

  const editing = props.templates.find((tpl) => tpl.id === editingId.value);
  durationMinutes -= editing?.breakDurationMinutes || 0;

  saving.value = true;
  formError.value = "";
  try {
    const data = {
      name: form.name.trim(),
      startTime: form.startTime,
      endTime: form.endTime,
      colorCode: form.colorCode,
      shiftType: editing?.shiftType ?? ("regular" as const),
      durationMinutes,
    };

    if (editingId.value) {
      const updated = await schedulingService.updateShiftTemplate(
        editingId.value,
        data,
      );
      emit("template-updated", updated);
    } else {
      const created = await schedulingService.createShiftTemplate(
        props.restaurantId,
        // The full editor requires at least one day; default to Mon-Fri.
        { ...data, applicableDays: "[1,2,3,4,5]" },
      );
      emit("template-created", created);
    }
    toast.success(t("success.saved"));
    resetForm();
  } catch (e: unknown) {
    formError.value = resolveUserFacingError(e, t, {
      fallbackKey: "errors.generic",
    }).message;
  } finally {
    saving.value = false;
  }
}

async function handleDelete({ id, name }: ShiftTemplate) {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("shiftTemplates.deleteTemplate"),
    message: t("shiftTemplates.confirm.delete", { name }),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;
  await rows.run(id, async () => {
    try {
      await schedulingService.deleteShiftTemplate(id);
      emit("template-deleted", id);
      if (editingId.value === id) resetForm();
    } catch (e: unknown) {
      toast.error(
        resolveUserFacingError(e, t, { fallbackKey: "errors.deleteFailed" })
          .message,
      );
    }
  });
}
</script>
