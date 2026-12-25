<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("auditLog.title") }}</h1>
        <p>{{ t("auditLog.description") }}</p>
      </div>
    </header>

    <section
      v-if="!restaurantId"
      data-testid="audit-no-restaurant"
      class="ui-panel ui-empty-state"
    >
      <BuildingStorefrontIcon aria-hidden="true" />
      <h2>{{ t("auditLog.noRestaurant") }}</h2>
    </section>

    <section v-else class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="ui-tabs">
          <button
            v-for="option in CATEGORIES"
            :key="option.labelKey"
            type="button"
            :data-testid="`audit-filter-${option.value ?? 'all'}`"
            :aria-pressed="category === option.value"
            @click="selectCategory(option.value)"
          >
            {{ t(option.labelKey) }}
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-2 text-sm text-ios-secondary">
            {{ t("auditLog.from") }}
            <input
              v-model="fromDate"
              type="date"
              data-testid="audit-filter-from"
              @change="load(1)"
            />
          </label>
          <label class="flex items-center gap-2 text-sm text-ios-secondary">
            {{ t("auditLog.to") }}
            <input
              v-model="toDate"
              type="date"
              data-testid="audit-filter-to"
              @change="load(1)"
            />
          </label>
        </div>
        <button
          v-if="hasFilters"
          type="button"
          data-testid="audit-filter-reset"
          class="btn-ghost btn-sm"
          @click="resetFilters"
        >
          {{ t("orders.filter.clear") }}
        </button>
      </div>

      <div
        v-if="isLoading && !logs.length"
        role="status"
        :aria-label="t('common.loading')"
        class="space-y-3 p-4 pt-0"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-14" />
      </div>

      <div
        v-else-if="errorMessage"
        role="alert"
        data-testid="audit-error"
        class="ui-empty-state"
      >
        <ExclamationTriangleIcon aria-hidden="true" />
        <p>{{ errorMessage }}</p>
        <button
          type="button"
          data-testid="audit-retry"
          class="btn-secondary mt-2"
          @click="load(page)"
        >
          {{ t("common.retry") }}
        </button>
      </div>

      <div
        v-else-if="logs.length === 0"
        data-testid="audit-empty"
        class="ui-empty-state"
      >
        <ClockIcon aria-hidden="true" />
        <h2>
          {{ hasFilters ? t("auditLog.filteredEmpty") : t("auditLog.empty") }}
        </h2>
        <p v-if="!hasFilters">{{ t("auditLog.emptyHint") }}</p>
      </div>

      <template v-else>
        <section v-for="day in days" :key="day.date">
          <h2
            data-testid="audit-day"
            class="border-t border-ios-separator px-4 pb-1 pt-4 text-base font-semibold"
          >
            {{ day.date }}
          </h2>
          <ul class="divide-y divide-ios-separator">
            <li
              v-for="entry in day.entries"
              :key="entry.id"
              data-testid="audit-entry"
              class="gap-6 px-4 py-3 text-sm sm:flex sm:justify-between"
            >
              <div class="min-w-0">
                <p class="break-words font-medium">{{ entry.headline }}</p>
                <dl v-if="entry.lines.length">
                  <div
                    v-for="line in entry.lines"
                    :key="line.field"
                    data-testid="audit-change"
                    class="flex flex-wrap gap-x-3"
                  >
                    <dt class="text-ios-secondary">{{ line.label }}</dt>
                    <dd class="min-w-0 break-words">
                      <template
                        v-for="(value, index) in line.values"
                        :key="index"
                      >
                        <template v-if="index">
                          <ArrowRightIcon
                            class="mx-1.5 inline h-4 w-4 text-ios-secondary"
                            aria-hidden="true"
                          />
                          <span class="sr-only">
                            {{ t("auditLog.changedTo") }}
                          </span>
                        </template>
                        {{ value }}
                      </template>
                    </dd>
                  </div>
                </dl>
                <p v-if="entry.reason" class="break-words text-ios-secondary">
                  {{ t("auditLog.reason", { reason: entry.reason }) }}
                </p>
              </div>
              <p
                class="mt-1 shrink-0 text-xs text-ios-secondary sm:mt-0 sm:text-end"
              >
                {{ entry.actor }}
                <span class="tabular-nums sm:block">
                  {{ formatTime(entry.createdAt) }}
                </span>
              </p>
            </li>
          </ul>
        </section>
      </template>

      <nav
        v-if="!isLoading && !errorMessage && (page > 1 || hasMore)"
        class="ui-toolbar justify-between border-t border-ios-separator p-4"
      >
        <p class="text-xs text-ios-secondary">
          {{ t("auditLog.page", { page }) }}
        </p>
        <div class="flex gap-2">
          <button
            type="button"
            data-testid="audit-prev"
            :disabled="page <= 1"
            class="btn-secondary btn-sm"
            @click="load(page - 1)"
          >
            {{ t("common.previousPage") }}
          </button>
          <button
            type="button"
            data-testid="audit-next"
            :disabled="!hasMore"
            class="btn-secondary btn-sm"
            @click="load(page + 1)"
          >
            {{ t("common.nextPage") }}
          </button>
        </div>
      </nav>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  ArrowRightIcon,
  BuildingStorefrontIcon,
  ClockIcon,
  ExclamationTriangleIcon,
} from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useAuthStore } from "@/stores/auth";
import {
  auditLogService,
  type AuditCategory,
  type AuditLog,
} from "@/services/auditLogService";
import {
  AUDIT_HIDDEN,
  auditChangeLines,
  type AuditChangeLine,
} from "@/utils/auditLogChanges";
import { extractApiErrorCode } from "@/utils/errorHandler";

const CATEGORIES: { value: AuditCategory | null; labelKey: string }[] = [
  { value: null, labelKey: "auditLog.categories.all" },
  { value: "orders", labelKey: "auditLog.categories.orders" },
  { value: "menu", labelKey: "auditLog.categories.menu" },
  { value: "shop", labelKey: "auditLog.categories.shop" },
  { value: "tables", labelKey: "auditLog.categories.tables" },
  { value: "coupons", labelKey: "auditLog.categories.coupons" },
  { value: "staff", labelKey: "auditLog.categories.staff" },
  { value: "payments", labelKey: "auditLog.categories.payments" },
  { value: "members", labelKey: "auditLog.categories.members" },
  { value: "logins", labelKey: "auditLog.categories.logins" },
];

const RESOURCE_KEYS: Record<string, string> = {
  orders: "auditLog.resources.order",
  menu_items: "auditLog.resources.menuItem",
  menu_item: "auditLog.resources.menuItem",
  categories: "auditLog.resources.category",
  option_groups: "auditLog.resources.optionGroup",
  option_choices: "auditLog.resources.optionChoice",
  restaurants: "auditLog.resources.restaurant",
  restaurant_service_items: "auditLog.resources.serviceItem",
  users: "auditLog.resources.staff",
  restaurant_customers: "auditLog.resources.member",
  logins: "auditLog.resources.staff",
  menu_item_recipes: "auditLog.resources.recipe",
  shop_payment_credentials: "auditLog.resources.paymentAccount",
  platform_integrations: "auditLog.resources.deliveryPlatform",
  cash_registers: "auditLog.resources.register",
  tables: "auditLog.resources.table",
  seats: "auditLog.resources.seat",
  coupons: "auditLog.resources.coupon",
  shift_templates: "auditLog.resources.shiftTemplate",
  employee_schedules: "auditLog.resources.schedule",
  leave_types: "auditLog.resources.leaveType",
  employee_leave_balances: "auditLog.resources.leaveBalance",
  reservation_slots: "auditLog.resources.reservationSlot",
  service_booking_slots: "auditLog.resources.serviceSlot",
};

const ORDER_EVENT_KEYS: Record<string, string> = {
  ORDER_CREATED: "auditLog.events.created",
  ORDER_ITEMS_ADDED: "auditLog.events.itemsAdded",
  ORDER_ITEM_REMOVED: "auditLog.events.itemRemoved",
  ORDER_ITEM_QUANTITY_CHANGED: "auditLog.events.itemQuantity",
  ORDER_DISCOUNT_APPLIED: "auditLog.events.discount",
  ORDER_STATUS_CHANGED: "auditLog.events.status",
  ORDER_CANCELLED: "auditLog.events.cancelled",
  ORDER_DELETED: "auditLog.events.deleted",
};

const EVENT_KEYS: Record<string, string> = {
  BATCH_CREATED: "auditLog.events.batchCreated",
  BALANCES_ACCRUED: "auditLog.events.accrued",
  COUPON_DISTRIBUTED: "auditLog.events.distributed",
};

const ACTION_KEYS: Record<string, string> = {
  login: "auditLog.events.login",
  login_failed: "auditLog.events.loginFailed",
  logout: "auditLog.events.logout",
  password_change: "auditLog.events.passwordChanged",
  user_archive: "auditLog.events.archived",
  user_restore: "auditLog.events.restored",
  record_delete: "auditLog.events.deleted",
  record_restore: "auditLog.events.restored",
  menu_create: "auditLog.events.created",
  menu_delete: "auditLog.events.deleted",
  menu_restore: "auditLog.events.restored",
  user_role_change: "auditLog.events.roleChanged",
  customer_pii_reveal: "auditLog.events.piiRevealed",
  customer_data_export: "auditLog.events.membersExported",
};

const ROLE_KEYS: Record<number, string> = {
  0: "header.roles.admin",
  1: "header.roles.owner",
  2: "header.roles.chef",
  3: "header.roles.service",
  4: "header.roles.cashier",
};

const { t } = useI18n();
const { formatCents } = useCurrency();
const { formatDate, formatTime, formatDateTime, startOfDay, endOfDay } =
  useDateFormatter();
const authStore = useAuthStore();
const restaurantId = computed(() => authStore.restaurantId);

const logs = ref<AuditLog[]>([]);
const page = ref(1);
const hasMore = ref(false);
const category = ref<AuditCategory | null>(null);
const fromDate = ref("");
const toDate = ref("");
const isLoading = ref(false);
const errorMessage = ref("");

const hasFilters = computed(
  () => category.value !== null || fromDate.value !== "" || toDate.value !== "",
);

/** `t` answers a missing key with the key itself. */
function tOr(key: string, fallback: string): string {
  const text = t(key);
  return text === key ? fallback : text;
}

function eventKey(log: AuditLog): string {
  const metadata = log.changes?.metadata;
  if (log.resource === "orders") {
    return (
      ORDER_EVENT_KEYS[String(metadata?.event)] ?? "auditLog.events.updated"
    );
  }
  if (log.action === "member_block_status_change") {
    return metadata?.to
      ? "auditLog.events.blocked"
      : "auditLog.events.unblocked";
  }
  const event = EVENT_KEYS[String(metadata?.event)];
  if (event) return event;
  // Service items share restaurant_update; which side exists tells them apart.
  if (log.changes?.after && !log.changes.before) {
    return "auditLog.events.created";
  }
  if (log.changes?.before && !log.changes.after) {
    return "auditLog.events.deleted";
  }
  return ACTION_KEYS[log.action] ?? "auditLog.events.updated";
}

const PROVIDER_NAMES: Record<string, string> = {
  tng: "Touch 'n Go eWallet",
  grabpay: "GrabPay",
  uber_eats: "Uber Eats",
  foodpanda: "Foodpanda",
};
const providerName = (name: string) => PROVIDER_NAMES[name] ?? name;

function headline(log: AuditLog): string {
  const key = RESOURCE_KEYS[log.resource];
  const resource = key ? t(key) : log.resource;
  const metadataName = log.changes?.metadata?.name;
  const ownName =
    typeof metadataName === "string" && log.resource !== "restaurants"
      ? providerName(metadataName)
      : null;
  // A roster entry is known by its employee and its day.
  const name =
    log.resource === "employee_schedules"
      ? [log.resourceLabel, ownName].filter(Boolean).join(" ")
      : (log.resourceLabel ?? ownName);
  return t(eventKey(log), {
    target: name ? t("auditLog.named", { resource, name }) : resource,
  });
}

function actorLabel({ action, actor }: AuditLog): string {
  if (action === "login_failed") return t("auditLog.unverified");
  if (!actor) return t("auditLog.system");
  if (actor.role === 0) return t("auditLog.platformAdmin");
  const role = ROLE_KEYS[actor.role] ? t(ROLE_KEYS[actor.role]) : "";
  return [actor.name, role].filter(Boolean).join(" · ");
}

/** null when the value has no short, readable form. */
function formatValue(field: string, value: unknown): string | null {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") {
    return value ? t("common.yes") : t("common.no");
  }
  if (value === AUDIT_HIDDEN) return null;
  if (typeof value === "object" || field.endsWith("Url")) return null;
  if (field === "discountPercentageBps") return `${Number(value) / 100}%`;
  // Slot tables keep this flag as 0 or 1.
  if (field === "isAvailable" && typeof value === "number") {
    return value ? t("common.yes") : t("common.no");
  }
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value)) {
    return formatDateTime(value);
  }
  // Ids: the old category may be gone, so there is no name to show for it.
  if (field === "categoryId" || field === "shopQrCode") return null;
  if (field.endsWith("Cents")) return formatCents(Number(value));
  if (field === "role") return t(ROLE_KEYS[Number(value)] ?? String(value));
  if (field === "status" || field === "environment") {
    return tOr(
      `auditLog.values.${value}`,
      tOr(`dashboard.recentOrdersPanel.status.${value}`, String(value)),
    );
  }
  return String(value);
}

/** Before and after, or one "edited" when either has no readable form. */
function lineValues(line: AuditChangeLine): string[] {
  const sides = (["before", "after"] as const)
    .filter((side) => side in line)
    .map((side) => formatValue(line.field, line[side]));
  return sides.some((side) => side === null)
    ? [t("auditLog.edited")]
    : (sides as string[]);
}

const entries = computed(() =>
  logs.value.map((log) => {
    const metadata = log.changes?.metadata;
    const itemName = metadata?.menuItemName;
    const reason =
      metadata?.reason ?? metadata?.notes ?? metadata?.blockedReason;
    return {
      id: log.id,
      createdAt: log.createdAt,
      headline: headline(log),
      actor: actorLabel(log),
      reason: typeof reason === "string" ? reason : "",
      lines: auditChangeLines(log).map((line) => ({
        field: line.field,
        label:
          line.field === "quantity" && typeof itemName === "string"
            ? itemName
            : tOr(`auditLog.fields.${line.field}`, t("auditLog.fields.other")),
        values: lineValues(line),
      })),
    };
  }),
);

/** The list arrives newest first, so one pass keeps the days in order. */
const days = computed(() => {
  const groups: { date: string; entries: typeof entries.value }[] = [];
  for (const entry of entries.value) {
    const date = formatDate(entry.createdAt);
    if (groups.at(-1)?.date !== date) groups.push({ date, entries: [] });
    groups.at(-1)!.entries.push(entry);
  }
  return groups;
});

/** The picked day in the viewer's own timezone, not UTC midnight. */
function dayEdge(value: string, edge: (date: Date) => Date) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  return edge(new Date(year, month - 1, day)).getTime();
}

let latestRequest = 0;

async function load(nextPage: number): Promise<void> {
  const id = restaurantId.value;
  // A slow answer to an earlier filter must not replace a newer one.
  const request = ++latestRequest;
  if (!id) return;

  page.value = nextPage;
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const result = await auditLogService.list(id, {
      page: nextPage,
      category: category.value ?? undefined,
      from: dayEdge(fromDate.value, startOfDay),
      to: dayEdge(toDate.value, endOfDay),
    });
    if (request !== latestRequest) return;
    logs.value = result.logs;
    hasMore.value = result.hasMore;
  } catch (cause) {
    if (request !== latestRequest) return;
    errorMessage.value =
      extractApiErrorCode(cause) === "FORBIDDEN"
        ? t("auditLog.forbidden")
        : t("auditLog.loadFailed");
  } finally {
    if (request === latestRequest) isLoading.value = false;
  }
}

function selectCategory(value: AuditCategory | null): void {
  category.value = value;
  void load(1);
}

function resetFilters(): void {
  category.value = null;
  fromDate.value = "";
  toDate.value = "";
  void load(1);
}

watch(
  restaurantId,
  () => {
    logs.value = [];
    void load(1);
  },
  { immediate: true },
);
</script>
