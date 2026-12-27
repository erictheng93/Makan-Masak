<template>
  <section class="ui-panel" aria-labelledby="realtime-panel-title">
    <div class="ui-toolbar justify-between p-4">
      <div>
        <h2 id="realtime-panel-title" class="text-base font-semibold">
          {{ t("realtimeNotification.title") }}
        </h2>
        <p class="text-xs text-ios-secondary" role="status">
          {{ connectionStatusText }}
        </p>
      </div>
      <button
        type="button"
        class="btn-ghost btn-icon"
        :aria-label="
          soundEnabled
            ? t('realtimeNotification.mute')
            : t('realtimeNotification.unmute')
        "
        @click="toggleSound"
      >
        <Bell v-if="soundEnabled" class="h-5 w-5" aria-hidden="true" />
        <BellOff v-else class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>

    <div class="px-4">
      <div class="ui-tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.id"
          @click="activeTab = tab.id"
        >
          {{ tab.label }}
          <span v-if="tab.badge > 0" class="badge badge-danger">
            {{ tab.badge }}
          </span>
        </button>
      </div>
    </div>

    <dl
      v-if="activeTab === 'kitchen'"
      class="grid grid-cols-2 gap-4 p-4 text-sm sm:grid-cols-4"
    >
      <div v-for="row in kitchenRows" :key="row.label">
        <dt class="text-ios-secondary">{{ row.label }}</dt>
        <dd class="ui-stat-value">{{ row.value }}</dd>
      </div>
    </dl>

    <div v-else class="max-h-96 overflow-y-auto px-4 py-2">
      <p
        v-if="!rows.length"
        class="py-6 text-center text-sm text-ios-secondary"
      >
        {{ emptyText }}
      </p>
      <template v-else>
        <div class="flex justify-end">
          <button type="button" class="btn-ghost btn-sm" @click="clearActive">
            {{ clearText }}
          </button>
        </div>
        <ul class="divide-y divide-ios-separator">
          <li v-for="row in rows" :key="row.key">
            <component
              :is="row.open ? 'button' : 'div'"
              :type="row.open ? 'button' : undefined"
              class="flex w-full items-start gap-3 py-2 text-start text-sm"
              @click="row.open?.()"
            >
              <component
                :is="row.icon"
                v-if="row.icon"
                class="mt-0.5 h-5 w-5 shrink-0"
                :class="row.tone"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block" :class="row.unread && 'font-semibold'">
                  {{ row.title }}
                  <span v-if="row.tag" class="badge">{{ row.tag }}</span>
                </span>
                <span v-if="row.detail" class="block text-ios-secondary">
                  {{ row.detail }}
                </span>
                <span class="text-xs text-ios-secondary">{{ row.time }}</span>
              </span>
              <span v-if="row.amount" class="font-semibold tabular-nums">
                {{ row.amount }}
              </span>
            </component>
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useCurrency } from "@/composables/useCurrency";
import { useAdminRealtime } from "@/composables/useAdminRealtime";
import {
  Bell,
  BellOff,
  AlertCircle,
  CheckCircle,
  XCircle,
  Info,
} from "lucide-vue-next";
import { createAlertPresenter } from "@/utils/alertPresentation";

// ========================================
// Composables
// ========================================

const {
  connectionStatus,
  orderNotifications,
  unreadOrderCount,
  kitchenStats,
  menuAlerts,
  activeMenuAlerts,
  systemAlerts,
  unreadAlertCount,
  soundEnabled,
  toggleSound,
  markOrderAsRead,
  markAllOrdersAsRead,
  markAlertAsRead,
  markAllAlertsAsRead,
  clearOrderNotifications,
  clearMenuAlerts,
  clearSystemAlerts,
} = useAdminRealtime();

const { t } = useI18n();

// Alert bodies are stored in English by the producer and translated here.
const ORDER_STATUS_KEYS: Record<string, string> = {
  new: "new",
  confirmed: "new",
  preparing: "preparing",
  ready: "ready",
  delivered: "delivered",
};
const alertPresenter = createAlertPresenter(t, (status) =>
  ORDER_STATUS_KEYS[status]
    ? t(`owner.status.${ORDER_STATUS_KEYS[status]}`)
    : status,
);
const { formatShortDateTime } = useDateFormatter();
const { formatPrice } = useCurrency();

// ========================================
// 本地狀態
// ========================================

const activeTab = ref<"orders" | "kitchen" | "menu" | "system">("orders");

// ========================================
// 計算屬性
// ========================================

const tabs = computed(() => [
  {
    id: "orders" as const,
    label: t("realtimeNotification.tabOrders"),
    badge: unreadOrderCount.value,
  },
  {
    id: "kitchen" as const,
    label: t("realtimeNotification.tabKitchen"),
    badge: 0,
  },
  {
    id: "menu" as const,
    label: t("realtimeNotification.tabMenu"),
    badge: activeMenuAlerts.value.length,
  },
  {
    id: "system" as const,
    label: t("realtimeNotification.tabSystem"),
    badge: unreadAlertCount.value,
  },
]);

const connectionStatusText = computed(() => {
  switch (connectionStatus.value) {
    case "connected":
      return t("realtimeNotification.statusConnected");
    case "connecting":
      return t("realtimeNotification.statusConnecting");
    case "reconnecting":
      return t("realtimeNotification.statusReconnecting");
    case "disconnected":
      return t("realtimeNotification.statusDisconnected");
    case "error":
      return t("realtimeNotification.statusError");
    default:
      return t("realtimeNotification.statusUnknown");
  }
});

// ========================================
// 方法
// ========================================

/**
 * 格式化時間
 */
const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(minutes / 60);

  if (minutes < 1) return t("realtimeNotification.justNow");
  if (minutes < 60)
    return t("realtimeNotification.minutesAgo", { count: minutes });
  if (hours < 24) return t("realtimeNotification.hoursAgo", { count: hours });

  return formatShortDateTime(date);
};

const kitchenRows = computed(() => [
  {
    label: t("realtimeNotification.pending"),
    value: kitchenStats.value.pendingItems,
  },
  {
    label: t("realtimeNotification.cooking"),
    value: kitchenStats.value.cookingItems,
  },
  {
    label: t("realtimeNotification.completed"),
    value: kitchenStats.value.readyItems,
  },
  {
    label: t("realtimeNotification.averageWait"),
    value: t("realtimeNotification.minutesShort", {
      value: kitchenStats.value.averageWaitTime,
    }),
  },
]);

const alertLooks: Record<string, { icon: typeof Info; tone: string }> = {
  info: { icon: Info, tone: "text-ios-secondary" },
  warning: { icon: AlertCircle, tone: "text-ios-orange" },
  error: { icon: XCircle, tone: "text-ios-red" },
  success: { icon: CheckCircle, tone: "text-ios-green" },
};

interface EventRow {
  key: string;
  title: string;
  time: string;
  tag?: string;
  detail?: string;
  amount?: string;
  unread?: boolean;
  icon?: typeof Info;
  tone?: string;
  open?: () => void;
}

const rows = computed<EventRow[]>(() => {
  if (activeTab.value === "orders") {
    return orderNotifications.value.map((order) => ({
      key: String(order.orderId),
      title: order.orderNumber,
      tag: order.tableName,
      amount: formatPrice(order.totalAmount),
      time: formatTime(order.timestamp),
      unread: order.isNew,
      open: () => markOrderAsRead(order.orderId),
    }));
  }
  if (activeTab.value === "menu") {
    return menuAlerts.value.map((alert) => ({
      key: String(alert.menuItemId),
      title: alert.menuItemName,
      detail: alert.isAvailable
        ? t("realtimeNotification.backInStock")
        : alert.reason || t("realtimeNotification.temporarilySoldOut"),
      time: formatTime(alert.timestamp),
    }));
  }
  return systemAlerts.value.map((alert) => ({
    key: String(alert.notificationId),
    title: alertPresenter.title(alert.alert),
    detail: alertPresenter.description(alert.alert),
    time: formatTime(alert.timestamp),
    unread: !alert.read,
    ...(alertLooks[alert.level] ?? alertLooks.info),
    open: () => markAlertAsRead(alert.notificationId),
  }));
});

const emptyText = computed(
  () =>
    ({
      orders: t("realtimeNotification.noOrderNotifications"),
      kitchen: "",
      menu: t("realtimeNotification.allMenuItemsAvailable"),
      system: t("realtimeNotification.noSystemNotifications"),
    })[activeTab.value],
);
const clearText = computed(
  () =>
    ({
      orders: t("realtimeNotification.clearAll"),
      kitchen: "",
      menu: t("realtimeNotification.clear"),
      system: t("realtimeNotification.markAllRead"),
    })[activeTab.value],
);

const clearActive = () => {
  if (activeTab.value === "orders") {
    markAllOrdersAsRead();
    clearOrderNotifications();
  } else if (activeTab.value === "menu") {
    clearMenuAlerts();
  } else {
    markAllAlertsAsRead();
    clearSystemAlerts();
  }
};
</script>
