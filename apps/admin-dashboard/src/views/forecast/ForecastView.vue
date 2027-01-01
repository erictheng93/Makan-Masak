<template>
  <div class="ui-page">
    <div class="ui-page-heading">
      <div>
        <h1>{{ t("forecast.title") }}</h1>
        <p>{{ t("forecast.subtitle") }}</p>
      </div>
      <div class="ui-toolbar">
        <button class="btn-secondary" :disabled="loading" @click="loadForecast">
          <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("common.refresh") }}
        </button>
        <button
          class="btn-primary"
          :disabled="generating"
          @click="generateForecast"
        >
          {{ generating ? t("forecast.generating") : t("forecast.generate") }}
        </button>
      </div>
    </div>

    <p v-if="isStale" class="ui-panel p-4 text-sm text-ios-orange">
      {{ t("forecast.staleWarning") }}
    </p>

    <p
      v-if="feedback"
      class="text-sm"
      :class="feedback.kind === 'error' ? 'text-ios-red' : 'text-ios-green'"
      :role="feedback.kind === 'error' ? 'alert' : 'status'"
    >
      {{ feedback.message }}
    </p>

    <ForecastDatePicker
      :start-date="startDate"
      :end-date="endDate"
      @update:start-date="startDate = $event"
      @update:end-date="endDate = $event"
    />

    <div class="ui-tabs self-start" role="tablist">
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'forecast'"
        @click="activeTab = 'forecast'"
      >
        {{ t("forecast.forecastTab") }}
      </button>
      <button
        type="button"
        role="tab"
        data-testid="forecast-accuracy-tab"
        :aria-selected="activeTab === 'accuracy'"
        @click="
          activeTab = 'accuracy';
          loadAccuracy();
        "
      >
        {{ t("forecast.accuracyTab") }}
      </button>
      <!-- Hidden without the inventory module: this tab's forecast read and
           its procurement list both 403 without it. -->
      <button
        v-if="hasIngredientForecast"
        type="button"
        role="tab"
        data-testid="forecast-ingredient-tab"
        :aria-selected="activeTab === 'ingredients'"
        @click="
          activeTab = 'ingredients';
          loadIngredientForecast();
        "
      >
        {{ t("forecast.ingredientTab") }}
      </button>
    </div>

    <!-- Forecast Tab -->
    <template v-if="activeTab === 'forecast'">
      <div
        v-if="loading && forecastItems.length === 0"
        class="ui-panel space-y-3 p-4"
      >
        <div v-for="n in 5" :key="n" class="ui-skeleton h-10" />
      </div>
      <template v-else>
        <ForecastAlerts v-if="alerts.length > 0" :alerts="alerts" />
        <ForecastTable
          v-if="forecastItems.length > 0"
          :class="loading && 'opacity-50'"
          :aria-busy="loading"
          :items="forecastItems"
        />
        <div
          v-else-if="forecastLoaded"
          data-testid="forecast-empty"
          class="ui-panel ui-empty-state"
        >
          <p>{{ t("forecast.emptyForecastHistory") }}</p>
          <p v-if="generatedEmpty" role="status" class="text-ios-orange">
            {{ t("forecast.notEnoughData") }}
          </p>
        </div>
      </template>
    </template>

    <!-- Accuracy Tab -->
    <template v-else-if="activeTab === 'accuracy'">
      <LoadError
        v-if="accuracyError"
        class="ui-panel"
        :title="t('forecast.accuracyLoadFailed')"
        @retry="loadAccuracy"
      />
      <ForecastAccuracyTab
        v-else
        :items="accuracyItems"
        :loading="accuracyLoading"
      />
    </template>

    <!-- Ingredient Forecast Tab -->
    <template v-else-if="activeTab === 'ingredients'">
      <div
        v-if="ingredientLoading && ingredientForecastItems.length === 0"
        class="ui-panel space-y-3 p-4"
      >
        <div v-for="n in 5" :key="n" class="ui-skeleton h-10" />
      </div>
      <LoadError
        v-else-if="ingredientError"
        class="ui-panel"
        :title="ingredientError"
        @retry="loadIngredientForecast"
      />
      <div
        v-else-if="ingredientForecastItems.length === 0"
        class="ui-panel ui-empty-state"
      >
        <p>{{ t("forecast.noData") }}</p>
        <p v-if="generatedEmpty" role="status" class="text-ios-orange">
          {{ t("forecast.notEnoughData") }}
        </p>
      </div>
      <template v-else>
        <IngredientForecastTable :items="ingredientForecastItems" />
        <ProcurementList
          :items="ingredientForecastItems"
          :ingredient-details="ingredientDetailsMap"
        />
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useI18n } from "@/i18n";
import { ArrowPathIcon } from "@heroicons/vue/24/outline";
import { forecastApi } from "@/services/forecastApi";
import { ingredientApi } from "@/services/ingredientApi";
import { useAuthStore } from "@/stores/auth";
import { markErrorHandled } from "@/utils/errorHandler";
import { useModuleAccessStore } from "@makanmasak/shared/stores/moduleAccess";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ForecastDatePicker from "@/components/forecast/ForecastDatePicker.vue";
import ForecastTable from "@/components/forecast/ForecastTable.vue";
import ForecastAlerts from "@/components/forecast/ForecastAlerts.vue";
import ForecastAccuracyTab from "@/components/forecast/ForecastAccuracyTab.vue";
import IngredientForecastTable from "@/components/forecast/IngredientForecastTable.vue";
import ProcurementList from "@/components/forecast/ProcurementList.vue";
import type {
  ForecastItemResult,
  ForecastAccuracyItem,
  ForecastAlert,
  IngredientForecastItem,
} from "@makanmasak/shared-types";

const { t } = useI18n();
const authStore = useAuthStore();

const loading = ref(false);
const generating = ref(false);
const accuracyLoading = ref(false);
const ingredientLoading = ref(false);
const isStale = ref(false);
const feedback = ref<{ kind: "success" | "error"; message: string } | null>(
  null,
);
const ingredientError = ref("");
/** The last Generate came back with nothing for this range. */
const generatedEmpty = ref(false);
// A reply for a range no longer selected is dropped.
let latestForecast = 0;
let latestAccuracy = 0;
let latestIngredientForecast = 0;
const forecastLoaded = ref(false);
const accuracyError = ref(false);
const activeTab = ref<"forecast" | "accuracy" | "ingredients">("forecast");

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
const startDate = ref(formatLocalDate(tomorrow));
const endDate = ref(formatLocalDate(tomorrow));

const forecastItems = ref<ForecastItemResult[]>([]);
const alerts = ref<ForecastAlert[]>([]);
const accuracyItems = ref<ForecastAccuracyItem[]>([]);
const ingredientForecastItems = ref<IngredientForecastItem[]>([]);
const ingredientDetailsMap = ref(
  new Map<number, { supplier: string | null; costPerUnit: number | null }>(),
);

const restaurantId = computed(() => authStore.restaurantId || "");

// Ingredient forecasting and the procurement list live behind the `inventory`
// module, while the rest of this view only needs `analytics`. Without this
// check a pro-tier shop would hit 403s the moment it pressed Generate.
const moduleAccess = useModuleAccessStore();
const hasIngredientForecast = computed(
  () => moduleAccess.effectiveModules?.inventory === true,
);

async function loadForecast(): Promise<boolean> {
  if (!restaurantId.value) return false;
  const request = ++latestForecast;
  loading.value = true;
  forecastLoaded.value = false;
  try {
    const forecasts = await forecastApi.getForecast(restaurantId.value, {
      startDate: startDate.value,
      endDate: endDate.value,
    });
    if (request !== latestForecast) return false;
    forecastItems.value = forecasts.flatMap((f) => f.items);
    isStale.value = forecasts.some((f) => f.stale);

    const alertsData = await forecastApi.getAlerts(restaurantId.value);
    if (request !== latestForecast) return false;
    alerts.value = alertsData;
    forecastLoaded.value = true;
    if (feedback.value?.kind === "error") feedback.value = null;
    return true;
  } catch (error) {
    markErrorHandled(error);
    if (request !== latestForecast) return false;
    console.error("Failed to load forecast:", error);
    feedback.value = { kind: "error", message: t("forecast.loadFailed") };
    return false;
  } finally {
    if (request === latestForecast) loading.value = false;
  }
}

async function generateForecast() {
  if (!restaurantId.value || generating.value) return;
  generating.value = true;
  feedback.value = null;
  generatedEmpty.value = false;
  const range = `${startDate.value}/${endDate.value}`;
  try {
    if (hasIngredientForecast.value) {
      await forecastApi.generateIngredientForecast(restaurantId.value, {
        startDate: startDate.value,
        endDate: endDate.value,
      });
    } else {
      await forecastApi.generate(restaurantId.value, {
        startDate: startDate.value,
        endDate: endDate.value,
      });
    }
    const loaded = await loadForecast();
    if (hasIngredientForecast.value && activeTab.value === "ingredients") {
      await loadIngredientForecast();
    }
    if (loaded && range === `${startDate.value}/${endDate.value}`) {
      const shown =
        activeTab.value === "ingredients"
          ? ingredientForecastItems.value
          : forecastItems.value;
      if (shown.length === 0) generatedEmpty.value = true;
      else
        feedback.value = { kind: "success", message: t("forecast.generated") };
    }
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to generate forecast:", error);
    feedback.value = { kind: "error", message: t("forecast.generateFailed") };
  } finally {
    generating.value = false;
  }
}

async function loadAccuracy() {
  if (!restaurantId.value) return;
  const request = ++latestAccuracy;
  accuracyLoading.value = true;
  accuracyError.value = false;
  try {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 7);
    const items = await forecastApi.getAccuracy(restaurantId.value, {
      startDate: formatLocalDate(start),
      endDate: formatLocalDate(end),
    });
    if (request === latestAccuracy) accuracyItems.value = items;
  } catch (error) {
    markErrorHandled(error);
    if (request !== latestAccuracy) return;
    console.error("Failed to load accuracy:", error);
    accuracyError.value = true;
  } finally {
    if (request === latestAccuracy) accuracyLoading.value = false;
  }
}

async function loadIngredientForecast() {
  if (!restaurantId.value) return;
  // Guarded for the same reason as generateForecast: both the forecast read
  // and the procurement list's /ingredients call require the inventory module.
  if (!hasIngredientForecast.value) return;
  const request = ++latestIngredientForecast;
  ingredientLoading.value = true;
  ingredientError.value = "";
  try {
    const forecasts = await forecastApi.getIngredientForecast(
      restaurantId.value,
      {
        startDate: startDate.value,
        endDate: endDate.value,
      },
    );
    if (request !== latestIngredientForecast) return;
    ingredientForecastItems.value = forecasts.flatMap((f) => f.ingredients);

    // Load ingredient details for procurement list. The endpoint caps `limit`
    // at 100, so this has to page; ingredientApi.listAll owns that loop.
    const ingredients = await ingredientApi.listAll(restaurantId.value);
    if (request !== latestIngredientForecast) return;
    const detailsMap = new Map<
      number,
      { supplier: string | null; costPerUnit: number | null }
    >();
    for (const ing of ingredients) {
      detailsMap.set(ing.id, {
        supplier: ing.supplier,
        costPerUnit: ing.costPerUnit,
      });
    }
    ingredientDetailsMap.value = detailsMap;
  } catch (error) {
    markErrorHandled(error);
    if (request !== latestIngredientForecast) return;
    console.error("Failed to load ingredient forecast:", error);
    ingredientForecastItems.value = [];
    ingredientDetailsMap.value = new Map();
    ingredientError.value = t("forecast.ingredientLoadFailed");
  } finally {
    if (request === latestIngredientForecast) ingredientLoading.value = false;
  }
}

watch([startDate, endDate], () => {
  feedback.value = null;
  generatedEmpty.value = false;
  if (activeTab.value === "forecast") loadForecast();
  else if (activeTab.value === "ingredients") loadIngredientForecast();
});

onMounted(() => loadForecast());
</script>
