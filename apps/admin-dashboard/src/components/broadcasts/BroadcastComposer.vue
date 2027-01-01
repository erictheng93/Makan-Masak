<template>
  <div class="space-y-6">
    <!-- Compose -->
    <section class="ui-panel space-y-4 p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-base font-semibold">
          {{ t("broadcasts.compose.heading") }}
        </h2>
        <span
          data-testid="broadcast-quota"
          class="badge"
          :class="remainingQuota > 0 ? 'badge-info' : 'badge-warning'"
        >
          {{
            remainingQuota > 0
              ? t("broadcasts.quota.remaining", {
                  remaining: remainingQuota,
                  limit: quotaLimit,
                })
              : t("broadcasts.quota.exhausted")
          }}
        </span>
      </div>

      <div>
        <div class="flex items-baseline justify-between gap-2">
          <label class="label" :for="`${id}-title`">
            {{ t("broadcasts.compose.titleLabel") }}
          </label>
          <span
            :id="`${id}-title-count`"
            data-testid="broadcast-title-counter"
            class="text-xs tabular-nums text-ios-secondary"
          >
            {{ title.length }} / {{ TITLE_MAX }}
          </span>
        </div>
        <input
          :id="`${id}-title`"
          v-model="title"
          data-testid="broadcast-title"
          type="text"
          :maxlength="TITLE_MAX"
          :placeholder="t('broadcasts.compose.titlePlaceholder')"
          :aria-describedby="`${id}-title-count`"
          class="w-full"
        />
      </div>

      <div>
        <div class="flex items-baseline justify-between gap-2">
          <label class="label" :for="`${id}-body`">
            {{ t("broadcasts.compose.bodyLabel") }}
          </label>
          <span
            :id="`${id}-body-count`"
            data-testid="broadcast-body-counter"
            class="text-xs tabular-nums text-ios-secondary"
          >
            {{ body.length }} / {{ BODY_MAX }}
          </span>
        </div>
        <textarea
          :id="`${id}-body`"
          v-model="body"
          data-testid="broadcast-body"
          rows="3"
          :maxlength="BODY_MAX"
          :placeholder="t('broadcasts.compose.bodyPlaceholder')"
          :aria-describedby="`${id}-body-count`"
          class="w-full"
        />
      </div>

      <div>
        <label class="label" :for="`${id}-url`">
          {{ t("broadcasts.compose.urlLabel") }}
        </label>
        <input
          :id="`${id}-url`"
          v-model="url"
          data-testid="broadcast-url"
          type="text"
          maxlength="2048"
          :placeholder="t('broadcasts.compose.urlPlaceholder')"
          :aria-describedby="urlInvalid ? `${id}-url-error` : `${id}-url-hint`"
          :aria-invalid="urlInvalid"
          class="w-full"
        />
        <p
          v-if="urlInvalid"
          :id="`${id}-url-error`"
          data-testid="broadcast-url-error"
          class="ui-field-error"
          role="alert"
        >
          {{ t("broadcasts.compose.urlInvalid") }}
        </p>
        <p :id="`${id}-url-hint`" class="mt-1 text-xs text-ios-secondary">
          {{ t("broadcasts.compose.urlHint") }}
        </p>
      </div>

      <!-- Restaurant scope only: the market route drops this flag rather than
           defaulting it, so offering the control in market mode would give the
           operator a switch whose two positions do the same thing. -->
      <label
        v-if="scopeType === 'restaurant'"
        class="flex items-center justify-between gap-4"
      >
        <span>
          <span class="block text-sm font-medium">
            {{ t("broadcasts.compose.includeMarket") }}
          </span>
          <span class="block text-xs leading-relaxed text-ios-secondary">
            {{ t("broadcasts.compose.includeMarketHint") }}
          </span>
        </span>
        <input
          v-model="includeMarketFollowers"
          data-testid="broadcast-include-market"
          type="checkbox"
          role="switch"
          class="ui-switch"
        />
      </label>

      <p
        v-if="rateLimitMessage"
        data-testid="broadcast-rate-limited"
        class="text-sm text-ios-orange"
        role="alert"
      >
        {{ rateLimitMessage }}
      </p>

      <div class="flex justify-end">
        <button
          type="button"
          data-testid="broadcast-submit"
          :disabled="!canCompose"
          class="btn-primary"
          @click="openConfirm"
        >
          {{ t("broadcasts.compose.submit") }}
        </button>
      </div>
    </section>

    <!-- Confirm. There is no audience-preview endpoint, so this step names who
         will be reached and deliberately promises no number. -->
    <AppDialog
      :open="isConfirming"
      :title="t('broadcasts.confirm.heading')"
      @close="isConfirming = false"
    >
      <div data-testid="broadcast-confirm-panel" class="text-sm">
        <p class="leading-relaxed">{{ confirmAudienceText }}</p>
        <p class="text-ios-secondary">
          {{ t("broadcasts.confirm.irreversible") }}
        </p>
        <div
          class="mt-4 border-t border-ios-separator pt-4 [overflow-wrap:anywhere]"
        >
          <p class="font-semibold">{{ trimmedTitle }}</p>
          <p class="mt-1 whitespace-pre-line leading-relaxed">
            {{ trimmedBody }}
          </p>
          <p v-if="trimmedUrl" class="mt-1 text-xs text-ios-secondary">
            {{ t("broadcasts.history.linkLabel") }}: {{ trimmedUrl }}
          </p>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          data-testid="broadcast-cancel"
          class="btn-secondary"
          @click="isConfirming = false"
        >
          {{ t("broadcasts.confirm.cancel") }}
        </button>
        <button
          type="button"
          data-testid="broadcast-confirm"
          :disabled="isSending"
          class="btn-primary"
          @click="submit"
        >
          {{
            isSending
              ? t("broadcasts.compose.sending")
              : t("broadcasts.confirm.send")
          }}
        </button>
      </template>
    </AppDialog>

    <!-- Result -->
    <section
      v-if="result"
      data-testid="broadcast-result"
      class="ui-panel p-4"
      role="status"
    >
      <h3 class="text-base font-semibold text-ios-green">
        {{ t("broadcasts.result.heading") }}
      </h3>
      <dl class="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div v-for="cell in resultCells" :key="cell.key">
          <dt class="text-xs text-ios-secondary">{{ cell.label }}</dt>
          <dd
            :data-testid="`broadcast-result-${cell.key}`"
            class="ui-stat-value"
          >
            {{ cell.value }}
          </dd>
        </div>
      </dl>
      <p
        v-if="result.audienceCount === 0"
        data-testid="broadcast-result-no-audience"
        class="mt-3 text-sm text-ios-orange"
      >
        {{ t("broadcasts.result.noAudience") }}
      </p>
      <p class="mt-3 text-xs leading-relaxed text-ios-secondary">
        {{ t("broadcasts.result.note") }}
      </p>
    </section>

    <!-- History -->
    <section class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("broadcasts.history.heading") }}
      </h2>

      <LoadError
        v-if="loadFailed"
        :title="t('broadcasts.errors.loadFailed')"
        @retry="loadHistory(page)"
      />
      <div
        v-else-if="isLoading && !history.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-16" />
      </div>
      <div
        v-else-if="history.length === 0"
        data-testid="broadcast-history-empty"
        class="ui-empty-state"
      >
        <Megaphone aria-hidden="true" />
        <p>{{ t("broadcasts.history.empty") }}</p>
      </div>

      <ul
        v-else
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="item in history"
          :key="item.id"
          data-testid="broadcast-history-item"
          class="p-4 [overflow-wrap:anywhere]"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <p class="text-sm font-semibold">{{ item.title }}</p>
            <p class="text-xs text-ios-secondary">
              {{
                t("broadcasts.history.sentAt", {
                  time: formatDateTime(item.createdAt),
                })
              }}
            </p>
          </div>
          <p class="mt-1 whitespace-pre-line text-sm leading-relaxed">
            {{ item.body }}
          </p>
          <p v-if="item.url" class="mt-1 text-xs text-ios-secondary">
            {{ t("broadcasts.history.linkLabel") }}: {{ item.url }}
          </p>
          <p
            class="mt-2 flex flex-wrap gap-x-4 text-xs text-ios-secondary tabular-nums"
          >
            <span v-for="cell in countCells(item)" :key="cell.key">
              {{ cell.label }}
              <span class="font-semibold text-ios-text">{{ cell.value }}</span>
            </span>
          </p>
        </li>
      </ul>

      <ListPagination
        v-if="pagination"
        class="border-t border-ios-separator"
        :page="page"
        :pages="pagination.totalPages"
        :total="pagination.total"
        test-id="broadcast-history"
        @change="loadHistory"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from "vue";
import { Megaphone } from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { onBeforeRouteLeave } from "vue-router";
import { useToast } from "vue-toastification";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import {
  MARKETING_BROADCAST_BODY_MAX_LENGTH,
  MARKETING_BROADCAST_RATE_LIMITS,
  MARKETING_BROADCAST_TITLE_MAX_LENGTH,
  type MarketingBroadcastScope,
} from "@makanmasak/shared-types";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import {
  broadcastsService,
  type BroadcastHistoryItem,
  type BroadcastListResult,
  type BroadcastPagination,
  type SendBroadcastResult,
} from "@/services/broadcastsService";
import { extractApiErrorCode, markErrorHandled } from "@/utils/errorHandler";

/**
 * 行銷推播的撰寫 / 確認 / 結果 / 紀錄（#335 商圈 Phase 4）。
 *
 * 一個元件服務兩個 scope：店家自己的 `/dashboard/broadcasts`，以及平台在
 * 市場管理頁以市場名義發送。兩邊的請求與回應同形，但額度（3 則 vs 1 則）
 * 與受眾不同，而 `includeMarketFollowers` 只有店家 scope 有 —— 市場路由是
 * 「丟掉」這個欄位而不是預設 false，所以市場模式連控制項都不該出現。
 */

const props = defineProps<{
  scopeType: MarketingBroadcastScope;
  scopeId: string;
}>();

const PAGE_SIZE = 20;
const TITLE_MAX = MARKETING_BROADCAST_TITLE_MAX_LENGTH;
const BODY_MAX = MARKETING_BROADCAST_BODY_MAX_LENGTH;

const { t } = useI18n();
const toast = useToast();
const { formatDateTime } = useDateFormatter();

const id = useId();
const loadFailed = ref(false);
const title = ref("");
const body = ref("");
const url = ref("");
const includeMarketFollowers = ref(false);
const confirmDiscard = useDiscardGuard();
onBeforeRouteLeave(() =>
  confirmDiscard(Boolean(title.value || body.value || url.value)),
);
const isConfirming = ref(false);
const isSending = ref(false);
const isLoading = ref(false);
const result = ref<SendBroadcastResult | null>(null);
const rateLimitWaitMs = ref<number | null>(null);
const history = ref<BroadcastHistoryItem[]>([]);
const pagination = ref<BroadcastPagination | null>(null);
const page = ref(1);

/**
 * The rows the quota is counted from, held apart from `history`.
 *
 * Only page 1 can contain the current window — the list is newest-first — so
 * counting the visible page instead would report a refilled budget the moment
 * the operator looked at page 2.
 */
const recentRows = ref<BroadcastHistoryItem[]>([]);

const quotaLimit = computed(
  () => MARKETING_BROADCAST_RATE_LIMITS[props.scopeType].limit,
);

const sentInWindow = computed(() => {
  const { windowMs } = MARKETING_BROADCAST_RATE_LIMITS[props.scopeType];
  const since = Date.now() - windowMs;
  return recentRows.value.filter((row) => row.createdAt >= since).length;
});

const remainingQuota = computed(() =>
  Math.max(0, quotaLimit.value - sentInWindow.value),
);

const trimmedTitle = computed(() => title.value.trim());
const trimmedBody = computed(() => body.value.trim());
const trimmedUrl = computed(() => url.value.trim());

// The server's rule (broadcasts schema): https, or a path on this site.
const urlInvalid = computed(
  () =>
    trimmedUrl.value !== "" &&
    !trimmedUrl.value.startsWith("https://") &&
    !trimmedUrl.value.startsWith("/"),
);

const canCompose = computed(
  () =>
    trimmedTitle.value.length > 0 &&
    trimmedBody.value.length > 0 &&
    !urlInvalid.value &&
    remainingQuota.value > 0 &&
    rateLimitWaitMs.value === null &&
    !isSending.value,
);

/**
 * The audience sentence, chosen with literal keys so the i18n key-coverage
 * scan can see both of them.
 */
const confirmAudienceText = computed(() =>
  props.scopeType === "market"
    ? t("broadcasts.confirm.audienceMarket")
    : t("broadcasts.confirm.audience"),
);

const rateLimitMessage = computed(() => {
  const waitMs = rateLimitWaitMs.value;
  if (waitMs === null) return "";

  // Round up: "0 分後可再發送" next to a disabled button reads as a bug.
  const totalMinutes = Math.max(1, Math.ceil(waitMs / 60_000));
  return t("broadcasts.errors.rateLimited", {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
  });
});

interface CountCell {
  key: "audience" | "delivered" | "failed" | "skipped";
  label: string;
  value: number;
}

function countCells(source: {
  audienceCount: number;
  deliveredCount: number;
  failedCount: number;
  skippedCount: number;
}): CountCell[] {
  return [
    {
      key: "audience",
      label: t("broadcasts.result.audience"),
      value: source.audienceCount,
    },
    {
      key: "delivered",
      label: t("broadcasts.result.delivered"),
      value: source.deliveredCount,
    },
    {
      key: "failed",
      label: t("broadcasts.result.failed"),
      value: source.failedCount,
    },
    {
      key: "skipped",
      label: t("broadcasts.result.skipped"),
      value: source.skippedCount,
    },
  ];
}

const resultCells = computed(() =>
  result.value ? countCells(result.value) : [],
);

/**
 * `details.retryAfterMs` out of the unified error envelope.
 *
 * Read here rather than in the service because it is the view that has to turn
 * it into a wait; the service stays a transport.
 */
function retryAfterMsOf(cause: unknown): number | null {
  const asRecord = (value: unknown): Record<string, unknown> | undefined =>
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : undefined;

  const details = asRecord(
    asRecord(asRecord(asRecord(asRecord(cause)?.response)?.data)?.error)
      ?.details,
  );
  const value = details?.retryAfterMs;
  return typeof value === "number" && value > 0 ? value : null;
}

/**
 * One toast per failure, with the code-specific copy when the server sent a
 * code. `fallback` arrives already translated so every key stays a literal the
 * i18n parity scan can see.
 */
function reportError(cause: unknown, fallback: string): void {
  switch (extractApiErrorCode(cause)) {
    case "FORBIDDEN":
    case "INSUFFICIENT_ROLE":
      toast.error(t("broadcasts.errors.forbidden"));
      return;
    case "RESTAURANT_NOT_FOUND":
    case "MARKET_NOT_FOUND":
      toast.error(t("broadcasts.errors.notFound"));
      return;
    case "VALIDATION_ERROR":
      toast.error(t("broadcasts.errors.validation"));
      return;
    default:
      toast.error(fallback);
  }
}

function readHistory(targetPage: number): Promise<BroadcastListResult> {
  const params = { page: targetPage, limit: PAGE_SIZE };
  return props.scopeType === "market"
    ? broadcastsService.listForMarket(props.scopeId, params)
    : broadcastsService.list(props.scopeId, params);
}

async function loadHistory(targetPage: number): Promise<void> {
  if (!props.scopeId) return;

  isLoading.value = true;
  loadFailed.value = false;
  try {
    const listed = await readHistory(targetPage);
    history.value = listed.broadcasts;
    pagination.value = listed.pagination;
    page.value = targetPage;
    if (targetPage === 1) recentRows.value = listed.broadcasts;
  } catch (cause) {
    loadFailed.value = true;
    reportError(cause, t("broadcasts.errors.loadFailed"));
  } finally {
    isLoading.value = false;
  }
}

function openConfirm(): void {
  if (!canCompose.value) return;
  result.value = null;
  isConfirming.value = true;
}

async function submit(): Promise<void> {
  if (isSending.value || !canCompose.value) return;

  const payload = {
    title: trimmedTitle.value,
    body: trimmedBody.value,
    ...(trimmedUrl.value ? { url: trimmedUrl.value } : {}),
  };

  isSending.value = true;
  try {
    result.value =
      props.scopeType === "market"
        ? await broadcastsService.sendToMarket(props.scopeId, payload)
        : await broadcastsService.send(props.scopeId, {
            ...payload,
            includeMarketFollowers: includeMarketFollowers.value,
          });

    isConfirming.value = false;
    title.value = "";
    body.value = "";
    url.value = "";
    includeMarketFollowers.value = false;

    // Re-read page 1 so the row just written appears and the quota it spent is
    // counted from the same rows the server limits on.
    await loadHistory(1);
  } catch (cause) {
    const waitMs = retryAfterMsOf(cause);
    if (waitMs !== null) {
      markErrorHandled(cause); // said under the form
      // The budget is spent: keep the composed text, close the confirm step and
      // say how long the wait is rather than offering a button that 429s again.
      rateLimitWaitMs.value = waitMs;
      isConfirming.value = false;
    } else {
      reportError(cause, t("broadcasts.errors.sendFailed"));
    }
  } finally {
    isSending.value = false;
  }
}

watch(
  () => [props.scopeType, props.scopeId],
  () => {
    result.value = null;
    rateLimitWaitMs.value = null;
    isConfirming.value = false;
    recentRows.value = [];
    void loadHistory(1);
  },
);

onMounted(() => loadHistory(1));
</script>
