<template>
  <!-- A single table is its own page, with its own heading. -->
  <router-view v-if="isTableDetail" />

  <div v-else class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("seating.title") }}</h1>
      <p>{{ t("seating.subtitle") }}</p>
    </header>

    <nav class="ui-tabs">
      <router-link
        v-for="tab in tabs"
        :key="tab.name"
        :to="tab.path"
        :aria-current="isActiveTab(tab.path) ? 'page' : undefined"
        :data-active="isActiveTab(tab.path)"
      >
        {{ tab.label }}
        <span v-if="tab.badge" class="badge badge-warning">
          {{ tab.badge }}
        </span>
      </router-link>
    </nav>

    <dl
      v-if="stats.length"
      class="ui-stat-strip max-sm:[&>:last-child:nth-child(odd)]:col-span-2"
    >
      <div v-for="stat in stats" :key="stat.label" class="ui-stat">
        <dt>{{ stat.label }}</dt>
        <dd class="ui-stat-value">{{ stat.value }}</dd>
      </div>
    </dl>

    <router-view />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { ReservationService } from "@/services/reservationService";
import { WaitingListService } from "@/services/waitingListService";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { SEATING_CHANGED } from "./seatingEvents";

const route = useRoute();
const { t } = useI18n();
const authStore = useAuthStore();

// null until the first answer, so the strip never claims a zero it has not read.
const reservationStats = ref<{
  totalReservations: number;
  confirmedCount: number;
  noShowRate: number;
} | null>(null);
const queueStatus = ref<{
  totalWaiting: number;
  averageWaitMinutes: number;
  availableTables: number;
} | null>(null);
const servedToday = ref<number | null>(null);

// Badge counts derived from stats
const pendingCount = computed(() => {
  const stats = reservationStats.value;
  if (!stats) return undefined;
  const pending = stats.totalReservations - stats.confirmedCount;
  return pending > 0 ? pending : undefined;
});

// The figures that matter for the open tab. Table setup counts its own list.
const isTableDetail = computed(() =>
  route.path.startsWith("/dashboard/seating/tables/"),
);

const stats = computed(() => {
  const value = (n: number | string | null | undefined) => n ?? "–";
  const path = route.path;
  if (path.endsWith("/table-setup")) return [];
  if (path === "/dashboard/seating") {
    const r = reservationStats.value;
    return [
      {
        label: t("seating.stats.todayReservations"),
        value: value(r?.totalReservations),
      },
      {
        label: t("seating.stats.confirmed"),
        value: value(r?.confirmedCount),
      },
      {
        label: t("seating.stats.noShowRate"),
        value: r ? `${r.noShowRate.toFixed(1)}%` : "–",
      },
    ];
  }
  const q = queueStatus.value;
  return [
    {
      label: t("seating.stats.currentlyWaiting"),
      value: value(q?.totalWaiting),
    },
    {
      label: t("seating.stats.avgWaitTime"),
      value: q ? `${q.averageWaitMinutes} ${t("queue.minutesShort")}` : "–",
    },
    {
      label: t("seating.stats.availableTables"),
      value: value(q?.availableTables),
    },
    {
      label: t("seating.stats.todayServed"),
      value: value(servedToday.value),
    },
  ];
});

// Tabs
const tabs = computed(() => {
  const allTabs = [];

  // Table Setup tab — Admin/Owner only
  if (authStore.canAccessAdminFeatures) {
    allTabs.push({
      name: "table-setup",
      path: "/dashboard/seating/table-setup",
      label: t("seating.tabs.tableSetup"),
    });
  }

  allTabs.push(
    {
      name: "reservations",
      path: "/dashboard/seating",
      label: t("seating.tabs.reservations"),
      badge: pendingCount.value,
    },
    {
      name: "waiting-list",
      path: "/dashboard/seating/waiting-list",
      label: t("seating.tabs.waitingList"),
      badge: queueStatus.value?.totalWaiting,
    },
    {
      name: "queue-dashboard",
      path: "/dashboard/seating/queue-dashboard",
      label: t("seating.tabs.queueDashboard"),
    },
  );

  return allTabs;
});

const isActiveTab = (path: string) => {
  // Exact match for reservations tab (don't match waiting-list or queue-dashboard routes)
  if (path === "/dashboard/seating") {
    return route.path === "/dashboard/seating";
  }
  return route.path === path || route.path.startsWith(path + "/");
};

async function loadStats() {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;

  try {
    const [resStats, qStatus, wStats] = await Promise.all([
      ReservationService.getStats(String(restaurantId)).catch(() => null),
      WaitingListService.getQueueStatus(String(restaurantId)).catch(() => null),
      WaitingListService.getStats(String(restaurantId)).catch(() => null),
    ]);

    if (resStats) {
      reservationStats.value = {
        totalReservations: resStats.totalReservations || 0,
        confirmedCount: resStats.confirmedCount || 0,
        noShowRate: resStats.noShowRate || 0,
      };
    }

    if (qStatus) {
      queueStatus.value = {
        totalWaiting: qStatus.totalWaiting || 0,
        averageWaitMinutes: qStatus.averageWaitMinutes || 0,
        availableTables: qStatus.availableTables || 0,
      };
    }

    if (wStats) servedToday.value = wStats.seatedCount || 0;
  } catch (error) {
    console.error("Failed to load seating stats:", error);
  }
}

// Bookings, queue joins and table turnover all happen outside this page, and
// the tabs below mutate the same numbers, so the cards refresh on a timer and
// whenever a tab reports that it reloaded (not on tab switch or first load).
const statsPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: loadStats,
});

// A reload in one tab often fires several events (list, queue status, realtime
// push); recount once for the burst.
let statsDebounce: ReturnType<typeof setTimeout> | undefined;
function scheduleStatsReload() {
  clearTimeout(statsDebounce);
  statsDebounce = setTimeout(() => void loadStats(), 400);
}

onMounted(() => {
  void loadStats();
  statsPoller.start();
  window.addEventListener(SEATING_CHANGED, scheduleStatsReload);
});
onBeforeUnmount(() => {
  statsPoller.stop();
  clearTimeout(statsDebounce);
  window.removeEventListener(SEATING_CHANGED, scheduleStatsReload);
});
</script>
