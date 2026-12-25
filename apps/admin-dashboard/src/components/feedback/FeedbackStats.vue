<template>
  <dl class="ui-stat-strip">
    <div class="ui-stat">
      <dt>{{ t("feedback.stats.total") }}</dt>
      <dd class="ui-stat-value">{{ stats.total }}</dd>
    </div>
    <div class="ui-stat">
      <dt>{{ t("feedback.stats.open") }}</dt>
      <dd
        class="ui-stat-value"
        :class="{ 'text-ios-orange': stats.byStatus.open }"
      >
        {{ stats.byStatus.open ?? 0 }}
      </dd>
    </div>
    <div class="ui-stat">
      <dt>{{ t("feedback.stats.inProgress") }}</dt>
      <dd class="ui-stat-value">{{ stats.byStatus.in_progress ?? 0 }}</dd>
    </div>
    <div class="ui-stat">
      <dt>{{ t("feedback.stats.resolved") }}</dt>
      <dd class="ui-stat-value">{{ stats.byStatus.resolved ?? 0 }}</dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";
import type { FeedbackStats } from "@/composables/useFeedback";

defineProps<{ stats: FeedbackStats }>();

const { t } = useI18n();
</script>
