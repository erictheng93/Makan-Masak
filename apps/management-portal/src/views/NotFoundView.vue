<script setup lang="ts">
import { RouterLink, useRouter } from "vue-router";
import { useI18n } from "@/i18n";

const { t } = useI18n();
const router = useRouter();
const previousPath = window.history.state?.back;
const hasPreviousPage =
  typeof previousPath === "string" &&
  previousPath.startsWith("/") &&
  !previousPath.startsWith("//");
</script>

<template>
  <div class="ui-empty-state">
    <p class="text-4xl font-bold text-ios-secondary">404</p>
    <h1 class="text-xl font-semibold">{{ t("notFound.title") }}</h1>
    <p>{{ t("notFound.description") }}</p>
    <div class="mt-4 flex flex-wrap justify-center gap-3">
      <RouterLink to="/" class="btn-primary">
        {{ t("notFound.backHome") }}
      </RouterLink>
      <button
        v-if="hasPreviousPage"
        data-testid="portal-back"
        type="button"
        class="btn-secondary"
        @click="router.back()"
      >
        {{ t("notFound.backPrevious") }}
      </button>
    </div>
  </div>
</template>
