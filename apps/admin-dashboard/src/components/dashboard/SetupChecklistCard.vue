<template>
  <section
    v-if="showChecklist"
    data-testid="owner-setup-checklist"
    class="ui-panel"
    aria-labelledby="owner-setup-checklist-title"
  >
    <div class="ui-toolbar justify-between p-4 pb-0">
      <h2 id="owner-setup-checklist-title" class="text-base font-semibold">
        {{ t("dashboard.setupChecklist.title") }}
      </h2>
      <button
        data-testid="setup-checklist-dismiss"
        type="button"
        class="btn-ghost btn-sm"
        @click="dismiss"
      >
        {{ t("dashboard.setupChecklist.dismiss") }}
      </button>
    </div>
    <p class="px-4 text-xs text-ios-secondary">
      {{ t("dashboard.setupChecklist.description") }}
    </p>

    <div
      v-if="!loaded"
      class="space-y-2 p-4"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
    </div>

    <template v-else>
      <ul class="mt-2 divide-y divide-ios-separator px-4" role="list">
        <li
          v-for="item in openItems"
          :key="item.key"
          :data-testid="`setup-checklist-${item.key}`"
          :data-status="item.state"
          class="flex items-center justify-between gap-3 py-2"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium">{{ item.label }}</p>
            <p
              v-if="item.hint && item.state === 'incomplete'"
              :data-testid="`setup-checklist-${item.key}-hint`"
              class="text-xs text-ios-secondary"
            >
              {{ item.hint }}
            </p>
            <p v-if="item.state === 'unknown'" class="text-xs text-ios-red">
              {{ t("dashboard.setupChecklist.unableToVerify") }}
            </p>
          </div>
          <button
            :data-testid="`setup-checklist-${item.key}-action`"
            type="button"
            class="btn-secondary btn-sm shrink-0"
            @click="navigate(item.to)"
          >
            {{
              item.state === "unknown"
                ? t("dashboard.setupChecklist.check")
                : t("dashboard.setupChecklist.complete")
            }}
          </button>
        </li>
      </ul>

      <details v-if="doneItems.length" class="px-4 pb-2">
        <summary class="cursor-pointer py-3 text-xs text-ios-secondary">
          {{
            t("dashboard.setupChecklist.doneCount", { count: doneItems.length })
          }}
        </summary>
        <ul class="space-y-1 pb-2 text-xs text-ios-secondary">
          <li
            v-for="item in doneItems"
            :key="item.key"
            :data-testid="`setup-checklist-${item.key}`"
            :data-status="item.state"
          >
            {{ item.label }}
          </li>
        </ul>
      </details>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { api, unwrapApiList, unwrapApiPayload } from "@/services/api";
import { useAuthStore } from "@/stores/auth";

type ChecklistState = "complete" | "incomplete" | "unknown";

interface RestaurantProfile {
  name?: string;
  address?: string;
  city?: string;
  district?: string;
  businessHours?: Record<string, unknown>;
  isAvailable?: boolean;
  settings?: { allowGuestOrders?: boolean };
}

interface MenuPayload {
  menuItems?: Array<{ isAvailable?: boolean }>;
}

const { t } = useI18n();
const router = useRouter();
const authStore = useAuthStore();

const setupChecks = ref<Record<string, ChecklistState>>({});
const dismissed = ref(false);
const loaded = ref(false);

const checklist = computed(() => [
  {
    key: "profile",
    label: t("dashboard.setupChecklist.profile"),
    to: "/dashboard/settings",
    state: setupChecks.value.profile ?? "unknown",
  },
  {
    key: "menu",
    label: t("dashboard.setupChecklist.menu"),
    to: "/dashboard/menu",
    state: setupChecks.value.menu ?? "unknown",
  },
  {
    key: "tables",
    label: t("dashboard.setupChecklist.tables"),
    to: "/dashboard/seating/table-setup",
    state: setupChecks.value.tables ?? "unknown",
  },
  {
    key: "guest-orders",
    label: t("dashboard.setupChecklist.guestOrders"),
    hint: t("dashboard.setupChecklist.guestOrdersHint"),
    to: "/dashboard/settings?tab=orders",
    state: setupChecks.value.guestOrders ?? "unknown",
  },
  {
    key: "staff",
    label: t("dashboard.setupChecklist.staff"),
    to: "/dashboard/employees",
    state: setupChecks.value.staff ?? "unknown",
  },
]);

const openItems = computed(() =>
  checklist.value.filter((item) => item.state !== "complete"),
);
const doneItems = computed(() =>
  checklist.value.filter((item) => item.state === "complete"),
);

const storageKey = computed(() =>
  authStore.restaurantId
    ? `makanmasak:setup-checklist-dismissed:${authStore.restaurantId}`
    : "",
);

const showChecklist = computed(
  () =>
    authStore.user?.role === 1 &&
    authStore.hasRestaurantContext &&
    !dismissed.value &&
    // Adding employees is explicitly optional, so it cannot keep the card open.
    (!loaded.value ||
      checklist.value.some(
        (item) => item.key !== "staff" && item.state !== "complete",
      )),
);

function wasDismissed() {
  try {
    return Boolean(storageKey.value && localStorage.getItem(storageKey.value));
  } catch {
    // Storage may be blocked in a private or embedded browser context.
    return false;
  }
}

function dismiss() {
  try {
    if (storageKey.value) localStorage.setItem(storageKey.value, "1");
  } catch {
    // The in-memory dismissal still makes the current session predictable.
  }
  dismissed.value = true;
}

function listState(result: PromiseSettledResult<unknown>): ChecklistState {
  if (result.status === "rejected") return "unknown";

  return unwrapApiList<unknown>((result.value as { data: unknown }).data)
    .length > 0
    ? "complete"
    : "incomplete";
}

function profileIsComplete(profile: RestaurantProfile | null) {
  return Boolean(
    profile?.name?.trim() &&
    profile.address?.trim() &&
    profile.city?.trim() &&
    profile.district?.trim() &&
    !profile.address.startsWith("Onboarding GPS ") &&
    !profile.address.startsWith("Onboarding application ") &&
    !profile.district.startsWith("onboarding-") &&
    Object.keys(profile.businessHours ?? {}).length > 0,
  );
}

function navigate(to: string) {
  void router.push(to);
}

async function loadChecklist() {
  if (authStore.user?.role !== 1 || !authStore.restaurantId) return;

  dismissed.value = wasDismissed();
  if (dismissed.value) return;

  const restaurantId = authStore.restaurantId;
  const checks = await Promise.allSettled([
    api.get(`/restaurants/${restaurantId}`),
    api.get(`/menu/${restaurantId}?includeAll=true`),
    api.get("/tables", { restaurantId, limit: 1 }),
    api.get("/users", { restaurantId, limit: 100 }),
  ]);

  const profile =
    checks[0].status === "fulfilled"
      ? (unwrapApiPayload(
          (checks[0].value as { data: unknown }).data,
        ) as RestaurantProfile)
      : null;
  const menu =
    checks[1].status === "fulfilled"
      ? (unwrapApiPayload(
          (checks[1].value as { data: unknown }).data,
        ) as MenuPayload)
      : null;
  const staff =
    checks[3].status === "fulfilled"
      ? unwrapApiList<{ role: number }>(
          (checks[3].value as { data: unknown }).data,
        )
      : [];

  setupChecks.value = {
    profile:
      checks[0].status === "rejected"
        ? "unknown"
        : profileIsComplete(profile)
          ? "complete"
          : "incomplete",
    menu:
      checks[1].status === "rejected"
        ? "unknown"
        : menu?.menuItems?.some((item) => item.isAvailable === true)
          ? "complete"
          : "incomplete",
    tables: listState(checks[2]),
    guestOrders:
      checks[0].status === "rejected"
        ? "unknown"
        : profile?.isAvailable === true &&
            profile.settings?.allowGuestOrders !== false
          ? "complete"
          : "incomplete",
    staff:
      checks[3].status === "rejected"
        ? "unknown"
        : staff.some((user) => user.role >= 2 && user.role <= 4)
          ? "complete"
          : "incomplete",
  };
  loaded.value = true;
}

onMounted(() => {
  void loadChecklist();
});
</script>
