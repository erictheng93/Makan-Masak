<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("subscriptions.title") }}</h1>
      <button type="button" class="btn-primary" @click="showCreateModal = true">
        <Plus class="h-4 w-4" aria-hidden="true" />
        {{ t("subscriptions.addSubscription") }}
      </button>
      <p>{{ t("subscriptions.subtitle") }}</p>
    </header>

    <div class="ui-tabs">
      <button
        v-for="tab in ['subscriptions', 'usage'] as const"
        :key="tab"
        type="button"
        :aria-pressed="activeTab === tab"
        @click="activeTab = tab"
      >
        {{ t(`subscriptions.tabs.${tab}`) }}
      </button>
    </div>

    <UsageTab v-if="activeTab === 'usage'" :subscriptions="subscriptions" />

    <section v-else-if="errorMessage" class="ui-panel">
      <LoadError
        :title="t('subscriptions.loadError')"
        :hint="errorMessage"
        @retry="loadSubscriptions"
      />
    </section>

    <div
      v-else-if="isLoading && !subscriptions.length"
      class="space-y-3"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 4" :key="n" class="ui-skeleton h-20" />
    </div>

    <section v-else-if="subscriptions.length === 0" class="ui-panel">
      <div class="ui-empty-state">
        <CreditCard aria-hidden="true" />
        <h2>{{ t("subscriptions.empty") }}</h2>
      </div>
    </section>

    <template v-else>
      <dl class="ui-stat-strip">
        <div
          v-for="stat in stats"
          :key="stat.key"
          class="ui-stat"
          :data-testid="`subscription-stat-${stat.key}`"
        >
          <dt>{{ t(`subscriptions.stats.${stat.key}`) }}</dt>
          <dd
            class="ui-stat-value"
            :class="stat.attention && stat.value > 0 && 'text-ios-orange'"
          >
            {{ stat.value }}
          </dd>
        </div>
      </dl>

      <section class="ui-panel">
        <div class="ui-toolbar p-4">
          <div class="relative min-w-60 flex-1">
            <Search
              class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
              aria-hidden="true"
            />
            <input
              v-model="filters.search"
              type="search"
              :aria-label="t('subscriptions.searchPlaceholder')"
              :placeholder="t('subscriptions.searchPlaceholder')"
              class="w-full pl-10"
            />
          </div>
          <select
            v-model="filters.plan"
            data-testid="subscription-filter-plan"
            :aria-label="t('subscriptions.form.planTier')"
          >
            <option value="">{{ t("subscriptions.filters.allPlans") }}</option>
            <option v-for="tier in planTiers" :key="tier" :value="tier">
              {{ t(`subscriptions.plans.${tier}`) }}
            </option>
          </select>
          <select
            v-model="filters.status"
            data-testid="subscription-filter-status"
            :aria-label="t('subscriptions.filters.status')"
          >
            <option value="">
              {{ t("subscriptions.filters.allStatuses") }}
            </option>
            <option value="active">{{ t("subscriptions.active") }}</option>
            <option value="inactive">{{ t("subscriptions.inactive") }}</option>
          </select>
        </div>

        <div v-if="!filteredSubscriptions.length" class="ui-empty-state">
          <CreditCard aria-hidden="true" />
          <h2>{{ t("subscriptions.noMatches") }}</h2>
          <button
            type="button"
            class="btn-secondary mt-2"
            @click="clearFilters"
          >
            {{ t("subscriptions.clearFilters") }}
          </button>
        </div>

        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li
            v-for="sub in filteredSubscriptions"
            :key="sub.id"
            data-testid="subscription-row"
            class="flex flex-col gap-3 p-4 lg:flex-row lg:items-center"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]"
                >
                  {{ shopLabel(sub.restaurantId) }}
                </span>
                <span class="badge">
                  {{ t(`subscriptions.plans.${sub.planTier}`) }}
                </span>
                <span v-if="!sub.isActive" class="badge badge-danger">
                  {{ t("subscriptions.inactive") }}
                </span>
              </div>
              <p
                v-if="sub.planTier === 'trial' && sub.trialEndsAt"
                class="mt-1 text-xs"
                :class="
                  (trialDaysLeft(sub) ?? 1) <= 0
                    ? 'font-semibold text-ios-red'
                    : (trialDaysLeft(sub) ?? 99) <= TRIAL_ENDING_SOON_DAYS
                      ? 'text-ios-orange'
                      : 'text-ios-secondary'
                "
              >
                {{ t("subscriptions.trialEndsAt") }}
                {{ formatDate(sub.trialEndsAt) }}
                {{
                  (trialDaysLeft(sub) ?? 1) <= 0
                    ? t("subscriptions.trialExpired")
                    : t("subscriptions.trialDaysLeft", {
                        days: trialDaysLeft(sub) ?? 0,
                      })
                }}
              </p>
              <p
                v-else-if="sub.billingCycleEndAt"
                class="mt-1 text-xs text-ios-secondary"
              >
                {{ t("subscriptions.billingUntil") }}
                {{ formatDate(sub.billingCycleEndAt) }}
              </p>
              <p
                v-if="sub.pendingPlanTier && sub.pendingEffectiveAt"
                class="mt-1 text-xs text-ios-orange"
                data-testid="subscription-pending"
              >
                {{
                  t("subscriptions.pendingChange", {
                    date: formatDate(sub.pendingEffectiveAt),
                    plan: t(`subscriptions.plans.${sub.pendingPlanTier}`),
                  })
                }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-3 lg:shrink-0">
              <button
                type="button"
                class="btn-secondary"
                :data-testid="`subscription-modules-${sub.restaurantId}`"
                @click="moduleShopId = sub.restaurantId"
              >
                {{
                  t("subscriptions.moduleCount", {
                    count: enabledCount(sub),
                    total: allModules.length,
                  })
                }}
              </button>
              <select
                :aria-label="`${shopLabel(sub.restaurantId)} / ${t('subscriptions.form.planTier')}`"
                :value="sub.planTier"
                :disabled="updatingPlan[sub.restaurantId]"
                @change="onPlanChange(sub, $event)"
              >
                <!-- A shop cannot return to trial; shown only as the current value. -->
                <option
                  v-for="tier in planTiers"
                  :key="tier"
                  :value="tier"
                  :disabled="tier === 'trial'"
                >
                  {{ t(`subscriptions.plans.${tier}`) }}
                </option>
              </select>
              <label class="ms-auto flex min-h-11 items-center gap-2 text-sm">
                {{
                  sub.isActive
                    ? t("subscriptions.active")
                    : t("subscriptions.inactive")
                }}
                <input
                  type="checkbox"
                  role="switch"
                  class="ui-switch"
                  :aria-label="`${shopLabel(sub.restaurantId)} / ${t('subscriptions.active')}`"
                  :checked="sub.isActive"
                  :disabled="updatingStatus[sub.restaurantId]"
                  @change="onToggleActive(sub, $event)"
                />
              </label>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <AppDialog
      :open="moduleShop !== undefined"
      :title="
        moduleShop
          ? t('subscriptions.modulesTitle', {
              shop: shopLabel(moduleShop.restaurantId),
            })
          : ''
      "
      @close="moduleShopId = null"
    >
      <ul v-if="moduleShop" class="divide-y divide-ios-separator">
        <li
          v-for="moduleKey in allModules"
          :key="moduleKey"
          :data-testid="`subscription-module-${moduleKey}`"
        >
          <label class="flex min-h-14 items-center justify-between gap-3">
            <span class="min-w-0">
              <span class="block text-sm font-medium">
                {{ t(`subscriptions.moduleNames.${moduleKey}`) }}
              </span>
              <span class="block text-xs text-ios-secondary">
                {{
                  t(
                    `subscriptions.moduleSource.${moduleSource(moduleShop, moduleKey)}`,
                  )
                }}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              class="ui-switch"
              :checked="moduleShop.effectiveModules[moduleKey] ?? false"
              :disabled="!!updatingModules[moduleShop.restaurantId]"
              @change="onToggleModule(moduleShop, moduleKey, $event)"
            />
          </label>
        </li>
      </ul>
    </AppDialog>

    <AppDialog
      :open="showCreateModal"
      :title="t('subscriptions.addSubscription')"
      size="sm"
      form
      persistent
      @close="closeCreateModal"
      @submit="onCreateSubscription"
    >
      <div class="space-y-4">
        <div>
          <label class="label" for="subscription-restaurant-id">
            {{ t("subscriptions.form.restaurantId") }}
          </label>
          <input
            id="subscription-restaurant-id"
            v-model="createForm.restaurantId"
            type="text"
            required
            :placeholder="t('subscriptions.form.restaurantIdPlaceholder')"
            :aria-invalid="!!createError"
            :aria-describedby="createError ? 'subscription-error' : undefined"
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="subscription-plan">
            {{ t("subscriptions.form.planTier") }}
          </label>
          <select
            id="subscription-plan"
            v-model="createForm.planTier"
            class="w-full"
          >
            <option v-for="tier in planTiers" :key="tier" :value="tier">
              {{ t(`subscriptions.plans.${tier}`) }}
            </option>
          </select>
        </div>
        <div v-if="createForm.planTier === 'trial'">
          <label class="label" for="subscription-trial-end">
            {{ t("subscriptions.form.trialEndsAt") }}
          </label>
          <input
            id="subscription-trial-end"
            v-model="createForm.trialEndsAt"
            type="date"
            class="w-full"
          />
        </div>
        <p
          v-if="createError"
          id="subscription-error"
          class="ui-field-error"
          role="alert"
        >
          {{ createError }}
        </p>
      </div>

      <template #footer>
        <button type="button" class="btn-secondary" @click="closeCreateModal">
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn-primary" :disabled="isCreating">
          {{
            isCreating
              ? t("subscriptions.form.creating")
              : t("subscriptions.form.create")
          }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from "vue";
import { useToast } from "vue-toastification";
import { CreditCard, Plus, Search } from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import {
  subscriptionService,
  type Subscription,
  type PlanTier,
} from "@/services/subscriptionService";
import { planService, type PlanImpact } from "@/services/planService";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { extractApiErrorCode, markErrorHandled } from "@/utils/errorHandler";
import { useRowWrites } from "@/composables/useRowWrites";
import UsageTab from "@/components/billing/UsageTab.vue";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const { t } = useI18n();
const { formatDate } = useDateFormatter();
const toast = useToast();
const { confirm } = useConfirmModal();

// ─── State ────────────────────────────────────────────────────────────────────

const subscriptions = ref<Subscription[]>([]);
const isLoading = ref(false);
const errorMessage = ref<string | null>(null);
const activeTab = ref<"subscriptions" | "usage">("subscriptions");

// Per-row updating states (keyed by restaurantId)
const updatingModules = reactive<Record<string, string | false>>({});
const updatingStatus = reactive<Record<string, boolean>>({});
const updatingPlan = reactive<Record<string, boolean>>({});

const writes = useRowWrites<string>();

// Create modal
const showCreateModal = ref(false);
const isCreating = ref(false);
const createError = ref<string | null>(null);
const createForm = reactive({
  restaurantId: "",
  planTier: "trial" as PlanTier,
  trialEndsAt: "",
});

// The shop whose modules dialog is open, by id so it follows row replacements.
const moduleShopId = ref<string | null>(null);
const moduleShop = computed(() =>
  subscriptions.value.find((s) => s.restaurantId === moduleShopId.value),
);

// Shop names, keyed by restaurant id. The subscription list carries ids only.
const restaurantNames = ref<Record<string, string | null>>({});
const filters = reactive({
  search: "",
  plan: "" as PlanTier | "",
  status: "" as "active" | "inactive" | "",
});

// ─── Constants ────────────────────────────────────────────────────────────────

const planTiers: PlanTier[] = ["trial", "basic", "pro", "enterprise"];

const allModules = [
  "menu_management",
  "table_management",
  "online_ordering",
  "kitchen_display",
  "receipt_printing",
  "coupons",
  "reservations",
  "analytics",
  "pos",
  "ai_analytics",
  "platform_integration",
  "loyalty",
  "inventory",
  "staff_management",
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_ENDING_SOON_DAYS = 7;

// ─── Overview and filters ─────────────────────────────────────────────────────

/** Whole days until the trial ends; 0 or less once it has. Null off trial. */
function trialDaysLeft(sub: Subscription): number | null {
  if (sub.planTier !== "trial" || !sub.trialEndsAt) return null;
  return Math.ceil((Date.parse(sub.trialEndsAt) - Date.now()) / DAY_MS);
}

const stats = computed(() => {
  const subs = subscriptions.value;
  const count = (test: (sub: Subscription) => boolean) =>
    subs.filter(test).length;
  return [
    { key: "total", value: subs.length },
    { key: "active", value: count((s) => s.isActive) },
    { key: "trial", value: count((s) => s.planTier === "trial") },
    {
      key: "trialEndingSoon",
      value: count(
        (s) => (trialDaysLeft(s) ?? Infinity) <= TRIAL_ENDING_SOON_DAYS,
      ),
      attention: true,
    },
    {
      key: "pendingDowngrade",
      value: count((s) => !!s.pendingPlanTier),
      attention: true,
    },
    { key: "inactive", value: count((s) => !s.isActive), attention: true },
  ];
});

const filteredSubscriptions = computed(() => {
  const query = filters.search.trim().toLowerCase();
  return subscriptions.value.filter(
    (sub) =>
      (!filters.plan || sub.planTier === filters.plan) &&
      (!filters.status || sub.isActive === (filters.status === "active")) &&
      (!query ||
        sub.restaurantId.toLowerCase().includes(query) ||
        (restaurantNames.value[sub.restaurantId] ?? "")
          .toLowerCase()
          .includes(query)),
  );
});

function clearFilters() {
  filters.search = "";
  filters.plan = "";
  filters.status = "";
}

function enabledCount(sub: Subscription): number {
  return allModules.filter((key) => sub.effectiveModules[key]).length;
}

/** An override is what someone set by hand; without one the plan decides. */
function moduleSource(sub: Subscription, moduleKey: string) {
  const override = sub.moduleOverrides[moduleKey];
  if (override === undefined)
    return sub.effectiveModules[moduleKey] ? "included" : "notIncluded";
  return override ? "manualOn" : "manualOff";
}

function shopLabel(restaurantId: string): string {
  return restaurantNames.value[restaurantId] ?? truncateId(restaurantId);
}

// ─── Data loading ─────────────────────────────────────────────────────────────

async function loadSubscriptions() {
  isLoading.value = true;
  errorMessage.value = null;
  try {
    subscriptions.value = await writes.read(() => subscriptionService.getAll());
    // Mutation responses omit the joined name. Keep it across row replacements.
    restaurantNames.value = Object.fromEntries(
      subscriptions.value.map((sub) => [
        sub.restaurantId,
        sub.restaurantName ?? null,
      ]),
    );
  } catch (err: unknown) {
    errorMessage.value = resolveUserFacingError(err, t, {
      fallbackKey: "subscriptions.loadError",
    }).message;
  } finally {
    isLoading.value = false;
  }
}

// ─── Module toggle ────────────────────────────────────────────────────────────

async function onToggleModule(
  sub: Subscription,
  moduleKey: string,
  event: Event,
) {
  // The switch is one-way bound: put it back until the change is confirmed.
  const input = event.target as HTMLInputElement;
  const turnOn = input.checked;
  input.checked = !turnOn;
  if (updatingModules[sub.restaurantId]) return;

  const copy = turnOn ? "enableModule" : "disableModule";
  const confirmed = await confirm({
    type: turnOn ? "warning" : "danger",
    title: t(`subscriptions.${copy}.title`),
    message: t(`subscriptions.${copy}.message`, {
      shop: shopLabel(sub.restaurantId),
      module: t(`subscriptions.moduleNames.${moduleKey}`),
    }),
    confirmLabel: t(`subscriptions.${copy}.title`),
  });
  if (!confirmed) return;

  // The row may have been replaced while the dialog was open or the request
  // was out, so it is looked up by id every time.
  const { restaurantId } = sub;
  const row = () =>
    subscriptions.value.find((s) => s.restaurantId === restaurantId);
  const before = row();
  if (!before || updatingModules[restaurantId]) return;

  const previous = before.moduleOverrides[moduleKey];
  const currentValue = before.effectiveModules[moduleKey] ?? false;
  const newOverrides = {
    ...before.moduleOverrides,
    [moduleKey]: !currentValue,
  };
  before.moduleOverrides = newOverrides;
  before.effectiveModules = {
    ...before.effectiveModules,
    [moduleKey]: !currentValue,
  };

  updatingModules[restaurantId] = moduleKey;
  try {
    const updated = await writes.track(() =>
      subscriptionService.updateModules(restaurantId, newOverrides),
    );
    const target = row();
    if (target) {
      target.moduleOverrides = updated.moduleOverrides;
      target.effectiveModules = updated.effectiveModules;
    }
  } catch (err: unknown) {
    const target = row();
    if (target && target.moduleOverrides[moduleKey] === !currentValue) {
      const overrides = { ...target.moduleOverrides };
      if (previous === undefined) delete overrides[moduleKey];
      else overrides[moduleKey] = previous;
      target.moduleOverrides = overrides;
      target.effectiveModules = {
        ...target.effectiveModules,
        [moduleKey]: currentValue,
      };
    }
    markErrorHandled(err);
    toast.error(
      resolveUserFacingError(err, t, { fallbackKey: "errors.saveFailed" })
        .message,
    );
  } finally {
    updatingModules[restaurantId] = false;
  }
}

// ─── Plan change ──────────────────────────────────────────────────────────────

// Same refusals, same copy as the owner's plan page.
const PLAN_ERROR_KEYS: Record<string, string> = {
  PLAN_UNCHANGED: "billing.errors.unchanged",
  PLAN_TRIAL_NOT_REENTERABLE: "billing.errors.trialNotReenterable",
  PLAN_NOT_AVAILABLE_IN_REGION: "billing.errors.notInRegion",
  PLAN_CHANGE_BLOCKED_OPEN_SHIFT: "billing.errors.openShift",
  PLAN_CHANGE_CONFLICT: "billing.errors.conflict",
};

function buildPlanConfirm(
  sub: Subscription,
  planTier: PlanTier,
  impact: PlanImpact,
) {
  const sentence = (item: PlanImpact["items"][number]) =>
    t(`billing.impact.${item.key}`, { count: item.count });
  // An admin change is always immediate, so an open cash shift always blocks.
  const blocking = impact.items.filter((i) => i.key === "open_cash_shift");
  const notes = impact.items.filter((i) => i.key !== "open_cash_shift");

  const sections = [];
  if (impact.lostModules.length) {
    sections.push({
      heading: t("billing.confirm.lost"),
      items: impact.lostModules.map((m) => t(`subscriptions.moduleNames.${m}`)),
    });
  }
  if (sub.pendingPlanTier) {
    sections.push({
      heading: t("subscriptions.stats.pendingDowngrade"),
      items: [t("subscriptions.confirm.pendingDropped")],
      caution: true,
    });
  }
  if (blocking.length) {
    sections.push({
      heading: t("billing.confirm.blocking"),
      items: blocking.map(sentence),
      blocking: true,
    });
  }
  if (notes.length) {
    sections.push({
      heading: t("billing.confirm.impact"),
      items: notes.map(sentence),
    });
  }

  return {
    type: impact.lostModules.length
      ? ("danger" as const)
      : ("warning" as const),
    title: t("billing.confirm.title", {
      plan: t(`subscriptions.plans.${planTier}`),
    }),
    message: `${shopLabel(sub.restaurantId)} — ${t("billing.confirm.effectiveNow")}`,
    confirmLabel: t("billing.confirm.confirmChange"),
    sections,
    confirmDisabled: blocking.length > 0,
  };
}

async function onPlanChange(sub: Subscription, event: Event) {
  const select = event.target as HTMLSelectElement;
  const planTier = select.value as PlanTier;
  // The select is one-way bound, so nothing puts it back on cancel or failure.
  select.value = sub.planTier;
  if (planTier === sub.planTier || updatingPlan[sub.restaurantId]) return;

  updatingPlan[sub.restaurantId] = true;
  try {
    const impact = await planService.getImpact(planTier, sub.restaurantId);
    if (!(await confirm(buildPlanConfirm(sub, planTier, impact)))) return;

    const updated = await subscriptionService.changePlan(
      sub.restaurantId,
      planTier,
      sub.planTier,
    );
    const idx = subscriptions.value.findIndex(
      (s) => s.restaurantId === sub.restaurantId,
    );
    if (idx !== -1) subscriptions.value[idx] = updated;
    toast.success(
      t("subscriptions.planChanged", {
        plan: t(`subscriptions.plans.${planTier}`),
      }),
    );
  } catch (err: unknown) {
    markErrorHandled(err);
    const key = PLAN_ERROR_KEYS[extractApiErrorCode(err) ?? ""];
    toast.error(
      key
        ? t(key)
        : resolveUserFacingError(err, t, {
            fallbackKey: "subscriptions.planChangeError",
          }).message,
    );
    // Someone else moved the plan: show what is true now.
    if (key === PLAN_ERROR_KEYS.PLAN_CHANGE_CONFLICT) void loadSubscriptions();
  } finally {
    updatingPlan[sub.restaurantId] = false;
  }
}

// ─── Kill switch ──────────────────────────────────────────────────────────────

async function onToggleActive(sub: Subscription, event: Event) {
  const input = event.target as HTMLInputElement;
  const activate = input.checked;
  input.checked = sub.isActive;
  if (
    !activate &&
    !(await confirm({
      type: "danger",
      title: t("subscriptions.confirmDeactivateTitle"),
      message: t("subscriptions.deactivateMessage", {
        shop: shopLabel(sub.restaurantId),
      }),
      confirmLabel: t("subscriptions.deactivate"),
    }))
  )
    return;
  await setShopActive(sub.restaurantId, activate);
}

async function setShopActive(restaurantId: string, isActive: boolean) {
  updatingStatus[restaurantId] = true;
  try {
    const updated = await subscriptionService.setActive(restaurantId, isActive);
    const idx = subscriptions.value.findIndex(
      (s) => s.restaurantId === restaurantId,
    );
    if (idx !== -1) subscriptions.value[idx] = updated;
  } finally {
    updatingStatus[restaurantId] = false;
  }
}

// ─── Create modal ─────────────────────────────────────────────────────────────

function closeCreateModal() {
  showCreateModal.value = false;
  createError.value = null;
  createForm.restaurantId = "";
  createForm.planTier = "trial";
  createForm.trialEndsAt = "";
}

async function onCreateSubscription() {
  createError.value = null;
  if (!createForm.restaurantId.trim()) {
    createError.value = t("subscriptions.form.restaurantIdRequired");
    return;
  }

  isCreating.value = true;
  try {
    await subscriptionService.create({
      restaurantId: createForm.restaurantId.trim(),
      planTier: createForm.planTier,
      ...(createForm.planTier === "trial" && createForm.trialEndsAt
        ? { trialEndsAt: new Date(createForm.trialEndsAt).toISOString() }
        : {}),
    });
    await loadSubscriptions();
    closeCreateModal();
  } catch (err: unknown) {
    createError.value = resolveUserFacingError(err, t, {
      fallbackKey: "subscriptions.form.createError",
    }).message;
  } finally {
    isCreating.value = false;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function truncateId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

onMounted(loadSubscriptions);
</script>
