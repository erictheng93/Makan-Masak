<template>
  <AppDialog
    :open="!!market"
    :title="
      market ? t('platformMarkets.editor.title', { name: market.name }) : ''
    "
    size="xl"
    persistent
    data-testid="market-editor"
    @close="emit('close')"
  >
    <div v-if="market" class="space-y-4 text-sm">
      <div class="ui-tabs">
        <button
          v-for="value in TABS"
          :key="value"
          type="button"
          :aria-pressed="tab === value"
          @click="emit('update:tab', value)"
        >
          {{ t(`platformMarkets.editor.tabs.${value}`) }}
        </button>
      </div>

      <div
        v-if="staleNotice"
        data-testid="market-vendor-reindex-next-step"
        class="ui-toolbar justify-between"
      >
        <p class="min-w-60 flex-1 text-ios-orange">
          {{ t("platformMarkets.stale.notice", { message: staleNotice }) }}
        </p>
        <button
          type="button"
          data-testid="market-vendor-reindex"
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

      <div v-show="tab === 'profile'" class="space-y-4">
        <p class="text-ios-secondary">
          {{ t("platformMarkets.editor.hint") }}
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="sm:col-span-2">
            <label class="label" for="market-description">
              {{ t("platformMarkets.form.description") }}
            </label>
            <textarea
              id="market-description"
              v-model="editForm.description"
              rows="3"
              class="w-full"
            />
          </div>
          <div
            v-for="field in FIELDS"
            :key="field.key"
            :class="field.wide && 'sm:col-span-2'"
          >
            <label class="label" :for="`market-${field.key}`">
              {{ t(`platformMarkets.form.${field.label}`) }}
            </label>
            <textarea
              v-if="field.rows"
              :id="`market-${field.key}`"
              v-model="editForm[field.key]"
              :rows="field.rows"
              class="w-full"
              :class="field.mono && 'font-mono'"
              :placeholder="field.placeholder"
              :data-testid="field.testid"
            />
            <input
              v-else
              :id="`market-${field.key}`"
              v-model="editForm[field.key]"
              :type="field.type ?? 'text'"
              class="w-full"
              :min="field.type === 'number' ? 1 : undefined"
              :step="field.type === 'number' ? 1 : undefined"
              :inputmode="field.inputmode"
              :placeholder="field.placeholder"
              :data-testid="field.testid"
            />
            <p v-if="field.hint" class="mt-1 text-xs text-ios-secondary">
              {{ field.hint }}
            </p>
          </div>
        </div>
      </div>

      <section
        v-show="tab === 'import'"
        data-testid="vendor-import-section"
        class="space-y-3"
      >
        <div class="ui-toolbar justify-between">
          <h3 class="text-base font-semibold">
            {{ t("platformMarkets.vendorImport.title") }}
          </h3>
          <button
            type="button"
            class="btn-ghost btn-sm"
            @click="loadVendorImportExample"
          >
            {{ t("platformMarkets.import.example") }}
          </button>
        </div>
        <p class="text-ios-secondary">
          {{ t("platformMarkets.vendorImport.hint") }}
        </p>
        <div class="ui-tabs">
          <button
            v-for="value in FORMATS"
            :key="value"
            type="button"
            :aria-pressed="vendorImportFormat === value"
            :data-testid="`vendor-import-format-${value}`"
            @click="setVendorImportFormat(value)"
          >
            {{ value.toUpperCase() }}
          </button>
        </div>
        <textarea
          v-model="vendorImportText"
          rows="8"
          data-testid="vendor-import-json"
          class="w-full font-mono"
          :aria-label="t('platformMarkets.import.textLabel')"
          :placeholder="vendorImportPlaceholder"
        />

        <div role="alert" class="text-ios-red">
          <p v-for="error in vendorImportPreview.errors" :key="error">
            {{ error }}
          </p>
          <p v-if="vendorImportError">{{ vendorImportError }}</p>
        </div>
        <p
          v-if="
            vendorImportText.trim() &&
            !vendorImportPreview.errors.length &&
            vendorImportPreview.vendors.length
          "
        >
          {{
            t("platformMarkets.vendorImport.parsed", {
              count: vendorImportPreview.vendors.length,
            })
          }}
        </p>
        <div v-if="vendorImportResult" class="space-y-2">
          <p class="text-ios-green">
            {{
              t("platformMarkets.vendorImport.created", {
                created: vendorImportResult.createdRestaurants ?? 0,
                attached: vendorImportResult.attachedVendors ?? 0,
                skipped: vendorImportResult.skipped,
              })
            }}
          </p>
          <p v-if="vendorImportResult.publicReadiness">
            {{
              t("platformMarkets.vendorImport.status", {
                status: readinessSummary(t, vendorImportResult.publicReadiness),
              })
            }}
          </p>
          <ul
            v-if="vendorImportResult.issues?.length"
            data-testid="vendor-import-result-issues"
            class="list-disc space-y-1 pl-5"
          >
            <li
              v-for="issue in vendorImportResult.issues"
              :key="`${issue.index}-${issue.code}-${issue.restaurantId ?? issue.restaurantName ?? ''}`"
            >
              {{ issueLine(issue) }}
            </li>
          </ul>
          <div
            v-if="importGaps.length"
            data-testid="vendor-import-catalog-gaps"
          >
            <p class="text-base font-semibold">
              {{ t("platformMarkets.vendorImport.followUp") }}
            </p>
            <MarketGapGroups :groups="importGaps" />
          </div>
        </div>
        <div
          v-if="vendorImportDryRunResult"
          data-testid="vendor-import-dry-run-result"
          class="space-y-2"
        >
          <p class="text-base font-semibold">
            {{ t("platformMarkets.vendorImport.dryRunTitle") }}
          </p>
          <p>
            {{
              t("platformMarkets.vendorImport.dryRunSummary", {
                create: vendorImportDryRunResult.wouldCreateRestaurants ?? 0,
                attach: vendorImportDryRunResult.wouldAttachVendors ?? 0,
                skipped: vendorImportDryRunResult.skipped,
                blocking: vendorImportDryRunResult.blockingIssueCount ?? 0,
                warnings: vendorImportDryRunResult.warningIssueCount ?? 0,
              })
            }}
          </p>
          <p v-if="vendorImportDryRunResult.publicReadiness">
            {{
              t("platformMarkets.vendorImport.estimated", {
                status: readinessSummary(
                  t,
                  vendorImportDryRunResult.publicReadiness,
                ),
              })
            }}
          </p>
          <ul
            v-if="vendorImportDryRunResult.issues?.length"
            class="list-disc space-y-1 pl-5"
          >
            <li
              v-for="issue in vendorImportDryRunResult.issues"
              :key="`${issue.index}-${issue.code}-${issue.restaurantId ?? issue.restaurantName ?? ''}`"
            >
              {{ issueLine(issue) }}
            </li>
          </ul>
        </div>

        <div class="ui-toolbar justify-end">
          <button
            type="button"
            data-testid="vendor-import-dry-run"
            class="btn-secondary"
            :disabled="isDryRunningVendors || isImportingVendors || !canImport"
            @click="dryRunVendorsForMarket"
          >
            {{
              isDryRunningVendors
                ? t("platformMarkets.vendorImport.dryRunning")
                : t("platformMarkets.vendorImport.dryRun")
            }}
          </button>
          <button
            type="button"
            data-testid="vendor-import-submit"
            class="btn-primary"
            :disabled="isImportingVendors || !canImport"
            @click="importVendorsForMarket"
          >
            {{
              isImportingVendors
                ? t("platformMarkets.import.submitting")
                : t("platformMarkets.vendorImport.submit")
            }}
          </button>
        </div>
      </section>

      <section v-show="tab === 'attached'" class="space-y-3">
        <div class="ui-toolbar justify-between">
          <h3 class="text-base font-semibold">
            {{ t("platformMarkets.attached.title") }}
          </h3>
          <button
            type="button"
            class="btn-ghost btn-sm"
            :disabled="isLoadingAttachedVendors"
            @click="loadAttachedVendors()"
          >
            {{
              isLoadingAttachedVendors
                ? t("platformMarkets.attached.reloading")
                : t("platformMarkets.refresh")
            }}
          </button>
        </div>
        <p class="text-ios-secondary">
          {{ t("platformMarkets.attached.hint") }}
        </p>
        <p v-if="attachedVendorError" role="alert" class="text-ios-red">
          {{ attachedVendorError }}
        </p>
        <div class="flex gap-2">
          <input
            v-model="attachedVendorQuery"
            type="search"
            data-testid="attached-vendor-query"
            class="min-w-0 flex-1"
            :placeholder="t('platformMarkets.attached.search')"
            :aria-label="t('platformMarkets.attached.search')"
            @keyup.enter="searchAttachedVendors"
          />
          <button
            type="button"
            data-testid="attached-vendor-search"
            class="btn-secondary"
            :disabled="isLoadingAttachedVendors"
            @click="searchAttachedVendors"
          >
            {{ t("platformMarkets.attached.searchAction") }}
          </button>
        </div>

        <template v-if="attachedVendors.length > 0">
          <div class="ui-toolbar justify-between pt-2">
            <div class="min-w-0">
              <h4 class="font-semibold">
                {{ t("platformMarkets.attached.mapTitle") }}
              </h4>
              <p class="text-ios-secondary">
                {{ t("platformMarkets.attached.mapHint") }}
              </p>
            </div>
            <select
              v-model="selectedMapVendorId"
              data-testid="attached-vendor-map-selector"
              class="w-full sm:w-64"
              :aria-label="t('platformMarkets.attached.mapSelect')"
            >
              <option value="">
                {{ t("platformMarkets.attached.mapSelect") }}
              </option>
              <option
                v-for="vendor in attachedVendors"
                :key="vendor.restaurantId"
                :value="vendor.restaurantId"
              >
                {{
                  vendor.stallNumber ||
                  vendor.draftStallNumber ||
                  t("platformMarkets.attached.noNumber")
                }}
                · {{ vendor.name }}
              </option>
            </select>
          </div>
          <button
            type="button"
            data-testid="attached-vendor-position-map"
            class="relative h-72 w-full overflow-hidden rounded-xl bg-ios-bg bg-cover bg-center"
            :class="
              selectedMapVendorId ? 'cursor-crosshair' : 'cursor-not-allowed'
            "
            :style="attachedVendorMapStyle"
            :aria-label="t('platformMarkets.attached.mapTitle')"
            @click="placeSelectedVendorOnMap"
          >
            <span
              v-for="vendor in attachedVendorsWithMapDrafts"
              :key="vendor.restaurantId"
              class="absolute min-w-24 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white px-2 py-1 text-xs shadow"
              :class="
                vendor.restaurantId === selectedMapVendorId &&
                'ring-2 ring-primary-500'
              "
              :style="{ left: `${vendor.mapX}%`, top: `${vendor.mapY}%` }"
              :data-testid="`attached-vendor-map-marker-${vendor.restaurantId}`"
            >
              <span class="block font-semibold">
                {{
                  vendor.draftStallNumber ||
                  vendor.stallNumber ||
                  t("platformMarkets.attached.noNumber")
                }}
              </span>
              <span class="block truncate">{{ vendor.name }}</span>
            </span>
          </button>

          <ul class="divide-y divide-ios-separator">
            <li
              v-for="vendor in attachedVendors"
              :key="vendor.restaurantId"
              :data-testid="`attached-vendor-row-${vendor.restaurantId}`"
              class="space-y-2 py-3"
            >
              <div>
                <p class="font-medium">{{ vendor.name }}</p>
                <p class="text-xs text-ios-secondary">
                  {{ vendorMeta(vendor) }}
                </p>
              </div>
              <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <MarketStallFields
                  :id="vendor.restaurantId"
                  v-model:stall="vendor.draftStallNumber"
                  v-model:location="vendor.draftLocationLabel"
                  v-model:primary="vendor.draftIsPrimary"
                  prefix="attached-vendor"
                  primary-class="order-last"
                />
                <div v-for="axis in AXES" :key="axis.key">
                  <label
                    class="label"
                    :for="`attached-${axis.key}-${vendor.restaurantId}`"
                  >
                    {{ t(`platformMarkets.attached.${axis.label}`) }}
                  </label>
                  <input
                    :id="`attached-${axis.key}-${vendor.restaurantId}`"
                    v-model="vendor[axis.key]"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    class="w-full"
                    :data-testid="`attached-vendor-${axis.testid}-${vendor.restaurantId}`"
                  />
                </div>
              </div>
              <div class="ui-toolbar justify-end !gap-2">
                <button
                  type="button"
                  :data-testid="`attached-vendor-remove-${vendor.restaurantId}`"
                  class="btn-ghost btn-sm text-ios-red"
                  :disabled="vendor.isSaving || vendor.isRemoving"
                  @click="removeAttachedVendor(vendor)"
                >
                  {{
                    vendor.isRemoving
                      ? t("platformMarkets.attached.removing")
                      : t("platformMarkets.attached.remove")
                  }}
                </button>
                <button
                  type="button"
                  :data-testid="`attached-vendor-save-${vendor.restaurantId}`"
                  class="btn-secondary btn-sm"
                  :disabled="vendor.isSaving || vendor.isRemoving"
                  @click="saveAttachedVendor(vendor)"
                >
                  {{
                    vendor.isSaving
                      ? t("platformMarkets.attached.saving")
                      : t("platformMarkets.attached.save")
                  }}
                </button>
              </div>
            </li>
          </ul>
        </template>

        <div
          v-if="attachedVendorTotal > 0"
          class="ui-toolbar justify-between text-ios-secondary"
        >
          <span>
            {{
              t("platformMarkets.attached.pageSummary", {
                total: attachedVendorTotal,
                page: attachedVendorPage,
                pages: attachedVendorPageCount,
              })
            }}
          </span>
          <div v-if="attachedVendorPageCount > 1" class="flex gap-2">
            <button
              type="button"
              data-testid="attached-vendor-prev-page"
              class="btn-secondary btn-sm"
              :disabled="isLoadingAttachedVendors || attachedVendorPage <= 1"
              @click="goToAttachedVendorPage(attachedVendorPage - 1)"
            >
              {{ t("platformMarkets.attached.prev") }}
            </button>
            <button
              type="button"
              data-testid="attached-vendor-next-page"
              class="btn-secondary btn-sm"
              :disabled="
                isLoadingAttachedVendors ||
                attachedVendorPage >= attachedVendorPageCount
              "
              @click="goToAttachedVendorPage(attachedVendorPage + 1)"
            >
              {{ t("platformMarkets.attached.next") }}
            </button>
          </div>
        </div>
        <p
          v-else-if="!isLoadingAttachedVendors && !attachedVendorError"
          class="text-ios-secondary"
        >
          {{ t("platformMarkets.attached.empty") }}
        </p>
      </section>

      <section v-show="tab === 'add'" class="space-y-3">
        <h3 class="text-base font-semibold">
          {{ t("platformMarkets.candidates.title") }}
        </h3>
        <p class="text-ios-secondary">
          {{ t("platformMarkets.candidates.hint") }}
        </p>
        <div class="flex gap-2">
          <input
            v-model="vendorCandidateQuery"
            type="search"
            data-testid="vendor-candidate-query"
            class="min-w-0 flex-1"
            :placeholder="t('platformMarkets.candidates.search')"
            :aria-label="t('platformMarkets.candidates.search')"
            @keyup.enter="loadVendorCandidates"
          />
          <button
            type="button"
            data-testid="vendor-candidate-search"
            class="btn-secondary"
            :disabled="isLoadingVendorCandidates"
            @click="loadVendorCandidates"
          >
            {{
              isLoadingVendorCandidates
                ? t("platformMarkets.candidates.searching")
                : t("platformMarkets.candidates.searchAction")
            }}
          </button>
        </div>
        <p v-if="vendorCandidateError" role="alert" class="text-ios-red">
          {{ vendorCandidateError }}
        </p>
        <p v-if="vendorAttachMessage" role="status" class="text-ios-green">
          {{ vendorAttachMessage }}
        </p>
        <ul
          v-if="vendorCandidates.length > 0"
          class="divide-y divide-ios-separator"
        >
          <li
            v-for="candidate in vendorCandidates"
            :key="candidate.id"
            class="space-y-2 py-3"
          >
            <div>
              <p class="font-medium">{{ candidate.name }}</p>
              <p class="text-xs text-ios-secondary">
                {{ candidate.address }} · {{ vendorMeta(candidate) }}
              </p>
            </div>
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MarketStallFields
                :id="candidate.id"
                v-model:stall="vendorCandidateStalls[candidate.id]"
                v-model:location="vendorCandidateLocationLabels[candidate.id]"
                v-model:primary="vendorCandidatePrimary[candidate.id]"
                prefix="vendor-candidate"
              />
              <button
                type="button"
                :data-testid="`vendor-candidate-attach-${candidate.id}`"
                class="btn-secondary self-end"
                :disabled="attachWrites.isPending(candidate.id)"
                @click="attachVendorCandidate(candidate)"
              >
                {{
                  attachWrites.isPending(candidate.id)
                    ? t("platformMarkets.candidates.adding")
                    : t("platformMarkets.candidates.add")
                }}
              </button>
            </div>
          </li>
        </ul>
        <p
          v-else-if="vendorCandidateSearched && !isLoadingVendorCandidates"
          class="text-ios-secondary"
        >
          {{ t("platformMarkets.candidates.empty") }}
        </p>
      </section>

      <div v-show="tab === 'report'">
        <MarketOpenReportPanel
          :key="market.id"
          :scope="{ kind: 'platform', marketId: market.id }"
        />
      </div>
    </div>

    <template v-if="tab === 'profile'" #footer>
      <p
        v-if="formError"
        role="alert"
        class="me-auto self-center text-sm text-ios-red"
      >
        {{ formError }}
      </p>
      <button type="button" class="btn-secondary" @click="emit('close')">
        {{ t("platformMarkets.form.cancel") }}
      </button>
      <button
        type="button"
        class="btn-primary"
        :disabled="isSaving"
        @click="saveMarketProfile"
      >
        {{
          isSaving
            ? t("platformMarkets.form.saving")
            : t("platformMarkets.form.save")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useToast } from "vue-toastification";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import MarketOpenReportPanel from "./MarketOpenReportPanel.vue";
import MarketGapGroups from "./MarketGapGroups.vue";
import MarketStallFields from "./MarketStallFields.vue";
import type { EditorTab } from "./MarketDetailsDialog.vue";
import { catalogGapGroups, readinessSummary } from "./marketGaps";
import {
  marketsService,
  type ImportMarketVendorInput,
  type ImportMarketVendorsResult,
  type MarketCatalogGapVendor,
  type MarketListItem,
  type MarketVendor,
  type MarketVendorCandidate,
} from "@/services/marketsService";
import {
  buildMarketPublicProfilePayload,
  marketPublicProfileFormFromMarket,
  type MarketPublicProfileForm,
} from "@/utils/marketPublicProfileForm";
import {
  buildMarketVendorImportTemplate,
  parseMarketVendorImport,
  type MarketVendorImportFormat,
} from "@/utils/marketVendorImport";
import { useI18n } from "@/i18n";
import { useRowWrites } from "@/composables/useRowWrites";

type EditableMarketVendor = MarketVendor & {
  draftStallNumber: string;
  draftLocationLabel: string;
  draftMapX: string;
  draftMapY: string;
  draftIsPrimary: boolean;
  isSaving?: boolean;
  isRemoving?: boolean;
};

const TABS: EditorTab[] = ["profile", "import", "attached", "add", "report"];
const FORMATS: MarketVendorImportFormat[] = ["csv", "json"];
const AXES = [
  { key: "draftMapX", testid: "map-x", label: "mapX" },
  { key: "draftMapY", testid: "map-y", label: "mapY" },
] as const;

const props = defineProps<{
  market: MarketListItem | null;
  tab: EditorTab;
  isReindexing: boolean;
  /** Set when a change here means the search index is behind. */
  staleNotice: string;
  reload: () => Promise<void>;
}>();
const emit = defineEmits<{
  close: [];
  reindex: [];
  stale: [message: string];
  "update:tab": [tab: EditorTab];
  manage: [vendor: MarketCatalogGapVendor, target: "products" | "services"];
}>();

const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();

const isSaving = ref(false);
const formError = ref("");
const isImportingVendors = ref(false);
const isDryRunningVendors = ref(false);
const vendorImportFormat = ref<MarketVendorImportFormat>("csv");
const vendorImportText = ref("");
const vendorImportError = ref("");
const vendorImportResult = ref<ImportMarketVendorsResult | null>(null);
const vendorImportDryRunResult = ref<ImportMarketVendorsResult | null>(null);
const vendorCandidateQuery = ref("");
const vendorCandidates = ref<MarketVendorCandidate[]>([]);
const vendorCandidateStalls = reactive<Record<string, string>>({});
const vendorCandidateLocationLabels = reactive<Record<string, string>>({});
const vendorCandidatePrimary = reactive<Record<string, boolean>>({});
const vendorCandidateError = ref("");
const vendorAttachMessage = ref("");
const vendorCandidateSearched = ref(false);
const isLoadingVendorCandidates = ref(false);
const attachWrites = useRowWrites<string>();
const attachedVendors = ref<EditableMarketVendor[]>([]);
const attachedVendorError = ref("");
const isLoadingAttachedVendors = ref(false);
const attachedVendorQuery = ref("");
const attachedVendorPage = ref(1);
const attachedVendorLimit = 10;
const attachedVendorTotal = ref(0);
const selectedMapVendorId = ref("");
const editForm = reactive<MarketPublicProfileForm>({
  description: "",
  address: "",
  latitude: "",
  longitude: "",
  openingHoursText: "",
  businessDayCutoffTime: "05:00",
  mapTitle: "",
  mapDescription: "",
  mapImageUrl: "",
  mapWidth: "",
  mapHeight: "",
  bannerUrl: "",
  logoUrl: "",
  imageUrlsText: "",
  tagsText: "",
});

type Field = {
  key: keyof MarketPublicProfileForm;
  label: string;
  type?: string;
  rows?: number;
  wide?: boolean;
  mono?: boolean;
  inputmode?: "decimal" | "numeric";
  placeholder?: string;
  hint?: string;
  testid?: string;
};
const FIELDS = computed<Field[]>(() => [
  { key: "address", label: "address", wide: true },
  { key: "latitude", label: "latitude", inputmode: "decimal" },
  { key: "longitude", label: "longitude", inputmode: "decimal" },
  { key: "bannerUrl", label: "bannerUrl", type: "url" },
  { key: "logoUrl", label: "logoUrl", type: "url" },
  {
    key: "imageUrlsText",
    label: "gallery",
    rows: 3,
    wide: true,
    placeholder: t("platformMarkets.form.galleryPlaceholder"),
  },
  {
    key: "tagsText",
    label: "tags",
    wide: true,
    placeholder: t("platformMarkets.form.tagsPlaceholder"),
  },
  {
    key: "openingHoursText",
    label: "openingHours",
    rows: 6,
    wide: true,
    mono: true,
    placeholder: '{"friday":{"open":"17:00","close":"23:30"}}',
  },
  {
    key: "businessDayCutoffTime",
    label: "cutoff",
    type: "time",
    hint: t("platformMarkets.form.cutoffHint"),
    testid: "market-business-day-cutoff",
  },
  { key: "mapTitle", label: "mapTitle", testid: "market-map-title" },
  {
    key: "mapImageUrl",
    label: "mapImageUrl",
    type: "url",
    wide: true,
    testid: "market-map-image-url",
  },
  {
    key: "mapDescription",
    label: "mapDescription",
    rows: 2,
    wide: true,
    testid: "market-map-description",
  },
  {
    key: "mapWidth",
    label: "mapWidth",
    type: "number",
    inputmode: "numeric",
    testid: "market-map-width",
  },
  {
    key: "mapHeight",
    label: "mapHeight",
    type: "number",
    inputmode: "numeric",
    testid: "market-map-height",
  },
]);

const vendorImportPreview = computed(() => {
  if (!vendorImportText.value.trim()) {
    return { vendors: [], errors: [] };
  }

  return parseMarketVendorImport(
    vendorImportFormat.value,
    vendorImportText.value,
    { marketId: props.market?.id, marketSlug: props.market?.slug },
  );
});
const canImport = computed(
  () =>
    !!vendorImportText.value.trim() &&
    vendorImportPreview.value.errors.length === 0 &&
    vendorImportPreview.value.vendors.length > 0,
);
const vendorImportPlaceholder = computed(() =>
  vendorImportFormat.value === "csv"
    ? "restaurantId,name,type,category,description,address,district,city,phone,email,website,stallNumber,locationLabel,isPrimary"
    : '[{"restaurantId":"restaurant-1","stallNumber":"A-01"}]',
);
const importGaps = computed(() =>
  catalogGapGroups(t, vendorImportResult.value?.catalogReadiness, {
    prefix: "vendor-import-",
    manage: (vendor, target) => emit("manage", vendor, target),
  }),
);
const attachedVendorPageCount = computed(() =>
  Math.max(1, Math.ceil(attachedVendorTotal.value / attachedVendorLimit)),
);
const attachedVendorMapStyle = computed(() => {
  const style: Record<string, string> = {};
  const layout = props.market?.mapLayout;
  if (layout?.imageUrl) {
    style.backgroundImage = `url("${layout.imageUrl}")`;
  }
  if (layout?.width && layout?.height) {
    style.aspectRatio = `${layout.width} / ${layout.height}`;
  }
  return style;
});
const attachedVendorsWithMapDrafts = computed(() =>
  attachedVendors.value
    .map((vendor) => {
      const mapX = Number(vendor.draftMapX);
      const mapY = Number(vendor.draftMapY);
      if (
        !Number.isFinite(mapX) ||
        !Number.isFinite(mapY) ||
        mapX < 0 ||
        mapX > 100 ||
        mapY < 0 ||
        mapY > 100
      ) {
        return null;
      }
      return {
        ...vendor,
        mapX,
        mapY,
      };
    })
    .filter(
      (
        vendor,
      ): vendor is EditableMarketVendor & { mapX: number; mapY: number } =>
        vendor !== null,
    ),
);

type Issue = NonNullable<ImportMarketVendorsResult["issues"]>[number];
const issueLine = (issue: Issue) =>
  t("platformMarkets.vendorImport.row", {
    index: issue.index + 1,
    name:
      issue.restaurantName ||
      issue.restaurantId ||
      t("platformMarkets.vendorImport.newVendor"),
    message: issue.message,
  });

const vendorMeta = (vendor: MarketVendor | MarketVendorCandidate) =>
  [
    vendor.city || t("platformMarkets.attached.noCity"),
    vendor.district || t("platformMarkets.attached.noDistrict"),
    vendor.type,
    vendor.category,
    vendor.supportsTakeaway && t("platformMarkets.attached.takeaway"),
    vendor.supportsDelivery && t("platformMarkets.attached.delivery"),
  ]
    .filter(Boolean)
    .join(" · ");

function markSearchIndexStale(message: string) {
  emit("stale", message);
}

// Keyed by id: a reload hands in a new object for the market being edited.
watch(
  () => props.market?.id,
  () => {
    formError.value = "";
    vendorImportError.value = "";
    vendorImportResult.value = null;
    vendorImportDryRunResult.value = null;
    vendorImportText.value = "";
    resetVendorCandidateState();
    resetAttachedVendorState();
    if (!props.market) return;
    Object.assign(editForm, marketPublicProfileFormFromMarket(props.market));
    void loadAttachedVendors(props.market);
  },
  { immediate: true },
);

function loadVendorImportExample() {
  vendorImportError.value = "";
  vendorImportText.value =
    vendorImportFormat.value === "csv"
      ? buildMarketVendorImportTemplate()
      : JSON.stringify(
          [
            {
              restaurantId: "restaurant-1",
              stallNumber: "A-01",
              mapPosition: { x: 20, y: 35 },
              isPrimary: true,
            },
            {
              name: "新店鋪",
              type: "market_stall",
              category: "food",
              address: "台中市西屯區文華路 100 號",
              district: "西屯區",
              stallNumber: "B-02",
              mapPosition: { x: 62, y: 58 },
            },
          ],
          null,
          2,
        );
}

function setVendorImportFormat(format: MarketVendorImportFormat) {
  vendorImportFormat.value = format;
  vendorImportError.value = "";
  vendorImportResult.value = null;
  vendorImportDryRunResult.value = null;
  vendorImportText.value = "";
}

function parsedVendorsForImport(): ImportMarketVendorInput[] {
  const parsed = vendorImportPreview.value;
  if (!parsed.vendors.length || parsed.errors.length) {
    throw new Error(
      parsed.errors[0] ?? t("platformMarkets.vendorImport.formatError"),
    );
  }

  return parsed.vendors;
}

async function dryRunVendorsForMarket() {
  if (!props.market) return;

  vendorImportError.value = "";
  vendorImportResult.value = null;

  let vendors: ImportMarketVendorInput[];
  try {
    vendors = parsedVendorsForImport();
  } catch (error) {
    vendorImportError.value =
      error instanceof Error
        ? error.message
        : t("platformMarkets.vendorImport.dataError");
    return;
  }

  isDryRunningVendors.value = true;
  try {
    vendorImportDryRunResult.value = await marketsService.importVendors(
      props.market.id,
      vendors,
      { dryRun: true },
    );
  } catch (error) {
    console.error("Failed to dry-run market vendors:", error);
    vendorImportError.value = t("platformMarkets.vendorImport.dryRunFailed");
  } finally {
    isDryRunningVendors.value = false;
  }
}

async function importVendorsForMarket() {
  if (!props.market) return;

  vendorImportError.value = "";
  vendorImportResult.value = null;
  vendorImportDryRunResult.value = null;

  let vendors: ImportMarketVendorInput[];
  try {
    vendors = parsedVendorsForImport();
  } catch (error) {
    vendorImportError.value =
      error instanceof Error
        ? error.message
        : t("platformMarkets.vendorImport.dataError");
    return;
  }

  isImportingVendors.value = true;
  try {
    vendorImportResult.value = await marketsService.importVendors(
      props.market.id,
      vendors,
    );
    vendorImportText.value = "";
    markSearchIndexStale(t("platformMarkets.stale.imported"));
    await props.reload();
    await loadAttachedVendors(props.market, true);
  } catch (error) {
    console.error("Failed to import market vendors:", error);
    vendorImportError.value = t("platformMarkets.vendorImport.failed");
  } finally {
    isImportingVendors.value = false;
  }
}

function resetAttachedVendorState() {
  attachedVendors.value = [];
  attachedVendorError.value = "";
  isLoadingAttachedVendors.value = false;
  attachedVendorQuery.value = "";
  attachedVendorPage.value = 1;
  attachedVendorTotal.value = 0;
  selectedMapVendorId.value = "";
}

function editableMarketVendor(vendor: MarketVendor): EditableMarketVendor {
  return {
    ...vendor,
    draftStallNumber: vendor.stallNumber ?? "",
    draftLocationLabel: vendor.locationLabel ?? "",
    draftMapX:
      vendor.mapPosition?.x != null ? String(vendor.mapPosition.x) : "",
    draftMapY:
      vendor.mapPosition?.y != null ? String(vendor.mapPosition.y) : "",
    draftIsPrimary: vendor.isPrimary,
  };
}

function hasUnsavedEdits(row: EditableMarketVendor) {
  const saved = editableMarketVendor(row);
  return (
    row.isSaving ||
    row.isRemoving ||
    row.draftStallNumber !== saved.draftStallNumber ||
    row.draftLocationLabel !== saved.draftLocationLabel ||
    String(row.draftMapX) !== saved.draftMapX ||
    String(row.draftMapY) !== saved.draftMapY ||
    row.draftIsPrimary !== saved.draftIsPrimary
  );
}

/** `keepDrafts`: a refresh after a write must not wipe edits in other rows. */
// shortcut: a row the refresh pushes off this page loses its draft; keep a
// per-id draft store if operators report it.
async function loadAttachedVendors(market = props.market, keepDrafts = false) {
  if (!market) return;

  attachedVendorError.value = "";
  isLoadingAttachedVendors.value = true;

  try {
    const result = await marketsService.listMarketVendors(market.slug, {
      q: attachedVendorQuery.value.trim() || undefined,
      page: attachedVendorPage.value,
      limit: attachedVendorLimit,
    });
    if (props.market?.id !== market.id) return;
    const rows = new Map(
      attachedVendors.value.map((row) => [row.restaurantId, row]),
    );
    attachedVendors.value = result.vendors.map((vendor) => {
      const row = rows.get(vendor.restaurantId);
      return keepDrafts && row && hasUnsavedEdits(row)
        ? row
        : editableMarketVendor(vendor);
    });
    if (
      selectedMapVendorId.value &&
      !attachedVendors.value.some(
        (vendor) => vendor.restaurantId === selectedMapVendorId.value,
      )
    ) {
      selectedMapVendorId.value = "";
    }
    attachedVendorTotal.value = result.total;
    attachedVendorPage.value = result.page;
  } catch (error) {
    console.error("Failed to load attached market vendors:", error);
    if (props.market?.id !== market.id) return;
    attachedVendorError.value = t("platformMarkets.attached.loadFailed");
    if (keepDrafts) return;
    attachedVendors.value = [];
    attachedVendorTotal.value = 0;
  } finally {
    if (props.market?.id === market.id) {
      isLoadingAttachedVendors.value = false;
    }
  }
}

function searchAttachedVendors() {
  attachedVendorPage.value = 1;
  void loadAttachedVendors();
}

function goToAttachedVendorPage(page: number) {
  attachedVendorPage.value = Math.min(
    Math.max(1, page),
    attachedVendorPageCount.value,
  );
  void loadAttachedVendors();
}

function placeSelectedVendorOnMap(event: MouseEvent) {
  if (!selectedMapVendorId.value) return;

  const vendor = attachedVendors.value.find(
    (item) => item.restaurantId === selectedMapVendorId.value,
  );
  if (!vendor) return;

  const target = event.currentTarget;
  if (!(target instanceof HTMLElement)) return;

  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const x = Math.min(
    100,
    Math.max(0, ((event.clientX - rect.left) / rect.width) * 100),
  );
  const y = Math.min(
    100,
    Math.max(0, ((event.clientY - rect.top) / rect.height) * 100),
  );

  vendor.draftMapX = String(Math.round(x));
  vendor.draftMapY = String(Math.round(y));
}

async function saveAttachedVendor(vendor: EditableMarketVendor) {
  if (!props.market) return;
  const marketId = props.market.id;

  vendor.isSaving = true;
  attachedVendorError.value = "";

  try {
    const changes = {
      stallNumber: vendor.draftStallNumber.trim() || null,
      locationLabel: vendor.draftLocationLabel.trim() || null,
      mapPosition: parseMapPositionDraft(vendor),
      isPrimary: vendor.draftIsPrimary,
    };
    await marketsService.updateVendor(marketId, vendor.restaurantId, changes);
    const row = attachedVendors.value.find(
      (item) => item.restaurantId === vendor.restaurantId,
    );
    if (row && props.market?.id === marketId) Object.assign(row, changes);
    markSearchIndexStale(t("platformMarkets.stale.updated"));
    await props.reload();
  } catch (error) {
    console.error("Failed to update attached market vendor:", error);
    attachedVendorError.value = t("platformMarkets.attached.saveFailed");
  } finally {
    vendor.isSaving = false;
  }
}

function parseMapPositionDraft(vendor: EditableMarketVendor) {
  const rawX = String(vendor.draftMapX ?? "").trim();
  const rawY = String(vendor.draftMapY ?? "").trim();
  if (!rawX && !rawY) return null;

  const x = Number(rawX);
  const y = Number(rawY);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 ||
    x > 100 ||
    y < 0 ||
    y > 100
  ) {
    throw new Error("Map position must be a percentage between 0 and 100");
  }

  return { x, y };
}

async function removeAttachedVendor(vendor: EditableMarketVendor) {
  if (!props.market) return;
  const confirmed = await confirm({
    type: "danger",
    title: t("platformMarkets.attached.removeTitle"),
    message: t("platformMarkets.attached.removeMessage", {
      vendor: vendor.name,
      market: props.market.name,
    }),
    confirmLabel: t("platformMarkets.attached.remove"),
  });
  if (!confirmed || !props.market) return;

  vendor.isRemoving = true;
  attachedVendorError.value = "";

  try {
    await marketsService.removeVendor(props.market.id, vendor.restaurantId);
    if (attachedVendors.value.length === 1 && attachedVendorPage.value > 1) {
      attachedVendorPage.value -= 1;
    }
    attachedVendors.value = attachedVendors.value.filter(
      (item) => item.restaurantId !== vendor.restaurantId,
    );
    attachedVendorTotal.value -= 1;
    if (selectedMapVendorId.value === vendor.restaurantId) {
      selectedMapVendorId.value = "";
    }
    markSearchIndexStale(t("platformMarkets.stale.removed"));
    await loadAttachedVendors(props.market, true);
    await props.reload();
  } catch (error) {
    console.error("Failed to remove attached market vendor:", error);
    attachedVendorError.value = t("platformMarkets.attached.removeFailed");
  } finally {
    vendor.isRemoving = false;
  }
}

function resetVendorCandidateState() {
  vendorCandidateQuery.value = "";
  vendorCandidates.value = [];
  vendorCandidateError.value = "";
  vendorAttachMessage.value = "";
  vendorCandidateSearched.value = false;
  Object.keys(vendorCandidateStalls).forEach((key) => {
    delete vendorCandidateStalls[key];
  });
  Object.keys(vendorCandidateLocationLabels).forEach((key) => {
    delete vendorCandidateLocationLabels[key];
  });
  Object.keys(vendorCandidatePrimary).forEach((key) => {
    delete vendorCandidatePrimary[key];
  });
}

async function loadVendorCandidates() {
  if (!props.market) return;

  vendorCandidateError.value = "";
  vendorAttachMessage.value = "";
  isLoadingVendorCandidates.value = true;
  vendorCandidateSearched.value = true;

  try {
    const result = await marketsService.searchVendorCandidates({
      q: vendorCandidateQuery.value.trim() || undefined,
      marketId: props.market.id,
      limit: 10,
    });
    vendorCandidates.value = result.restaurants;
    Object.keys(vendorCandidateStalls).forEach((key) => {
      if (!result.restaurants.some((candidate) => candidate.id === key)) {
        delete vendorCandidateStalls[key];
        delete vendorCandidateLocationLabels[key];
        delete vendorCandidatePrimary[key];
      }
    });
  } catch (error) {
    console.error("Failed to load market vendor candidates:", error);
    vendorCandidateError.value = t("platformMarkets.candidates.searchFailed");
    vendorCandidates.value = [];
  } finally {
    isLoadingVendorCandidates.value = false;
  }
}

async function attachVendorCandidate(candidate: MarketVendorCandidate) {
  const market = props.market;
  if (!market || attachWrites.isPending(candidate.id)) return;

  vendorCandidateError.value = "";
  vendorAttachMessage.value = "";

  await attachWrites.run(candidate.id, async () => {
    try {
      const stallNumber = vendorCandidateStalls[candidate.id]?.trim();
      const locationLabel = vendorCandidateLocationLabels[candidate.id]?.trim();
      await marketsService.addVendor(market.id, {
        restaurantId: candidate.id,
        stallNumber: stallNumber || null,
        locationLabel: locationLabel || null,
        isPrimary: Boolean(vendorCandidatePrimary[candidate.id]),
      });
      vendorAttachMessage.value = t("platformMarkets.candidates.added", {
        name: candidate.name,
      });
      vendorCandidates.value = vendorCandidates.value.filter(
        (item) => item.id !== candidate.id,
      );
      delete vendorCandidateStalls[candidate.id];
      delete vendorCandidateLocationLabels[candidate.id];
      delete vendorCandidatePrimary[candidate.id];
      markSearchIndexStale(t("platformMarkets.stale.attached"));
      await props.reload();
      await loadAttachedVendors(props.market, true);
    } catch (error) {
      console.error("Failed to attach market vendor candidate:", error);
      vendorCandidateError.value = t("platformMarkets.candidates.addFailed");
    }
  });
}

async function saveMarketProfile() {
  if (!props.market) return;

  formError.value = "";
  let payload;
  try {
    payload = buildMarketPublicProfilePayload(editForm);
  } catch (error) {
    formError.value =
      error instanceof Error
        ? error.message
        : t("platformMarkets.form.invalid");
    return;
  }

  isSaving.value = true;
  try {
    await marketsService.updateMarketPublicProfile(props.market.id, payload);
    await props.reload();
    toast.success(t("platformMarkets.form.saved"));
    emit("close");
  } catch (error) {
    console.error("Failed to update market public profile:", error);
    formError.value = t("platformMarkets.form.saveFailed");
  } finally {
    isSaving.value = false;
  }
}
</script>
