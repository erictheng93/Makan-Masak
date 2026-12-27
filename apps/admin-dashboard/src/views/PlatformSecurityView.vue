<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("pages.platformSecurity") }}</h1>
        <p>{{ t("platformSecurity.description") }}</p>
      </div>
    </header>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <select
          v-model="type"
          data-testid="security-type"
          :aria-label="t('platformSecurity.columns.event')"
          @change="load(1)"
        >
          <option value="">{{ t("platformSecurity.allEvents") }}</option>
          <option
            v-for="option in SECURITY_EVENT_TYPES"
            :key="option"
            :value="option"
          >
            {{ t(`platformSecurity.types.${option}`) }}
          </option>
        </select>
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-2 text-sm text-ios-secondary">
            {{ t("auditLog.from") }}
            <input
              v-model="fromDate"
              type="date"
              data-testid="security-from"
              @change="load(1)"
            />
          </label>
          <label class="flex items-center gap-2 text-sm text-ios-secondary">
            {{ t("auditLog.to") }}
            <input
              v-model="toDate"
              type="date"
              data-testid="security-to"
              @change="load(1)"
            />
          </label>
        </div>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-ghost btn-sm"
          @click="resetFilters"
        >
          {{ t("orders.filter.clear") }}
        </button>
      </div>

      <div
        v-if="isLoading && !events.length"
        role="status"
        :aria-label="t('common.loading')"
        class="space-y-3 p-4 pt-0"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="failed"
        data-testid="security-error"
        :title="t('platformSecurity.loadFailed')"
        @retry="load(page)"
      />

      <div
        v-else-if="!events.length"
        data-testid="security-empty"
        class="ui-empty-state"
      >
        <ShieldCheckIcon aria-hidden="true" />
        <h2>
          {{
            hasFilters
              ? t("auditLog.filteredEmpty")
              : t("platformSecurity.empty")
          }}
        </h2>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="(event, index) in events"
          :key="index"
          data-testid="security-event"
          :data-type="event.type"
          class="p-4 text-sm"
        >
          <div class="flex items-center justify-between gap-3">
            <span :class="badge(event)">
              {{ t(`platformSecurity.types.${event.type}`) }}
            </span>
            <span class="shrink-0 text-xs tabular-nums text-ios-secondary">
              {{ formatDateTime(event.timestamp) }}
            </span>
          </div>
          <p class="mt-2 break-words font-medium">{{ account(event) }}</p>
          <p v-if="event.restaurantName" class="break-words text-ios-secondary">
            {{ event.restaurantName }}
          </p>
          <p class="break-all tabular-nums text-ios-secondary">
            {{ event.ipAddress ?? "—" }}
          </p>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("platformSecurity.columns.time") }}</th>
              <th>{{ t("platformSecurity.columns.event") }}</th>
              <th>{{ t("platformSecurity.columns.account") }}</th>
              <th>{{ t("platformSecurity.columns.ip") }}</th>
              <th>{{ t("platformSecurity.columns.device") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(event, index) in events"
              :key="index"
              data-testid="security-event"
              :data-type="event.type"
            >
              <td class="whitespace-nowrap tabular-nums text-ios-secondary">
                {{ formatDateTime(event.timestamp) }}
              </td>
              <td>
                <span :class="badge(event)">
                  {{ t(`platformSecurity.types.${event.type}`) }}
                </span>
              </td>
              <td>
                <div class="font-medium">{{ account(event) }}</div>
                <div v-if="event.restaurantName" class="text-ios-secondary">
                  {{ event.restaurantName }}
                </div>
              </td>
              <td class="whitespace-nowrap tabular-nums">
                {{ event.ipAddress ?? "—" }}
              </td>
              <td
                class="max-w-64 truncate text-ios-secondary"
                :title="event.userAgent"
              >
                {{ event.userAgent ?? "—" }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <nav
        v-if="!failed && (page > 1 || hasMore)"
        class="ui-toolbar justify-between border-t border-ios-separator p-4"
      >
        <p class="text-xs text-ios-secondary">
          {{ t("auditLog.page", { page }) }}
        </p>
        <div class="flex gap-2">
          <button
            type="button"
            data-testid="security-prev"
            :disabled="isLoading || page <= 1"
            class="btn-secondary btn-sm"
            @click="load(page - 1)"
          >
            {{ t("common.previousPage") }}
          </button>
          <button
            type="button"
            data-testid="security-next"
            :disabled="isLoading || !hasMore"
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
import { computed, ref } from "vue";
import { ShieldCheckIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { dayEdge, useDateFormatter } from "@/composables/useDateFormatter";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import {
  SECURITY_EVENT_TYPES,
  securityEventsService,
  type SecurityEvent,
  type SecurityEventType,
} from "@/services/securityEventsService";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const PAGE_SIZE = 50;

const { t } = useI18n();
const { formatDateTime, startOfDay, endOfDay } = useDateFormatter();
const isCompact = useIsCompactViewport();

const events = ref<SecurityEvent[]>([]);
const page = ref(1);
const type = ref<SecurityEventType | "">("");
const fromDate = ref("");
const toDate = ref("");
const isLoading = ref(false);
const failed = ref(false);

const hasFilters = computed(() =>
  Boolean(type.value || fromDate.value || toDate.value),
);
const hasMore = computed(() => events.value.length === PAGE_SIZE);

function badge({ type: kind }: SecurityEvent): string {
  if (kind === "ACCOUNT_LOCKED") return "badge badge-danger";
  if (kind === "LOGIN_FAILED") return "badge badge-warning";
  return "badge";
}

function account(event: SecurityEvent): string {
  if (event.username) return event.username;
  // A lockout by IP names no account either, but says nothing about one.
  return event.type === "LOGIN_FAILED"
    ? t("platformSecurity.unknownAccount")
    : "—";
}

let latestRequest = 0;

async function load(nextPage: number): Promise<void> {
  // A slow answer to an earlier filter must not replace a newer one.
  const request = ++latestRequest;
  page.value = nextPage;
  isLoading.value = true;
  failed.value = false;
  try {
    const result = await securityEventsService.list({
      page: nextPage,
      limit: PAGE_SIZE,
      type: type.value || undefined,
      startDate: dayEdge(fromDate.value, startOfDay)?.toISOString(),
      endDate: dayEdge(toDate.value, endOfDay)?.toISOString(),
    });
    if (request === latestRequest) events.value = result;
  } catch {
    if (request === latestRequest) failed.value = true;
  } finally {
    if (request === latestRequest) isLoading.value = false;
  }
}

function resetFilters(): void {
  type.value = "";
  fromDate.value = "";
  toDate.value = "";
  void load(1);
}

void load(1);
</script>
