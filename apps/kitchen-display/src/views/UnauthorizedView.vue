<template>
  <div
    class="kitchen-page ui-page bg-ios-bg min-h-screen flex items-center justify-center px-6"
  >
    <div class="ui-empty-state text-center max-w-md">
      <ShieldX class="w-12 h-12 text-ios-tertiary mx-auto" />
      <h1 class="text-2xl font-bold text-ios-text mt-4">
        {{ t("errorPages.unauthorizedTitle") }}
      </h1>
      <p class="text-sm text-ios-secondary mt-2">
        {{ t("errorPages.unauthorizedDescription") }}
      </p>
      <button class="btn-primary btn-lg mt-6" @click="handleLogin">
        {{ t("errorPages.reLogin") }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ShieldX } from "lucide-vue-next";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";

const router = useRouter();
const { t } = useI18n();

const handleLogin = () => {
  router.push("/login");
};
</script>
