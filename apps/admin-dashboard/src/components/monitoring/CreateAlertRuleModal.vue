<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { monitoringService } from "@/services/monitoringService";
import type { CreateAlertRuleRequest } from "@/types/monitoring";

// Props
interface Props {
  show: boolean;
}

const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  close: [];
  created: [];
}>();

const { t } = useI18n();
const toast = useToast();

// Metric label lookup — resolves dot-path through nested i18n keys
function getMetricLabel(metricPath: string): string {
  // metricPath is like "apiMetrics.errorRate" which resolves to
  // monitoring.createRule.metrics.apiMetrics.errorRate in the nested i18n structure
  const key = `monitoring.createRule.metrics.${metricPath}`;
  const translated = t(key);
  return translated === key ? metricPath : translated;
}

// Metric options grouped by category
const METRIC_OPTIONS = [
  {
    group: "api",
    metrics: [
      "apiMetrics.errorRate",
      "apiMetrics.averageResponseTime",
      "apiMetrics.p95ResponseTime",
      "apiMetrics.p99ResponseTime",
      "apiMetrics.totalRequests",
      "apiMetrics.slowRequestCount",
      "apiMetrics.requestsPerSecond",
    ],
  },
  {
    group: "database",
    metrics: [
      "databaseMetrics.averageQueryTime",
      "databaseMetrics.queryCount",
      "databaseMetrics.slowQueryCount",
      "databaseMetrics.errorCount",
    ],
  },
  {
    group: "cache",
    metrics: [
      "cacheMetrics.hitRate",
      "cacheMetrics.totalKeys",
      "cacheMetrics.totalSize",
    ],
  },
  {
    group: "error",
    metrics: [
      "errorMetrics.totalErrors",
      "errorMetrics.criticalErrors",
      "errorMetrics.warningCount",
    ],
  },
  {
    group: "resource",
    metrics: [
      "resourceMetrics.memoryUsage",
      "resourceMetrics.cpuUsage",
      "resourceMetrics.activeConnections",
    ],
  },
];

const OPERATOR_OPTIONS = [
  { value: ">", key: "gt" },
  { value: "<", key: "lt" },
  { value: ">=", key: "gte" },
  { value: "<=", key: "lte" },
  { value: "=", key: "eq" },
] as const;

const SEVERITY_OPTIONS = ["info", "warning", "critical", "fatal"] as const;

// Form state
const form = ref({
  name: "",
  metric: "",
  operator: ">" as ">" | "<" | ">=" | "<=" | "=",
  threshold: null as number | null,
  duration: 300,
  configType: "slack" as "email" | "slack" | "webhook" | "sms",
  configSeverity: "warning" as "info" | "warning" | "critical" | "fatal",
  configEnabled: true,
  configWebhookUrl: "",
});

const submitting = ref(false);

// Computed
const conditionString = computed(() => {
  const metric = form.value.metric || "...";
  const operator = form.value.operator;
  const threshold =
    form.value.threshold !== null ? form.value.threshold : "...";
  return `${metric} ${operator} ${threshold}`;
});

// What a person reads; the request keeps the raw metric path.
const conditionPreview = computed(() => {
  const metric = form.value.metric ? getMetricLabel(form.value.metric) : "…";
  return `${metric} ${form.value.operator} ${form.value.threshold ?? "…"}`;
});

const showWebhookUrl = computed(() => {
  return (
    form.value.configType === "slack" || form.value.configType === "webhook"
  );
});

const isFormValid = computed(() => {
  return (
    form.value.name.trim().length >= 1 &&
    form.value.name.trim().length <= 100 &&
    form.value.metric !== "" &&
    form.value.threshold !== null &&
    form.value.duration >= 1 &&
    form.value.duration <= 3600 &&
    Number.isInteger(form.value.duration)
  );
});

// Methods
function resetForm() {
  form.value = {
    name: "",
    metric: "",
    operator: ">",
    threshold: null,
    duration: 300,
    configType: "slack",
    configSeverity: "warning",
    configEnabled: true,
    configWebhookUrl: "",
  };
  submitting.value = false;
}

function handleClose() {
  if (!submitting.value) {
    resetForm();
    emit("close");
  }
}

async function handleSubmit() {
  if (!isFormValid.value) return;
  submitting.value = true;
  try {
    const request: CreateAlertRuleRequest = {
      name: form.value.name,
      condition: conditionString.value,
      metric: form.value.metric,
      operator: form.value.operator,
      threshold: Number(form.value.threshold),
      duration: Number(form.value.duration),
      config: {
        type: form.value.configType,
        severity: form.value.configSeverity,
        enabled: form.value.configEnabled,
        ...(showWebhookUrl.value && form.value.configWebhookUrl
          ? { webhookUrl: form.value.configWebhookUrl }
          : {}),
      },
    };
    await monitoringService.createAlertRule(request);
    toast.success(t("monitoring.createRule.success"));
    emit("created");
    handleClose();
  } catch (error) {
    console.error("Failed to create alert rule:", error);
    toast.error(t("monitoring.createRule.failed"));
  } finally {
    submitting.value = false;
  }
}

// Reset form when modal is closed externally
watch(
  () => props.show,
  (newVal) => {
    if (!newVal) {
      resetForm();
    }
  },
);
</script>

<template>
  <AppDialog
    :open="show"
    :title="t('monitoring.createRule.title')"
    size="lg"
    form
    persistent
    @close="handleClose"
    @submit="handleSubmit"
  >
    <div class="space-y-4">
      <div>
        <label class="label" for="rule-name">
          {{ t("monitoring.createRule.name") }}
        </label>
        <input
          id="rule-name"
          v-model="form.name"
          type="text"
          maxlength="100"
          required
          autofocus
          :placeholder="t('monitoring.createRule.namePlaceholder')"
          class="w-full"
        />
      </div>

      <div class="grid gap-4 sm:grid-cols-3">
        <div>
          <label class="label" for="rule-metric">
            {{ t("monitoring.createRule.metric") }}
          </label>
          <select
            id="rule-metric"
            v-model="form.metric"
            required
            class="w-full"
          >
            <option value="" disabled>
              {{ t("monitoring.createRule.selectMetric") }}
            </option>
            <optgroup
              v-for="group in METRIC_OPTIONS"
              :key="group.group"
              :label="t(`monitoring.createRule.metricGroups.${group.group}`)"
            >
              <option
                v-for="metric in group.metrics"
                :key="metric"
                :value="metric"
              >
                {{ getMetricLabel(metric) }}
              </option>
            </optgroup>
          </select>
        </div>
        <div>
          <label class="label" for="rule-operator">
            {{ t("monitoring.createRule.operator") }}
          </label>
          <select id="rule-operator" v-model="form.operator" class="w-full">
            <option
              v-for="op in OPERATOR_OPTIONS"
              :key="op.value"
              :value="op.value"
            >
              {{ op.value }}
              {{ t(`monitoring.createRule.operators.${op.key}`) }}
            </option>
          </select>
        </div>
        <div>
          <label class="label" for="rule-threshold">
            {{ t("monitoring.createRule.threshold") }}
          </label>
          <input
            id="rule-threshold"
            v-model.number="form.threshold"
            type="number"
            step="any"
            required
            :placeholder="t('monitoring.createRule.thresholdPlaceholder')"
            class="w-full"
          />
        </div>
      </div>
      <p class="text-xs text-ios-secondary">
        {{ t("monitoring.createRule.conditionPreview") }}：{{
          conditionPreview
        }}
      </p>

      <div>
        <label class="label" for="rule-duration">
          {{ t("monitoring.createRule.duration") }}
        </label>
        <input
          id="rule-duration"
          v-model.number="form.duration"
          type="number"
          min="1"
          max="3600"
          step="1"
          required
          aria-describedby="rule-duration-hint"
          class="w-full"
        />
        <p id="rule-duration-hint" class="mt-1 text-xs text-ios-secondary">
          {{ t("monitoring.createRule.durationHint") }}
        </p>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="rule-type">
            {{ t("monitoring.createRule.alertType") }}
          </label>
          <select id="rule-type" v-model="form.configType" class="w-full">
            <option
              v-for="type in ['email', 'slack', 'webhook', 'sms']"
              :key="type"
              :value="type"
            >
              {{ t(`monitoring.createRule.alertTypes.${type}`) }}
            </option>
          </select>
        </div>
        <div>
          <label class="label" for="rule-severity">
            {{ t("monitoring.createRule.severity") }}
          </label>
          <select
            id="rule-severity"
            v-model="form.configSeverity"
            class="w-full"
          >
            <option
              v-for="severity in SEVERITY_OPTIONS"
              :key="severity"
              :value="severity"
            >
              {{ t(`monitoring.createRule.severities.${severity}`) }}
            </option>
          </select>
        </div>
      </div>

      <div v-if="showWebhookUrl">
        <label class="label" for="rule-webhook">
          {{ t("monitoring.createRule.webhookUrl") }}
        </label>
        <input
          id="rule-webhook"
          v-model="form.configWebhookUrl"
          type="url"
          placeholder="https://hooks.slack.com/services/..."
          class="w-full"
        />
      </div>

      <label
        class="flex min-h-11 items-center justify-between gap-3 text-sm font-medium"
      >
        {{ t("monitoring.createRule.enabled") }}
        <input
          v-model="form.configEnabled"
          type="checkbox"
          role="switch"
          class="ui-switch"
        />
      </label>
    </div>

    <template #footer>
      <button
        type="button"
        class="btn-secondary"
        :disabled="submitting"
        @click="handleClose"
      >
        {{ t("monitoring.createRule.cancel") }}
      </button>
      <button
        type="submit"
        class="btn-primary"
        :disabled="!isFormValid || submitting"
      >
        {{
          submitting
            ? t("monitoring.createRule.submitting")
            : t("monitoring.createRule.submit")
        }}
      </button>
    </template>
  </AppDialog>
</template>
