<template>
  <div class="min-h-screen bg-ios-bg">
    <Header
      no-sidebar
      @toggle-notifications="showNotifications = !showNotifications"
    />
    <main class="admin-content">
      <router-view />
    </main>
    <NotificationPanel
      v-if="showNotifications"
      @close="showNotifications = false"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onUnmounted, watch } from "vue";
import Header from "@/components/layout/Header.vue";
import NotificationPanel from "@/components/layout/NotificationPanel.vue";
import { useRealtimeConnection } from "@/composables/useRealtimeConnection";
import { useAuthStore } from "@/stores/auth";

const authStore = useAuthStore();
const { connect, disconnect } = useRealtimeConnection();
const showNotifications = ref(false);

watch(
  () => authStore.restaurantId,
  (newId, oldId) => {
    if (oldId) disconnect();
    if (newId) connect();
  },
  { immediate: true },
);

onUnmounted(disconnect);
</script>
