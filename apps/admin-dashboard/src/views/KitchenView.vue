<script setup lang="ts">
import ModuleGate from "@makanmasak/shared/components/ModuleGate.vue";
import { useI18n } from "@/i18n";
import { KITCHEN_DISPLAY_URL } from "@/utils/loginRedirect";
const { t } = useI18n();
</script>

<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("nav.kitchen") }}</h1>
        <p>{{ t("ui.kitchenDescription") }}</p>
      </div>
    </header>
    <ModuleGate module="kitchen_display">
      <section class="ui-panel ui-empty-state">
        <p>{{ t("ui.kitchenEnabled") }}</p>
        <a :href="KITCHEN_DISPLAY_URL" class="btn-primary">
          {{ t("ui.openKitchen") }}
        </a>
      </section>
      <template #fallback>
        <section class="ui-panel ui-empty-state">
          <p>{{ t("ui.kitchenUnavailable") }}</p>
          <RouterLink to="/dashboard/billing" class="btn-primary">
            {{ t("billing.title") }}
          </RouterLink>
        </section>
      </template>
      <template #loading>
        <div
          class="ui-panel p-4"
          role="status"
          :aria-label="t('common.loading')"
        >
          <div class="ui-skeleton h-24" />
        </div>
      </template>
    </ModuleGate>
  </div>
</template>
