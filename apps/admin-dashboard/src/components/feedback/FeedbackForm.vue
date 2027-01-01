<template>
  <AppDialog
    open
    :title="t('feedback.form.title')"
    size="lg"
    form
    persistent
    @close="requestCancel"
    @submit="handleSubmit"
  >
    <div class="space-y-5">
      <fieldset>
        <legend class="label">{{ t("feedback.form.category") }}</legend>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="cat in categories"
            :key="cat.value"
            type="button"
            class="btn-secondary btn-sm"
            :aria-pressed="form.category === cat.value"
            :data-testid="`feedback-category-${cat.value}`"
            @click="form.category = cat.value"
          >
            <component :is="cat.icon" class="h-4 w-4" aria-hidden="true" />
            {{ t(`feedback.categories.${cat.value}`) }}
          </button>
        </div>
      </fieldset>

      <div class="grid gap-5 sm:grid-cols-2">
        <fieldset class="min-w-0">
          <legend class="label">{{ t("feedback.form.priority") }}</legend>
          <div class="ui-tabs">
            <button
              v-for="p in priorities"
              :key="p"
              type="button"
              :aria-pressed="form.priority === p"
              @click="selectPriority(p)"
            >
              {{ t(`feedback.priorities.${p}`) }}
            </button>
          </div>
        </fieldset>

        <div>
          <label class="label" for="feedback-form-module">
            {{ t("feedback.form.relatedModule") }}
          </label>
          <select
            id="feedback-form-module"
            v-model="form.relatedModule"
            data-testid="feedback-module"
            class="w-full"
          >
            <option v-for="mod in modules" :key="mod" :value="mod">
              {{ t(`feedback.modules.${mod}`) }}
            </option>
          </select>
        </div>
      </div>

      <div>
        <label class="label" for="feedback-form-subject">
          {{ t("feedback.form.subject") }}
        </label>
        <input
          id="feedback-form-subject"
          v-model="form.subject"
          data-testid="feedback-subject"
          type="text"
          maxlength="200"
          class="w-full"
          aria-describedby="feedback-form-subject-help"
        />
        <p
          id="feedback-form-subject-help"
          class="mt-1 text-xs text-ios-secondary"
        >
          {{ t("feedback.form.subjectPlaceholder") }}
        </p>
      </div>

      <div>
        <label class="label" for="feedback-form-description">
          {{ t("feedback.form.description") }}
        </label>
        <textarea
          id="feedback-form-description"
          v-model="form.description"
          data-testid="feedback-description"
          rows="5"
          maxlength="5000"
          class="w-full resize-none"
          aria-describedby="feedback-form-description-help"
        />
        <p
          id="feedback-form-description-help"
          class="mt-1 text-xs text-ios-secondary"
        >
          {{ t("feedback.form.descriptionPlaceholder") }}
        </p>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="requestCancel">
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        data-testid="feedback-submit"
        :disabled="isSubmitting || !isValid"
        class="btn-primary"
      >
        {{ isSubmitting ? t("common.submitting") : t("feedback.form.submit") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { reactive, computed, watch } from "vue";
import {
  Bug,
  Lightbulb,
  MousePointerClick,
  Zap,
  CreditCard,
  HelpCircle,
} from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useI18n } from "@/i18n";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { useFeedback, type FeedbackItem } from "@/composables/useFeedback";

const emit = defineEmits<{
  cancel: [];
  submitted: [feedback: FeedbackItem];
}>();

const { t } = useI18n();
const { isSubmitting, submitFeedback } = useFeedback();

const form = reactive({
  category: "" as string,
  priority: "medium" as string,
  relatedModule: "other" as string,
  subject: "",
  description: "",
});

const categories = [
  { value: "bug_report", icon: Bug },
  { value: "feature_request", icon: Lightbulb },
  { value: "usability", icon: MousePointerClick },
  { value: "performance", icon: Zap },
  { value: "billing", icon: CreditCard },
  { value: "other", icon: HelpCircle },
];

const priorities = ["low", "medium", "high", "urgent"];

const categoryPriorityDefaults: Record<string, string> = {
  bug_report: "high",
  performance: "high",
  billing: "urgent",
  feature_request: "medium",
  usability: "medium",
  other: "low",
};

let priorityManuallySet = false;

watch(
  () => form.category,
  (cat) => {
    if (cat && categoryPriorityDefaults[cat] && !priorityManuallySet) {
      form.priority = categoryPriorityDefaults[cat];
    }
  },
);

const confirmDiscard = useDiscardGuard();
// Category and priority are one tap to pick again; typed text is not.
async function requestCancel() {
  const dirty = Boolean(form.subject.trim() || form.description.trim());
  if (await confirmDiscard(dirty)) emit("cancel");
}

function selectPriority(value: string) {
  form.priority = value;
  priorityManuallySet = true;
}

const modules = [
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
];

const isValid = computed(
  () =>
    form.category &&
    form.subject.trim().length >= 5 &&
    form.description.trim().length >= 10,
);

async function handleSubmit() {
  if (!isValid.value || isSubmitting.value) return;
  const result = await submitFeedback({
    subject: form.subject.trim(),
    description: form.description.trim(),
    category: form.category,
    priority: form.priority,
    relatedModule: form.relatedModule,
  });
  emit("submitted", result);
}
</script>
