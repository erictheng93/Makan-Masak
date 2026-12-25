<script setup lang="ts">
import { computed, provide } from "vue";
import { RouterView, useRoute } from "vue-router";
import { uiLocaleKey } from "@makanmasak/shared/utils/ui-labels";
import ConfirmDialog from "@makanmasak/shared/components/ConfirmDialog.vue";
import AppLayout from "@/layouts/AppLayout.vue";
import { useI18n } from "@/i18n";

const route = useRoute();
provide(uiLocaleKey, useI18n().locale);
const usesAppLayout = computed(() => route.name !== "Login");
</script>

<template>
  <AppLayout v-if="usesAppLayout">
    <RouterView />
  </AppLayout>
  <RouterView v-else />
  <ConfirmDialog />
</template>
