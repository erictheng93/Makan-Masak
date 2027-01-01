/**
 * Composable for AI Analytics API
 * Clean, type-safe API interactions
 */

import { ref, type Ref } from "vue";
import type {
  LLMProvider,
  AIAnalyticsReport,
  ProductAnalysis,
  TimeRangeParams,
  ConfigureAIRequest,
  TestAIProviderRequest,
} from "@makanmasak/ai-analytics";
import { api } from "@/services/api";
import { markErrorHandled } from "@/utils/errorHandler";
import { t } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

interface AIAnalyticsConfigResponse {
  config?: {
    provider: LLMProvider;
    model?: string;
    custom_base_url?: string;
  };
}

interface UseAIAnalyticsReturn {
  // State
  loading: Ref<boolean>;
  error: Ref<string | null>;
  errorCode: Ref<string | null>;

  // AI Configuration
  getConfig: (
    restaurantId: string,
  ) => Promise<AIAnalyticsConfigResponse | null>;
  saveConfig: (
    data: ConfigureAIRequest,
  ) => Promise<{ success: boolean; message?: string }>;
  testProvider: (
    data: TestAIProviderRequest,
  ) => Promise<{ success: boolean; latencyMs?: number; error?: string }>;
  getAvailableModels: (provider: LLMProvider) => Promise<string[]>;

  // AI Reports
  generateReport: (
    restaurantId: string,
    timeRange: TimeRangeParams,
    options?: { includeForecasting?: boolean; refreshCache?: boolean },
  ) => Promise<AIAnalyticsReport | null>;

  // Product Analytics
  getTrafficDrivers: (
    restaurantId: string,
    timeRange: string,
    limit?: number,
  ) => Promise<ProductAnalysis[]>;
  getBestsellers: (
    restaurantId: string,
    timeRange: string,
    limit?: number,
  ) => Promise<ProductAnalysis[]>;
  getProfitLeaders: (
    restaurantId: string,
    timeRange: string,
    limit?: number,
  ) => Promise<ProductAnalysis[]>;
  getAllProductAnalysis: (
    restaurantId: string,
    timeRange: string,
  ) => Promise<ProductAnalysis[]>;

  // Usage Stats
  getUsageStats: (
    restaurantId: string,
    startDate?: string,
    endDate?: string,
  ) => Promise<unknown[]>;
}

export function useAIAnalytics(): UseAIAnalyticsReturn {
  const loading = ref(false);
  const error = ref<string | null>(null);
  const errorCode = ref<string | null>(null);

  async function requestAI<T>(
    method: "GET" | "POST",
    endpoint: string,
    options: {
      data?: unknown;
      params?: Record<string, string | number | undefined>;
    } = {},
  ): Promise<T | null> {
    loading.value = true;
    error.value = null;
    errorCode.value = null;

    try {
      const url = `/ai-analytics${endpoint}`;
      const response =
        method === "GET"
          ? await api.get<T>(
              url,
              options.params
                ? { params: cleanParams(options.params) }
                : undefined,
            )
          : await api.post<T>(url, options.data);

      return response.data as T;
    } catch (err) {
      // Every caller shows `error` on the page, so no toast on top of it.
      markErrorHandled(err);
      const { message, code } = resolveUserFacingError(err, t, {
        codeKeys: {
          AI_PROVIDER_NOT_CONFIGURED: "aiAnalytics.providerNotConfiguredTitle",
          AI_PROVIDER_TEST_FAILED: "aiConfig.providerTestFailed",
        },
      });
      error.value = message;
      errorCode.value = code ?? null;
      console.error("AI Analytics API Error:", { endpoint, error: err });
      return null;
    } finally {
      loading.value = false;
    }
  }

  function cleanParams(
    params: Record<string, string | number | undefined>,
  ): Record<string, string | number> {
    return Object.fromEntries(
      Object.entries(params).filter(
        (entry): entry is [string, string | number] => entry[1] !== undefined,
      ),
    );
  }

  // AI Configuration APIs
  const getConfig = async (restaurantId: string) => {
    const data = await requestAI<AIAnalyticsConfigResponse>(
      "GET",
      `/config/${restaurantId}`,
    );
    return data;
  };

  const saveConfig = async (configData: ConfigureAIRequest) => {
    const data = await requestAI<{ success: boolean; message?: string }>(
      "POST",
      "/config",
      { data: configData },
    );
    return data || { success: false, message: error.value ?? undefined };
  };

  const testProvider = async (testData: TestAIProviderRequest) => {
    const data = await requestAI<{
      success: boolean;
      latencyMs?: number;
      error?: string;
    }>("POST", "/test-provider", { data: testData });
    if (data && !data.success) {
      // The provider's own words are never shown.
      return { ...data, error: t("aiConfig.providerTestFailed") };
    }
    return data || { success: false, error: error.value ?? undefined };
  };

  const getAvailableModels = async (provider: LLMProvider) => {
    const data = await requestAI<{ models: string[] }>(
      "GET",
      `/models/${provider}`,
    );
    return data?.models || [];
  };

  // AI Report Generation
  const generateReport = async (
    restaurantId: string,
    timeRange: TimeRangeParams,
    options: { includeForecasting?: boolean; refreshCache?: boolean } = {},
  ): Promise<AIAnalyticsReport | null> => {
    const data = await requestAI<{
      success: boolean;
      report?: AIAnalyticsReport;
    }>("POST", "/generate", {
      data: {
        restaurantId,
        timeRange,
        ...options,
      },
    });
    return data?.report || null;
  };

  // Product Analytics APIs
  const getTrafficDrivers = async (
    restaurantId: string,
    timeRange: string = "30d",
    limit: number = 10,
  ): Promise<ProductAnalysis[]> => {
    const data = await requestAI<{
      success: boolean;
      products?: ProductAnalysis[];
    }>("GET", `/products/traffic-drivers/${restaurantId}`, {
      params: { timeRange, limit },
    });
    return data?.products || [];
  };

  const getBestsellers = async (
    restaurantId: string,
    timeRange: string = "30d",
    limit: number = 10,
  ): Promise<ProductAnalysis[]> => {
    const data = await requestAI<{
      success: boolean;
      products?: ProductAnalysis[];
    }>("GET", `/products/bestsellers/${restaurantId}`, {
      params: { timeRange, limit },
    });
    return data?.products || [];
  };

  const getProfitLeaders = async (
    restaurantId: string,
    timeRange: string = "30d",
    limit: number = 10,
  ): Promise<ProductAnalysis[]> => {
    const data = await requestAI<{
      success: boolean;
      products?: ProductAnalysis[];
    }>("GET", `/products/profit-leaders/${restaurantId}`, {
      params: { timeRange, limit },
    });
    return data?.products || [];
  };

  const getAllProductAnalysis = async (
    restaurantId: string,
    timeRange: string = "30d",
  ): Promise<ProductAnalysis[]> => {
    const data = await requestAI<{
      success: boolean;
      products?: ProductAnalysis[];
    }>("GET", `/products/analysis/${restaurantId}`, {
      params: { timeRange },
    });
    return data?.products || [];
  };

  // Usage Stats API
  const getUsageStats = async (
    restaurantId: string,
    startDate?: string,
    endDate?: string,
  ): Promise<unknown[]> => {
    const data = await requestAI<{ success: boolean; usage?: unknown[] }>(
      "GET",
      `/usage/${restaurantId}`,
      { params: { startDate, endDate } },
    );
    return data?.usage || [];
  };

  return {
    loading,
    error,
    errorCode,
    getConfig,
    saveConfig,
    testProvider,
    getAvailableModels,
    generateReport,
    getTrafficDrivers,
    getBestsellers,
    getProfitLeaders,
    getAllProductAnalysis,
    getUsageStats,
  };
}
