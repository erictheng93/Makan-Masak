<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("pages.platformPolicies") }}</h1>
      <p>{{ t("platformPolicies.subtitle") }}</p>
    </header>

    <div class="ui-toolbar">
      <div class="ui-tabs">
        <button
          v-for="code in COUNTRIES"
          :key="code"
          type="button"
          class="min-h-11"
          :aria-pressed="isCountry(code)"
          :data-testid="`policies-country-${code}`"
          @click="selectScope({ type: 'country', id: code })"
        >
          {{ t(`platformPolicies.countries.${code}`) }}
        </button>
      </div>
      <select
        data-testid="policies-market-select"
        :aria-label="t('platformPolicies.scope.market')"
        :value="scope.type === 'market' ? scope.id : ''"
        @change="selectMarket"
      >
        <option value="">
          {{ t("platformPolicies.scope.marketPlaceholder") }}
        </option>
        <option v-for="market in markets" :key="market.id" :value="market.id">
          {{ market.name }}（{{ market.city }}）
        </option>
      </select>
    </div>

    <p
      v-if="(state?.restaurantsWithoutCountry ?? 0) > 0"
      class="text-sm text-ios-orange"
      role="status"
      data-testid="policies-unknown-country"
    >
      {{
        t("platformPolicies.unknownCountryWarning", {
          count: state?.restaurantsWithoutCountry ?? 0,
        })
      }}
    </p>

    <LoadError
      v-if="loadError"
      class="ui-panel"
      data-testid="policies-load-error"
      :title="t('platformPolicies.loadFailed')"
      @retry="initialize"
    />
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
              {{ label(definition) }}
            </h2>
            <span v-if="isDirty(definition)" class="badge badge-warning">
              {{ t("platformPolicies.unsaved") }}
            </span>
          </div>
          <p class="text-xs text-ios-secondary">
            {{ t(`platformPolicies.merge.${definition.merge}`) }}
            <template v-if="!isSet(definition.key)">
              · {{ t("platformPolicies.inherited") }}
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
              :disabled="readOnly"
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
            :disabled="readOnly"
            :aria-label="label(definition)"
            :data-testid="`policy-input-${definition.key}`"
          />
          %
        </label>

        <div v-if="!readOnly" class="flex justify-end gap-2">
          <button
            v-if="isSet(definition.key)"
            type="button"
            class="btn-ghost"
            :disabled="busy"
            :data-testid="`policy-clear-${definition.key}`"
            @click="clear(definition)"
          >
            {{ t("platformPolicies.actions.clear") }}
          </button>
          <button
            type="button"
            :class="isDirty(definition) ? 'btn-primary' : 'btn-secondary'"
            :disabled="busy || !canSave(definition)"
            :data-testid="`policy-save-${definition.key}`"
            @click="save(definition)"
          >
            {{ t("platformPolicies.actions.save") }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useToast } from "vue-toastification";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useAsyncAction } from "@/composables/useAsyncAction";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useI18n } from "@/i18n";
import {
  platformPoliciesService,
  type PolicyDefinition,
  type PolicyMarket,
  type PolicyScope,
  type PolicyScopeState,
} from "@/services/platformPoliciesService";
import { useAuthStore } from "@/stores/auth";
import { markErrorHandled } from "@/utils/errorHandler";

const COUNTRIES = ["TW", "MY"] as const;

const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();
const authStore = useAuthStore();

/** Support admins read only; management-api refuses their writes anyway. */
const readOnly = computed(() => authStore.user?.adminTier === "support");

const definitions = ref<PolicyDefinition[]>([]);
const markets = ref<PolicyMarket[]>([]);
const scope = ref<PolicyScope>({ type: "country", id: "TW" });
const state = ref<PolicyScopeState | null>(null);
/** Checked values for a list policy, a percentage string for a rate. */
const drafts = ref<Record<string, string[] | string>>({});
const loadError = ref(false);

const visibleDefinitions = computed(() =>
  definitions.value.filter((definition) =>
    definition.scopes.includes(scope.value.type),
  ),
);

const isCountry = (code: string) =>
  scope.value.type === "country" && scope.value.id === code;
const isSet = (key: string) => state.value?.policies[key] !== undefined;
const label = (definition: PolicyDefinition) =>
  t(`platformPolicies.keys.${definition.key.replace(/\./g, "_")}`);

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

const optionLabel = (option: string) => {
  const key = `platformPolicies.options.${option}`;
  const text = t(key);
  return text === key ? option : text;
};

/** `done` is the key just written; edits to the other keys are kept. */
async function loadScope(done?: string) {
  const requested = scope.value;
  loadError.value = false;
  try {
    const loaded = await platformPoliciesService.list(requested);
    // A slower answer for the scope just left must not fill this one's form.
    if (scope.value !== requested) return;
    const kept = done
      ? definitions.value
          .filter((d) => d.key !== done && isDirty(d))
          .map((d) => [d.key, drafts.value[d.key]] as const)
      : [];
    state.value = loaded;
    drafts.value = Object.fromEntries([
      ...definitions.value.map((d) => [d.key, savedDraft(d)] as const),
      ...kept,
    ]);
  } catch (error) {
    if (scope.value !== requested) return;
    // The page itself shows the failure, so skip the client's toast.
    markErrorHandled(error);
    state.value = null;
    loadError.value = true;
  }
}

async function selectScope(next: PolicyScope) {
  if (scope.value.type === next.type && scope.value.id === next.id) return;
  if (
    visibleDefinitions.value.some(isDirty) &&
    !(await confirm({
      type: "warning",
      title: t("platformPolicies.discard.title"),
      message: t("platformPolicies.discard.message"),
      confirmLabel: t("platformPolicies.discard.confirm"),
    }))
  )
    return;
  scope.value = next;
  state.value = null;
  await loadScope();
}

async function selectMarket(event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value) await selectScope({ type: "market", id: select.value });
  // Backing out of the confirm leaves the scope, so put the picker back too.
  select.value = scope.value.type === "market" ? scope.value.id : "";
}

/**
 * A percentage the API will accept: present and within 0–100. Without this an
 * emptied field saves as Number("") = 0, silently setting a 0% cap or rate.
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
  if (definition.ui.kind === "list") return draft;
  // Percent to bps; rounding absorbs float error such as 6.35 * 100.
  return Math.round(Number(draft) * 100);
}

/** Shop count from the unknown-country refusal; null for any other error. */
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

/** Resolves false when the admin backs out of the confirm dialog. */
async function write(definition: PolicyDefinition): Promise<boolean> {
  // Fixed now: the admin may switch scope while a request is in flight.
  const target = scope.value;
  const value = draftValue(definition);
  let acknowledged: number | undefined;
  for (;;) {
    try {
      await platformPoliciesService.set(
        target,
        definition.key,
        value,
        acknowledged,
      );
      break;
    } catch (error) {
      const count = unknownCountryCount(error);
      if (count === null) throw error;
      const confirmed = await confirm({
        type: "warning",
        title: t("platformPolicies.unknownCountryTitle"),
        message: t("platformPolicies.confirmUnknownCountry", { count }),
        confirmLabel: t("platformPolicies.saveAnyway"),
      });
      if (!confirmed) return false;
      acknowledged = count;
    }
  }
  if (scope.value === target) await loadScope(definition.key);
  return true;
}

const { run: runSave, pending: saving } = useAsyncAction(write);

async function save(definition: PolicyDefinition) {
  if (!canSave(definition)) return;
  if (await runSave(definition)) {
    toast.success(t("platformPolicies.toast.saved"));
  }
}

const { run: clear, pending: clearing } = useAsyncAction(
  async (definition: PolicyDefinition) => {
    const target = scope.value;
    await platformPoliciesService.clear(target, definition.key);
    if (scope.value === target) await loadScope(definition.key);
  },
  { success: t("platformPolicies.toast.cleared") },
);

const busy = computed(() => saving.value || clearing.value);

async function initialize() {
  loadError.value = false;
  try {
    [definitions.value, markets.value] = await Promise.all([
      platformPoliciesService.registry(),
      platformPoliciesService.listMarkets(),
    ]);
  } catch (error) {
    markErrorHandled(error);
    loadError.value = true;
    return;
  }
  await loadScope();
}

onMounted(initialize);
</script>
