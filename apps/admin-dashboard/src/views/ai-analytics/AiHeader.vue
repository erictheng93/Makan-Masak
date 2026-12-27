<script setup lang="ts">
import { useI18n } from "@/i18n";

defineProps<{ subtitle: string }>();
const { t } = useI18n();

const TABS = [
  ["insights", "aiAnalytics.navInsights"],
  ["products", "aiAnalytics.navProducts"],
  ["config", "aiAnalytics.navConfig"],
];
</script>

<template>
  <header class="ui-page-heading">
    <div>
      <h1>{{ t("nav.aiInsights") }}</h1>
      <p>{{ subtitle }}</p>
    </div>
    <slot />
  </header>
  <!-- router-link marks the current one with aria-current="page" -->
  <nav class="ui-tabs" :aria-label="t('nav.aiInsights')">
    <router-link
      v-for="[path, label] in TABS"
      :key="path"
      :to="`/dashboard/ai-analytics/${path}`"
    >
      {{ t(label) }}
    </router-link>
  </nav>
</template>
