<template>
  <div class="ui-page">
    <section class="ui-panel space-y-4 p-4 text-sm">
      <div class="ui-toolbar justify-between">
        <h2 class="text-base font-semibold">
          {{ t("platformMarkets.requests.title") }}
        </h2>
        <button
          type="button"
          class="btn-ghost btn-sm"
          :disabled="isLoadingJoinRequests"
          @click="loadJoinRequests"
        >
          {{
            isLoadingJoinRequests
              ? t("platformMarkets.requests.loading")
              : t("platformMarkets.requests.refresh")
          }}
        </button>
      </div>
      <p class="text-ios-secondary">
        {{ t("platformMarkets.requests.hint") }}
      </p>
      <p v-if="joinRequestError" role="alert" class="text-ios-red">
        {{ joinRequestError }}
      </p>
      <ul
        v-if="pendingJoinRequests.length > 0"
        class="divide-y divide-ios-separator"
      >
        <li
          v-for="request in pendingJoinRequests"
          :key="request.id"
          class="space-y-2 py-3"
        >
          <div>
            <p class="font-medium">{{ request.restaurant.name }}</p>
            <p class="text-xs text-ios-secondary">
              {{
                request.restaurant.city || t("platformMarkets.attached.noCity")
              }}
              ·
              {{
                request.restaurant.district ||
                t("platformMarkets.attached.noDistrict")
              }}
              ·
              {{
                t("platformMarkets.requests.asks", {
                  market: request.market.name,
                })
              }}
            </p>
            <p v-if="request.message">{{ request.message }}</p>
          </div>
          <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MarketStallFields
              :id="request.id"
              v-model:stall="joinRequestDrafts[request.id].stallNumber"
              v-model:location="joinRequestDrafts[request.id].locationLabel"
              v-model:primary="joinRequestDrafts[request.id].isPrimary"
              prefix="join-request"
            />
            <div class="flex items-end justify-end gap-2">
              <button
                type="button"
                :data-testid="`reject-join-request-${request.id}`"
                class="btn-ghost text-ios-red"
                :disabled="joinWrites.isPending(request.id)"
                @click="rejectJoinRequest(request)"
              >
                {{ t("platformMarkets.requests.reject") }}
              </button>
              <button
                type="button"
                :data-testid="`approve-join-request-${request.id}`"
                class="btn-primary"
                :disabled="joinWrites.isPending(request.id)"
                @click="approveJoinRequest(request)"
              >
                {{
                  joinWrites.isPending(request.id)
                    ? t("platformMarkets.requests.working")
                    : t("platformMarkets.requests.approve")
                }}
              </button>
            </div>
          </div>
        </li>
      </ul>
      <p
        v-else-if="!isLoadingJoinRequests && !joinRequestError"
        class="text-ios-secondary"
      >
        {{ t("platformMarkets.requests.empty") }}
      </p>
    </section>

    <section class="ui-panel space-y-3 p-4 text-sm">
      <div class="ui-toolbar justify-between">
        <h2 class="text-base font-semibold">
          {{ t("platformMarkets.index.title") }}
        </h2>
        <button
          type="button"
          data-testid="discovery-reindex"
          class="btn-secondary btn-sm"
          :disabled="isReindexing"
          @click="emit('reindex')"
        >
          {{
            isReindexing
              ? t("platformMarkets.reindex.busy")
              : t("platformMarkets.reindex.action")
          }}
        </button>
      </div>
      <p class="text-ios-secondary">{{ t("platformMarkets.index.hint") }}</p>
      <dl
        v-if="indexStatus"
        data-testid="discovery-index-status"
        class="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div>
          <dt class="text-xs text-ios-secondary">
            {{ t("platformMarkets.index.version") }}
          </dt>
          <dd class="break-all font-semibold">{{ indexStatus.version }}</dd>
        </div>
        <div>
          <dt class="text-xs text-ios-secondary">
            {{ t("platformMarkets.index.lastRebuild") }}
          </dt>
          <dd class="font-semibold">
            {{ formatIndexStatusTime(indexStatus.lastReindexedAt) }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-ios-secondary">
            {{ t("platformMarkets.index.dishes") }}
          </dt>
          <dd class="font-semibold">
            {{ indexStatus.availableDishCount }} /
            {{ indexStatus.sourceAvailableDishCount }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-ios-secondary">
            {{ t("platformMarkets.index.restaurants") }}
          </dt>
          <dd class="font-semibold">
            {{ indexStatus.indexedRestaurantCount }}
          </dd>
        </div>
      </dl>
      <p
        v-if="indexStatus?.unindexedAvailableDishCount"
        data-testid="discovery-index-gap-warning"
        class="text-ios-orange"
      >
        {{
          t("platformMarkets.index.gap", {
            dishes: indexStatus.unindexedAvailableDishCount,
            restaurants: indexStatus.restaurantsWithUnindexedAvailableDishes,
          })
        }}
      </p>
      <p
        v-else-if="statusError"
        data-testid="discovery-index-status-error"
        class="text-ios-orange"
      >
        {{ statusError }}
      </p>
      <p v-if="reindexError" role="alert" class="text-ios-red">
        {{ reindexError }}
      </p>
      <p
        v-if="reindexResult"
        data-testid="discovery-reindex-result"
        class="text-ios-green"
      >
        {{
          t("platformMarkets.index.result", {
            dishes: reindexResult.dishes,
            restaurants: reindexResult.restaurants,
            ms: reindexResult.duration_ms,
          })
        }}
      </p>
    </section>

    <section class="ui-panel space-y-3 p-4 text-sm">
      <div class="ui-toolbar justify-between">
        <h2 class="text-base font-semibold">
          {{ t("platformMarkets.marketImport.title") }}
        </h2>
        <button
          type="button"
          class="btn-ghost btn-sm"
          @click="loadMarketImportExample"
        >
          {{ t("platformMarkets.import.example") }}
        </button>
      </div>
      <p class="text-ios-secondary">
        {{ t("platformMarkets.marketImport.hint") }}
      </p>
      <div class="ui-tabs">
        <button
          v-for="value in FORMATS"
          :key="value"
          type="button"
          :aria-pressed="marketImportFormat === value"
          :data-testid="`market-import-format-${value}`"
          @click="setMarketImportFormat(value)"
        >
          {{ value.toUpperCase() }}
        </button>
      </div>
      <textarea
        v-model="marketImportText"
        rows="6"
        data-testid="market-import-text"
        class="w-full font-mono"
        :aria-label="t('platformMarkets.import.textLabel')"
        :placeholder="marketImportPlaceholder"
      />
      <div role="alert" class="text-ios-red">
        <p v-for="error in marketImportPreview.errors" :key="error">
          {{ error }}
        </p>
        <p v-if="marketImportError">{{ marketImportError }}</p>
      </div>
      <p
        v-if="
          marketImportText.trim() &&
          !marketImportPreview.errors.length &&
          marketImportPreview.markets.length
        "
      >
        {{
          t("platformMarkets.marketImport.parsed", {
            count: marketImportPreview.markets.length,
          })
        }}
      </p>
      <div v-if="marketImportResult" class="space-y-2">
        <p
          :class="
            marketImportResult.failed > 0 ? 'text-ios-orange' : 'text-ios-green'
          "
        >
          {{
            marketImportResult.failed > 0
              ? t("platformMarkets.marketImport.createdWithFailures", {
                  count: marketImportResult.created,
                  failed: marketImportResult.failed,
                })
              : t("platformMarkets.marketImport.created", {
                  count: marketImportResult.created,
                })
          }}
        </p>
        <p v-if="marketImportResult.created > 0">
          {{ t("platformMarkets.marketImport.next") }}
        </p>
        <ul
          v-if="marketImportResult.items.length"
          class="divide-y divide-ios-separator"
          data-testid="market-import-result-items"
        >
          <li
            v-for="item in marketImportResult.items"
            :key="`${item.slug}-${item.status}`"
            class="ui-toolbar py-2"
          >
            <span class="font-medium">
              {{
                t("platformMarkets.marketImport.itemName", {
                  name: item.name,
                  slug: item.slug,
                })
              }}
            </span>
            <span
              :class="
                item.status === 'created' ? 'text-ios-green' : 'text-ios-red'
              "
            >
              {{
                item.status === "created"
                  ? t("platformMarkets.marketImport.itemCreated")
                  : item.message
              }}
            </span>
            <button
              v-if="item.status === 'created' && item.createdMarket"
              type="button"
              :data-testid="`market-import-edit-${item.slug}`"
              class="btn-secondary btn-sm"
              @click="emit('edit', item.createdMarket)"
            >
              {{ t("platformMarkets.marketImport.addVendors") }}
            </button>
          </li>
        </ul>
      </div>
      <div class="ui-toolbar justify-end">
        <button
          type="button"
          data-testid="market-import-submit"
          class="btn-secondary"
          :disabled="
            isImportingMarkets ||
            !marketImportText.trim() ||
            marketImportPreview.errors.length > 0 ||
            marketImportPreview.markets.length === 0
          "
          @click="importMarkets"
        >
          {{
            isImportingMarkets
              ? t("platformMarkets.import.submitting")
              : t("platformMarkets.marketImport.submit")
          }}
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useToast } from "vue-toastification";
import MarketStallFields from "./MarketStallFields.vue";
import {
  marketsService,
  type AdminMarketJoinRequest,
  type CreateMarketInput,
  type MarketListItem,
} from "@/services/marketsService";
import type {
  DiscoveryIndexStatus,
  DiscoveryReindexResult,
} from "@/services/discoveryService";
import {
  buildMarketImportRetryText,
  buildMarketImportTemplate,
  parseMarketImport,
  type MarketImportFormat,
} from "@/utils/marketImport";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useI18n } from "@/i18n";
import { useRowWrites } from "@/composables/useRowWrites";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

type MarketImportItemResult = {
  slug: string;
  name: string;
  status: "created" | "failed";
  market: CreateMarketInput;
  createdMarket?: MarketListItem;
  message?: string;
};
type MarketImportResult = {
  created: number;
  failed: number;
  items: MarketImportItemResult[];
};
type JoinRequestDraft = {
  stallNumber: string;
  locationLabel: string;
  isPrimary: boolean;
};

const FORMATS: MarketImportFormat[] = ["csv", "json"];

const props = defineProps<{
  indexStatus: DiscoveryIndexStatus | null;
  statusError: string;
  isReindexing: boolean;
  reindexResult: DiscoveryReindexResult | null;
  reindexError: string;
  reload: () => Promise<void>;
}>();
const emit = defineEmits<{
  reindex: [];
  edit: [market: MarketListItem];
  pending: [count: number];
}>();

const { t } = useI18n();
const toast = useToast();
const { formatShortDateTime } = useDateFormatter();

const isImportingMarkets = ref(false);
const marketImportFormat = ref<MarketImportFormat>("csv");
const marketImportText = ref("");
const marketImportError = ref("");
const marketImportResult = ref<MarketImportResult | null>(null);
const pendingJoinRequests = ref<AdminMarketJoinRequest[]>([]);
const isLoadingJoinRequests = ref(false);
const joinRequestError = ref("");
const joinWrites = useRowWrites<number>();
const joinRequestDrafts = reactive<Record<number, JoinRequestDraft>>({});

const marketImportPreview = computed(() => {
  if (!marketImportText.value.trim()) {
    return { markets: [], errors: [] };
  }

  return parseMarketImport(marketImportFormat.value, marketImportText.value);
});
const marketImportPlaceholder = computed(() =>
  marketImportFormat.value === "csv"
    ? "slug,name,type,city,district,address,latitude,longitude,description,bannerUrl,logoUrl,imageUrls,tags,isActive"
    : '[{"slug":"fengjia","name":"逢甲夜市","type":"night_market","city":"台中市","district":"西屯區","address":"台中市西屯區文華路","latitude":24.176,"longitude":120.646}]',
);

function formatIndexStatusTime(value: string | null) {
  if (!value) return t("platformMarkets.index.never");
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatShortDateTime(date);
}

watch(pendingJoinRequests, (requests) => emit("pending", requests.length));
onMounted(loadJoinRequests);

async function loadJoinRequests() {
  isLoadingJoinRequests.value = true;
  joinRequestError.value = "";
  try {
    pendingJoinRequests.value = await joinWrites.read(() =>
      marketsService.listAdminJoinRequests({ status: "pending" }),
    );
    syncJoinRequestDrafts();
  } catch (error) {
    console.error("Failed to load market join requests:", error);
    pendingJoinRequests.value = [];
    joinRequestError.value = t("platformMarkets.requests.loadFailed");
  } finally {
    isLoadingJoinRequests.value = false;
  }
}

function syncJoinRequestDrafts() {
  const requestIds = new Set(pendingJoinRequests.value.map(({ id }) => id));
  Object.keys(joinRequestDrafts).forEach((id) => {
    if (!requestIds.has(Number(id))) {
      delete joinRequestDrafts[Number(id)];
    }
  });

  pendingJoinRequests.value.forEach((request) => {
    joinRequestDrafts[request.id] ??= {
      stallNumber: "",
      locationLabel: "",
      isPrimary: false,
    };
  });
}

function dropJoinRequest(id: number) {
  pendingJoinRequests.value = pendingJoinRequests.value.filter(
    (request) => request.id !== id,
  );
  delete joinRequestDrafts[id];
}

async function approveJoinRequest(request: AdminMarketJoinRequest) {
  const draft = joinRequestDrafts[request.id] ?? {
    stallNumber: "",
    locationLabel: "",
    isPrimary: false,
  };
  await joinWrites.run(request.id, async () => {
    joinRequestError.value = "";
    try {
      await joinWrites.track(() =>
        marketsService.approveJoinRequest(request.id, {
          stallNumber: draft.stallNumber.trim() || null,
          locationLabel: draft.locationLabel.trim() || null,
          isPrimary: draft.isPrimary,
        }),
      );
      toast.success(
        t("platformMarkets.requests.approved", {
          name: request.restaurant.name,
        }),
      );
      dropJoinRequest(request.id);
      await props.reload();
    } catch (error) {
      console.error("Failed to approve market join request:", error);
      joinRequestError.value = t("platformMarkets.requests.approveFailed");
    }
  });
}

async function rejectJoinRequest(request: AdminMarketJoinRequest) {
  await joinWrites.run(request.id, async () => {
    joinRequestError.value = "";
    try {
      await joinWrites.track(() =>
        marketsService.rejectJoinRequest(request.id),
      );
      toast.success(
        t("platformMarkets.requests.rejected", {
          name: request.restaurant.name,
        }),
      );
      dropJoinRequest(request.id);
    } catch (error) {
      console.error("Failed to reject market join request:", error);
      joinRequestError.value = t("platformMarkets.requests.rejectFailed");
    }
  });
}

function loadMarketImportExample() {
  marketImportError.value = "";
  marketImportText.value =
    marketImportFormat.value === "csv"
      ? buildMarketImportTemplate()
      : JSON.stringify(
          [
            {
              slug: "fengjia",
              name: "逢甲夜市",
              type: "night_market",
              description: "台中指標夜市商圈",
              city: "台中市",
              district: "西屯區",
              address: "台中市西屯區文華路",
              latitude: 24.176,
              longitude: 120.646,
              tags: ["夜市", "小吃"],
              isActive: true,
            },
          ],
          null,
          2,
        );
}

function setMarketImportFormat(format: MarketImportFormat) {
  marketImportFormat.value = format;
  marketImportError.value = "";
  marketImportResult.value = null;
  marketImportText.value = "";
}

function parsedMarketsForImport(): CreateMarketInput[] {
  const parsed = marketImportPreview.value;
  if (!parsed.markets.length || parsed.errors.length) {
    throw new Error(
      parsed.errors[0] ?? t("platformMarkets.marketImport.formatError"),
    );
  }

  return parsed.markets;
}

async function importMarkets() {
  marketImportError.value = "";
  marketImportResult.value = null;

  let marketInputs: CreateMarketInput[];
  try {
    marketInputs = parsedMarketsForImport();
  } catch (error) {
    marketImportError.value =
      error instanceof Error
        ? error.message
        : t("platformMarkets.marketImport.dataError");
    return;
  }

  isImportingMarkets.value = true;
  try {
    const result = await marketsService.importMarkets(marketInputs);
    const inputBySlug = new Map(
      marketInputs.map((market) => [market.slug, market]),
    );
    const items: MarketImportItemResult[] = result.results.map((item) => {
      const market = inputBySlug.get(item.slug);
      const fallbackMarket = marketInputs.find(
        (input) => input.name === item.marketName,
      );
      const inputMarket = market ?? fallbackMarket ?? marketInputs[0];

      if (item.status === "created") {
        return {
          slug: item.slug,
          name: item.marketName,
          status: "created",
          market: inputMarket,
          createdMarket: item.market,
        };
      }

      return {
        slug: item.slug,
        name: item.marketName,
        status: "failed",
        market: inputMarket,
        message: marketImportFailureMessage(item.reason),
      };
    });
    const created = items.filter((item) => item.status === "created").length;
    const failed = items.length - created;
    marketImportResult.value = { created, failed, items };
    if (created > 0) {
      await props.reload();
    }
    if (failed === 0) {
      marketImportText.value = "";
    } else {
      marketImportText.value = buildMarketImportRetryText(
        marketImportFormat.value,
        items
          .filter((item) => item.status === "failed")
          .map((item) => item.market),
      );
    }
  } catch (error) {
    marketImportError.value = resolveUserFacingError(error, t, {
      fallbackKey: "platformMarkets.marketImport.failed",
    }).message;
  } finally {
    isImportingMarkets.value = false;
  }
}

function marketImportFailureMessage(reason: unknown) {
  if (reason === "duplicate_in_payload") {
    return t("platformMarkets.marketImport.duplicate");
  }
  if (reason === "slug_exists") {
    return t("platformMarkets.marketImport.exists");
  }
  return t("platformMarkets.marketImport.failed");
}
</script>
