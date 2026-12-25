<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useToast } from "vue-toastification";
import {
  marketsApi,
  policiesApi,
  type PolicyDefinition,
  type PolicyScopeState,
  type PolicyScopeType,
} from "@/services/api";
import type { Market } from "@/types";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useI18n } from "@/i18n";

const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();

const COUNTRIES = ["TW", "MY"] as const;

const definitions = ref<PolicyDefinition[]>([]);
const scopeType = ref<PolicyScopeType>("country");
const scopeId = ref<string>("TW");
const state = ref<PolicyScopeState | null>(null);
const marketOptions = ref<Market[]>([]);
/** 表單草稿：清單類是勾選的值，比率類是百分比字串。 */
const drafts = ref<Record<string, string[] | string>>({});
const saving = ref<string | null>(null);
const failed = ref(false);

const visibleDefinitions = computed(() =>
  definitions.value.filter((definition) =>
    definition.scopes.includes(scopeType.value),
  ),
);

const labelKey = (key: string) => `policies.keys.${key.replace(/\./g, "_")}`;

function toDraft(definition: PolicyDefinition, value: unknown) {
  if (definition.ui.kind === "list") {
    return Array.isArray(value) ? (value as string[]) : [];
  }
  return typeof value === "number" ? String(value / 100) : "";
}

const savedDraft = (definition: PolicyDefinition) =>
  toDraft(definition, state.value?.policies[definition.key]?.value);

const comparable = (draft: string[] | string | undefined) =>
  Array.isArray(draft) ? [...draft].sort().join() : String(draft ?? "");

const isDirty = (definition: PolicyDefinition) =>
  !!state.value &&
  comparable(drafts.value[definition.key]) !==
    comparable(savedDraft(definition));

/** `done` 是剛存完的那一項；其他還沒存的編輯要留著。 */
async function loadScope(done?: string) {
  const unsaved = done
    ? definitions.value.filter((d) => d.key !== done && isDirty(d))
    : [];
  const kept = unsaved.map((d) => [d.key, drafts.value[d.key]] as const);
  state.value = await policiesApi.list(scopeType.value, scopeId.value);
  drafts.value = Object.fromEntries([
    ...definitions.value.map((d) => [d.key, savedDraft(d)]),
    ...kept,
  ]);
}

async function mayLeaveScope() {
  if (!visibleDefinitions.value.some(isDirty)) return true;
  return confirm({
    type: "warning",
    title: t("policies.discard.title"),
    message: t("policies.discard.message"),
    confirmLabel: t("policies.discard.confirm"),
  });
}

async function selectScope(type: PolicyScopeType, id: string) {
  if (scopeType.value === type && scopeId.value === id) return;
  if (!(await mayLeaveScope())) return;
  scopeType.value = type;
  scopeId.value = id;
  state.value = null;
  await loadScope();
}

async function selectMarket(event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value) await selectScope("market", select.value);
  select.value = scopeType.value === "market" ? scopeId.value : "";
}

const optionLabel = (option: string) => {
  const key = `policies.options.${option}`;
  const label = t(key);
  return label === key ? option : label;
};

const isSet = (key: string) => state.value?.policies[key] !== undefined;

/**
 * A percentage the API will accept: present and within 0–100. Without this an
 * emptied field saved as Number("") = 0, silently setting a 0% cap or rate.
 */
function canSave(definition: PolicyDefinition): boolean {
  if (definition.ui.kind !== "bps") return true;
  const draft = String(drafts.value[definition.key] ?? "").trim();
  if (draft === "") return false;
  const bps = Number(draft) * 100;
  return Number.isFinite(bps) && bps >= 0 && bps <= 10000;
}

function draftValue(definition: PolicyDefinition): unknown {
  const draft = drafts.value[definition.key];
  if (definition.ui.kind === "list") return draft as string[];
  // 百分比 → bps；四捨五入避免 6.5 * 100 的浮點誤差。
  return Math.round(Number(draft) * 100);
}

/** 國別未知門檻回傳的店家數；其他錯誤回 null。 */
function unknownCountryCount(error: unknown): number | null {
  const apiError = (
    error as {
      response?: {
        data?: { error?: { code?: string; details?: { count?: number } } };
      };
    }
  )?.response?.data?.error;
  return apiError?.code === "POLICY_BLOCKED_BY_UNKNOWN_COUNTRY"
    ? (apiError.details?.count ?? null)
    : null;
}

async function save(definition: PolicyDefinition) {
  if (!canSave(definition)) return;
  saving.value = definition.key;
  const value = draftValue(definition);
  try {
    let acknowledgedCount: number | undefined;
    for (;;) {
      try {
        if (acknowledgedCount === undefined) {
          await policiesApi.set(
            scopeType.value,
            scopeId.value,
            definition.key,
            value,
          );
        } else {
          await policiesApi.set(
            scopeType.value,
            scopeId.value,
            definition.key,
            value,
            acknowledgedCount,
          );
        }
        break;
      } catch (error) {
        const count = unknownCountryCount(error);
        if (count === null) throw error;
        const proceed = await confirm({
          type: "warning",
          title: t("policies.unknownCountryTitle"),
          message: t("policies.confirmUnknownCountry", { count }),
          confirmLabel: t("policies.saveAnyway"),
        });
        if (!proceed) return;
        acknowledgedCount = count;
      }
    }
    toast.success(t("policies.toast.saved"));
    await loadScope(definition.key);
  } finally {
    saving.value = null;
  }
}

async function clear(definition: PolicyDefinition) {
  saving.value = definition.key;
  try {
    await policiesApi.clear(scopeType.value, scopeId.value, definition.key);
    toast.success(t("policies.toast.cleared"));
    await loadScope(definition.key);
  } finally {
    saving.value = null;
  }
}

/** The markets endpoint caps a page at 100; walk every page. */
async function loadAllMarkets(): Promise<Market[]> {
  const all: Market[] = [];
  for (let page = 1; ; page += 1) {
    const result = await marketsApi.list({ limit: 100, page });
    all.push(...result.markets);
    if (result.markets.length === 0 || all.length >= result.total) return all;
  }
}

async function load() {
  failed.value = false;
  try {
    const [registry, markets] = await Promise.all([
      policiesApi.registry(),
      loadAllMarkets(),
    ]);
    definitions.value = registry;
    marketOptions.value = markets;
    await loadScope();
  } catch {
    failed.value = true;
  }
}

onMounted(load);
</script>

<template>
  <div class="ui-page" data-testid="management-policies-page">
    <header class="ui-page-heading">
      <h1>{{ t("policies.title") }}</h1>
      <p>{{ t("policies.subtitle") }}</p>
    </header>

    <div class="ui-toolbar">
      <div class="ui-tabs">
        <button
          v-for="code in COUNTRIES"
          :key="code"
          type="button"
          class="min-h-11"
          :aria-pressed="scopeType === 'country' && scopeId === code"
          :data-testid="`policies-country-${code}`"
          @click="selectScope('country', code)"
        >
          {{ t(`policies.countries.${code}`) }}
        </button>
      </div>
      <select
        data-testid="policies-market-select"
        :aria-label="t('policies.scope.market')"
        :value="scopeType === 'market' ? scopeId : ''"
        @change="selectMarket"
      >
        <option value="">{{ t("policies.scope.marketPlaceholder") }}</option>
        <option
          v-for="market in marketOptions"
          :key="market.id"
          :value="market.id"
        >
          {{ market.name }}（{{ market.city }}）
        </option>
      </select>
    </div>

    <p
      v-if="
        scopeType === 'country' && (state?.restaurantsWithoutCountry ?? 0) > 0
      "
      class="text-sm text-ios-orange"
      role="status"
      data-testid="policies-unknown-country"
    >
      {{
        t("policies.unknownCountryWarning", {
          count: state?.restaurantsWithoutCountry ?? 0,
        })
      }}
    </p>

    <div v-if="failed" class="ui-panel ui-empty-state" role="alert">
      <h2>{{ t("common.loadFailed") }}</h2>
      <button type="button" class="btn-secondary mt-2" @click="load">
        {{ t("common.retry") }}
      </button>
    </div>
    <div
      v-else-if="!state"
      class="space-y-4"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 3" :key="n" class="ui-skeleton h-32" />
    </div>
    <div v-else class="ui-panel divide-y divide-ios-separator">
      <section
        v-for="definition in visibleDefinitions"
        :key="definition.key"
        class="space-y-3 p-4 sm:p-6"
        :data-testid="`policy-row-${definition.key}`"
        :data-state="isSet(definition.key) ? 'set' : 'unset'"
        :data-dirty="isDirty(definition)"
      >
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-base font-semibold">
              {{ t(labelKey(definition.key)) }}
            </h2>
            <span v-if="isDirty(definition)" class="badge badge-warning">
              {{ t("policies.unsaved") }}
            </span>
          </div>
          <p class="text-xs text-ios-secondary">
            {{ t(`policies.merge.${definition.merge}`) }}
            <template v-if="!isSet(definition.key)">
              · {{ t("policies.inherited") }}
            </template>
          </p>
        </div>

        <div
          v-if="definition.ui.kind === 'list'"
          class="grid grid-cols-2 gap-x-4 lg:grid-cols-4"
        >
          <label
            v-for="option in definition.ui.options"
            :key="option"
            class="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
          >
            <input
              v-model="drafts[definition.key]"
              type="checkbox"
              :value="option"
              :data-testid="`policy-option-${definition.key}-${option}`"
            />
            {{ optionLabel(option) }}
          </label>
        </div>
        <label v-else class="flex items-center gap-2 text-sm">
          <input
            v-model="drafts[definition.key]"
            class="w-32"
            type="number"
            min="0"
            max="100"
            step="0.01"
            inputmode="decimal"
            :aria-label="t(labelKey(definition.key))"
            :data-testid="`policy-input-${definition.key}`"
          />
          %
        </label>

        <div class="flex justify-end gap-2">
          <button
            v-if="isSet(definition.key)"
            type="button"
            class="btn-ghost"
            :disabled="saving === definition.key"
            :data-testid="`policy-clear-${definition.key}`"
            @click="clear(definition)"
          >
            {{ t("policies.actions.clear") }}
          </button>
          <button
            type="button"
            :class="isDirty(definition) ? 'btn-primary' : 'btn-secondary'"
            :disabled="saving === definition.key || !canSave(definition)"
            :data-testid="`policy-save-${definition.key}`"
            @click="save(definition)"
          >
            {{ t("policies.actions.save") }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
