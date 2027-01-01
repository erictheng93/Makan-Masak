<template>
  <section
    ref="panel"
    class="ui-menu fixed right-2 top-16 z-40 w-80 max-w-[calc(100vw-1rem)]"
    :aria-label="t('notification.title')"
  >
    <header class="flex items-center gap-1 pl-3">
      <h2 class="mr-auto text-base font-semibold">
        {{ t("notification.title") }}
      </h2>
      <button
        type="button"
        class="btn-ghost btn-icon"
        :aria-label="soundLabel"
        :title="soundLabel"
        @click="store.toggleSound()"
      >
        <Volume2 v-if="store.soundEnabled" class="h-5 w-5" />
        <VolumeX v-else class="h-5 w-5" />
      </button>
      <button
        type="button"
        class="btn-ghost btn-icon"
        :aria-label="t('common.close')"
        @click="emit('close')"
      >
        <X class="h-5 w-5" />
      </button>
    </header>

    <p
      v-if="store.notifications.length === 0"
      class="px-3 py-8 text-center text-sm text-ios-secondary"
    >
      {{ t("notification.noNotifications") }}
    </p>
    <template v-else>
      <ul class="max-h-96 overflow-y-auto">
        <li v-for="item in store.notifications" :key="item.id">
          <button
            type="button"
            class="ui-menu-item"
            data-testid="notification-item"
            @click="open(item)"
          >
            <span
              class="h-2 w-2 shrink-0 rounded-full"
              :class="item.read ? 'bg-transparent' : 'bg-ios-blue'"
            />
            <span class="min-w-0 flex-1">
              <span class="block">{{ item.title }}</span>
              <span class="block truncate font-normal text-ios-secondary">
                {{ item.message }}
              </span>
            </span>
            <time class="shrink-0 text-xs font-normal text-ios-secondary">
              {{ formatTime(item.createdAt) }}
            </time>
          </button>
        </li>
      </ul>
      <footer class="flex justify-between pt-1">
        <button
          type="button"
          class="btn-ghost"
          :disabled="store.unreadCount === 0"
          @click="store.markAllAsRead()"
        >
          {{ t("notification.markAllRead") }}
        </button>
        <button type="button" class="btn-ghost" @click="store.clearAll()">
          {{ t("notification.clearAll") }}
        </button>
      </footer>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { Volume2, VolumeX, X } from "@lucide/vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useAuthStore } from "@/stores/auth";
import { useNotificationStore } from "@/stores/notification";
import { UserRole } from "@/types";

const emit = defineEmits<{ close: [] }>();

const { t } = useI18n();
const { formatShortDateTime } = useDateFormatter();
const router = useRouter();
const authStore = useAuthStore();
const store = useNotificationStore();

const soundLabel = computed(() =>
  t(store.soundEnabled ? "a11y.muteSound" : "a11y.enableSound"),
);

const open = ({ id, type }: { id: string; type: string }) => {
  store.markAsRead(id);
  const delivers =
    type === "order_ready" && authStore.userRole === UserRole.SERVICE;
  router.push(delivers ? "/service" : "/dashboard/orders");
  emit("close");
};

const formatTime = (createdAt: Date) => {
  const minutes = Math.floor((Date.now() - createdAt.getTime()) / 60_000);
  if (minutes < 1) return t("notification.justNow");
  if (minutes < 60) return t("notification.minutesAgo", { count: minutes });
  if (minutes < 24 * 60)
    return t("notification.hoursAgo", { count: Math.floor(minutes / 60) });
  return formatShortDateTime(createdAt);
};

const closeOnEscape = (event: KeyboardEvent) => {
  if (event.key === "Escape") emit("close");
};
const panel = ref<HTMLElement>();
// pointerdown, so the click that opened the panel cannot also close it. The
// bell is left alone: its own click toggles.
const closeOnOutside = (event: Event) => {
  const target = event.target as Element;
  if (panel.value?.contains(target)) return;
  if (target.closest?.("[data-notification-toggle]")) return;
  emit("close");
};
onMounted(() => {
  window.addEventListener("keydown", closeOnEscape);
  document.addEventListener("pointerdown", closeOnOutside);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", closeOnEscape);
  document.removeEventListener("pointerdown", closeOnOutside);
});
</script>
