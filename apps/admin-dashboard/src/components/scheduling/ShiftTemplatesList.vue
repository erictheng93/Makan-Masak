<template>
  <div
    v-if="loading"
    class="ui-panel space-y-3 p-4"
    role="status"
    :aria-label="t('shiftTemplates.loading')"
  >
    <div v-for="n in 4" :key="n" class="ui-skeleton h-12" />
  </div>

  <section v-else-if="!templates.length" class="ui-panel ui-empty-state">
    <QueueListIcon aria-hidden="true" />
    <h2>{{ t("shiftTemplates.empty.title") }}</h2>
    <p>{{ t("employees.scheduling.noTemplatesHint") }}</p>
    <button
      type="button"
      class="btn-primary mt-2"
      data-testid="add-first-template"
      @click="emit('add')"
    >
      {{ t("shiftTemplates.addFirstTemplate") }}
    </button>
  </section>

  <section v-else class="ui-panel">
    <div class="ui-toolbar justify-between p-4">
      <h2 class="text-base font-semibold">
        {{ t("shiftTemplates.totalCount", { count: templates.length }) }}
      </h2>
      <button type="button" class="btn-secondary" @click="emit('add')">
        <PlusIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("shiftTemplates.addTemplate") }}
      </button>
    </div>
    <ul class="divide-y divide-ios-separator border-t border-ios-separator">
      <li
        v-for="template in templates"
        :key="template.id"
        class="flex items-center gap-3 p-4"
      >
        <span
          class="h-3 w-3 shrink-0 rounded-full"
          :style="{ backgroundColor: template.colorCode }"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
            {{ template.name }}
            <span v-if="template.isDefault" class="badge">
              {{ t("shiftTemplates.defaultTemplate") }}
            </span>
          </p>
          <p class="text-xs tabular-nums text-ios-secondary">
            {{ template.startTime }}–{{ template.endTime }} ·
            {{ calculateDuration(template.startTime, template.endTime) }}
            {{ t("shiftTemplates.hours") }} ·
            {{
              t("shiftTemplates.usageCount", {
                count: template.assignedCount || 0,
              })
            }}
          </p>
          <p v-if="template.description" class="text-sm text-ios-secondary">
            {{ template.description }}
          </p>
        </div>
        <button
          type="button"
          class="btn-ghost btn-icon"
          :aria-label="`${t('shiftTemplates.editTemplate')} ${template.name}`"
          @click="emit('edit', template)"
        >
          <PencilIcon class="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="btn-ghost btn-icon text-ios-red"
          :aria-label="`${t('shiftTemplates.deleteTemplate')} ${template.name}`"
          @click="emit('delete', template)"
        >
          <TrashIcon class="h-4 w-4" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";
import type { ShiftTemplate } from "@/types/scheduling";
import {
  QueueListIcon,
  PlusIcon,
  PencilIcon,
  TrashIcon,
} from "@heroicons/vue/24/outline";

interface Props {
  templates: ShiftTemplate[];
  loading?: boolean;
}

withDefaults(defineProps<Props>(), {
  loading: false,
});

const { t } = useI18n();

const emit = defineEmits<{
  add: [];
  edit: [template: ShiftTemplate];
  delete: [template: ShiftTemplate];
}>();

// Methods
const calculateDuration = (startTime: string, endTime: string): number => {
  const [startHour, startMin] = startTime.split(":").map(Number);
  const [endHour, endMin] = endTime.split(":").map(Number);

  const startMinutes = startHour * 60 + startMin;
  let endMinutes = endHour * 60 + endMin;

  // Handle overnight shifts
  if (endMinutes < startMinutes) {
    endMinutes += 24 * 60;
  }

  const durationMinutes = endMinutes - startMinutes;
  return Math.round((durationMinutes / 60) * 10) / 10; // Round to 1 decimal place
};
</script>
