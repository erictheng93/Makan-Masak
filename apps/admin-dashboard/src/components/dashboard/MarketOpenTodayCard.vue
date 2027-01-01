<template>
  <section
    v-if="memberships.length > 0"
    data-testid="market-open-today-card"
    class="ui-panel"
    aria-labelledby="market-open-today-title"
  >
    <div class="ui-toolbar justify-between p-4 pb-0">
      <h2 id="market-open-today-title" class="text-base font-semibold">
        {{ t("dashboard.marketOpenToday.title") }}
      </h2>
      <RouterLink :to="{ name: 'MarketOpenReport' }" class="ui-link shrink-0">
        {{ t("dashboard.marketOpenToday.report") }}
      </RouterLink>
    </div>
    <p class="px-4 text-xs text-ios-secondary">
      {{ t("dashboard.marketOpenToday.description") }}
    </p>
    <ul class="divide-y divide-ios-separator px-4" role="list">
      <li
        v-for="membership in memberships"
        :key="membership.marketId"
        :data-testid="`market-open-${membership.marketId}`"
        :data-status="membership.isOpenToday ? 'open' : 'closed'"
        class="flex items-center justify-between gap-3 py-3"
      >
        <div class="min-w-0">
          <p class="truncate text-sm font-medium">
            {{ membership.market.name }}
          </p>
          <p class="text-xs text-ios-secondary">
            {{
              membership.isOpenToday
                ? t("dashboard.marketOpenToday.openSince", {
                    time: formatTime(membership.openedAt, membership.timezone),
                  })
                : t("dashboard.marketOpenToday.closed")
            }}
          </p>
        </div>
        <button
          v-if="!membership.isOpenToday"
          :data-testid="`market-open-button-${membership.marketId}`"
          type="button"
          :disabled="writes.isPending(membership.marketId)"
          class="btn-primary shrink-0"
          @click="setOpen(membership, true)"
        >
          {{ t("dashboard.marketOpenToday.open") }}
        </button>
        <button
          v-else
          :data-testid="`market-close-button-${membership.marketId}`"
          type="button"
          :disabled="writes.isPending(membership.marketId)"
          class="btn-secondary shrink-0 text-ios-red"
          @click="closeEarly(membership)"
        >
          {{ t("dashboard.marketOpenToday.close") }}
        </button>
      </li>
    </ul>
    <p v-if="hasError" role="alert" class="px-4 pb-4 text-sm text-ios-red">
      {{ t("dashboard.marketOpenToday.error") }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { RouterLink } from "vue-router";
import { useI18n } from "@/i18n";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useAuthStore } from "@/stores/auth";
import { useRowWrites } from "@/composables/useRowWrites";
import { markErrorHandled } from "@/utils/errorHandler";
import {
  marketsService,
  type RestaurantMarketMembership,
} from "@/services/marketsService";

const { t } = useI18n();
const { confirm } = useConfirmModal();
const authStore = useAuthStore();
const memberships = ref<RestaurantMarketMembership[]>([]);
const writes = useRowWrites<string>();
const hasError = ref(false);
let rolloverTimer: ReturnType<typeof setTimeout> | undefined;
let active = true;

function formatTime(value: string | number | null, timezone: string) {
  if (value === null) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function scheduleRollover() {
  clearTimeout(rolloverTimer);
  if (memberships.value.length === 0) return;
  const next = Math.min(
    ...memberships.value.map((membership) => membership.nextBusinessDayStartMs),
  );
  rolloverTimer = setTimeout(
    () => void loadMemberships(),
    Math.max(next - Date.now(), 1_000),
  );
}

async function loadMemberships() {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;
  try {
    const latest = await writes.read(() =>
      marketsService.listRestaurantMemberships(restaurantId),
    );
    if (!active) return;
    memberships.value = latest;
    scheduleRollover();
  } catch {
    if (active && memberships.value.length > 0) {
      rolloverTimer = setTimeout(() => void loadMemberships(), 60_000);
    }
  }
}

async function setOpen(membership: RestaurantMarketMembership, open: boolean) {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;
  const { marketId } = membership;
  const row = () => memberships.value.find((m) => m.marketId === marketId);
  await writes.run(marketId, async () => {
    const previous = {
      isOpenToday: membership.isOpenToday,
      openedAt: membership.openedAt,
    };
    hasError.value = false;
    Object.assign(membership, {
      isOpenToday: open,
      openedAt: open ? Date.now() : null,
    });
    try {
      const state = await writes.track(() =>
        marketsService.setMarketOpenToday(restaurantId, marketId, open),
      );
      Object.assign(row() ?? {}, state);
    } catch (error) {
      const current = row();
      if (current?.isOpenToday === open) Object.assign(current, previous);
      markErrorHandled(error);
      hasError.value = true;
    }
  });
}

async function closeEarly(membership: RestaurantMarketMembership) {
  const confirmed = await confirm({
    type: "warning",
    title: t("dashboard.marketOpenToday.close"),
    message: t("dashboard.marketOpenToday.confirmClose"),
    confirmLabel: t("dashboard.marketOpenToday.close"),
  });
  if (confirmed) await setOpen(membership, false);
}

onMounted(() => {
  if (authStore.user?.role !== 1 || !authStore.restaurantId) return;
  void loadMemberships();
});
onUnmounted(() => {
  active = false;
  clearTimeout(rolloverTimer);
});
</script>
