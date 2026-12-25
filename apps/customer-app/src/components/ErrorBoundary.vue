<template>
  <div
    v-if="hasError"
    class="min-h-screen bg-ios-bg flex items-center justify-center px-5"
  >
    <div
      class="max-w-md w-full bg-ios-card rounded-3xl shadow-[0_4px_16px_rgb(0,0,0,0.06)] p-8 text-center"
    >
      <!-- 錯誤圖標 -->
      <div
        class="w-16 h-16 bg-ios-red/10 rounded-full flex items-center justify-center mx-auto mb-4"
      >
        <svg
          class="w-8 h-8 text-ios-red"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      </div>

      <!-- 錯誤標題 -->
      <h1 class="text-xl font-bold text-ios-text mb-2">
        {{ errorTitle }}
      </h1>

      <!-- 錯誤描述 -->
      <p class="text-ios-secondary mb-6">
        {{ errorMessage }}
      </p>

      <!-- 操作按鈕 -->
      <div class="space-y-3">
        <button class="btn-primary btn-lg w-full" @click="handleRetry">
          {{ t("errorBoundary.reload") }}
        </button>

        <button class="btn-secondary btn-lg w-full" @click="handleGoHome">
          {{ t("errorBoundary.goHome") }}
        </button>
      </div>

      <!-- 錯誤詳情（開發模式） -->
      <details v-if="isDevelopment && errorDetails" class="mt-6 text-left">
        <summary
          class="cursor-pointer text-sm text-gray-500 hover:text-gray-700"
        >
          {{ t("errorBoundary.showDetails") }}
        </summary>
        <div class="mt-2 p-3 bg-gray-100 rounded-lg">
          <pre
            class="text-xs text-gray-700 whitespace-pre-wrap overflow-auto"
            >{{ errorDetails }}</pre
          >
        </div>
      </details>

      <!-- 回報問題 -->
      <div class="mt-6 pt-6 border-t border-gray-200">
        <p class="text-sm text-gray-500 mb-2">
          {{ t("errorBoundary.persistentIssue") }}
        </p>
        <button class="btn-ghost" @click="handleReportError">
          {{ t("errorBoundary.reportIssue") }}
        </button>
      </div>
    </div>
  </div>

  <!-- 正常渲染子組件 -->
  <slot v-else />
</template>

<script setup lang="ts">
import { ref, onErrorCaptured, computed } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "@/composables/useI18n";
import { useToast } from "vue-toastification";

// Composables
const router = useRouter();
const { t } = useI18n();
const toast = useToast();

// State
const hasError = ref(false);
const error = ref<Error | null>(null);
const errorInfo = ref<{ componentStack: string } | null>(null);

// Computed
const isDevelopment = computed(() => import.meta.env.DEV);

const errorTitle = computed(() => {
  if (!error.value) return t("errorBoundary.defaultTitle");

  // 根據不同錯誤類型返回適當的標題
  if (error.value.name === "ChunkLoadError") {
    return t("errorBoundary.defaultTitle");
  }

  if (error.value.name === "NetworkError") {
    return t("errorBoundary.networkErrorTitle");
  }

  if (error.value.message?.includes("Loading chunk")) {
    return t("errorBoundary.defaultTitle");
  }

  return t("errorBoundary.defaultTitle");
});

const errorMessage = computed(() => {
  if (!error.value) return t("errorBoundary.defaultMessage");

  // 根據不同錯誤類型返回適當的訊息
  if (
    error.value.name === "ChunkLoadError" ||
    error.value.message?.includes("Loading chunk")
  ) {
    return t("errorBoundary.defaultMessage");
  }

  if (error.value.name === "NetworkError") {
    return t("errorBoundary.networkErrorMessage");
  }

  if (error.value.message?.includes("fetch")) {
    return t("errorBoundary.networkErrorMessage");
  }

  // 生產環境不顯示具體錯誤訊息
  if (!isDevelopment.value) {
    return t("errorBoundary.defaultMessage");
  }

  return error.value.message || t("errorBoundary.defaultTitle");
});

const errorDetails = computed(() => {
  if (!error.value || !isDevelopment.value) return null;

  const details = {
    name: error.value.name,
    message: error.value.message,
    stack: error.value.stack,
    componentStack: errorInfo.value?.componentStack,
    timestamp: new Date().toISOString(),
  };

  return JSON.stringify(details, null, 2);
});

// Error handler
onErrorCaptured((err: Error, instance, info) => {
  console.error("ErrorBoundary captured an error:", err);
  console.error("Component stack:", info);

  error.value = err;
  errorInfo.value = { componentStack: info };
  hasError.value = true;

  // 回報錯誤到監控服務（如果有設定）
  if (import.meta.env.VITE_ERROR_REPORTING_ENDPOINT) {
    reportError(err, info);
  }

  return false; // 阻止錯誤繼續向上傳播
});

// Methods
const handleRetry = () => {
  // 重置錯誤狀態
  hasError.value = false;
  error.value = null;
  errorInfo.value = null;

  // 重新載入頁面
  window.location.reload();
};

const handleGoHome = () => {
  // 重置錯誤狀態
  hasError.value = false;
  error.value = null;
  errorInfo.value = null;

  // 導航到首頁
  router.push("/");
};

const handleReportError = () => {
  const errorReport = {
    error: {
      name: error.value?.name,
      message: error.value?.message,
      stack: error.value?.stack,
    },
    userAgent: navigator.userAgent,
    url: window.location.href,
    timestamp: new Date().toISOString(),
  };

  // 複製錯誤報告到剪貼板
  if (navigator.clipboard) {
    navigator.clipboard
      .writeText(JSON.stringify(errorReport, null, 2))
      .then(() => {
        toast.success(t("toast.errorReportCopied"));
      })
      .catch(() => {
        // 降級處理
        prompt(t("errorBoundary.copyErrorReport"), JSON.stringify(errorReport));
      });
  } else {
    prompt(t("errorBoundary.copyErrorReport"), JSON.stringify(errorReport));
  }
};

const reportError = async (err: Error, componentStack: string) => {
  try {
    const endpoint = import.meta.env.VITE_ERROR_REPORTING_ENDPOINT;
    if (!endpoint) return;

    const errorReport = {
      name: err.name,
      message: err.message,
      stack: err.stack,
      componentStack,
      url: window.location.href,
      userAgent: navigator.userAgent,
      timestamp: new Date().toISOString(),
      userId: localStorage.getItem("user_id") || "anonymous",
      sessionId: localStorage.getItem("session_id") || "unknown",
    };

    await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(errorReport),
    });
  } catch (reportingError) {
    console.error("Failed to report error:", reportingError);
  }
};

// 全域錯誤處理
if (typeof window !== "undefined") {
  // 處理未捕獲的 Promise rejection
  window.addEventListener("unhandledrejection", (event) => {
    console.error("Unhandled promise rejection:", event.reason);

    const syntheticError = new Error(
      event.reason?.message || "Unhandled promise rejection",
    );
    syntheticError.name = "UnhandledPromiseRejection";
    syntheticError.stack = event.reason?.stack;

    error.value = syntheticError;
    hasError.value = true;

    event.preventDefault();
  });

  // 處理其他 JavaScript 錯誤
  window.addEventListener("error", (event) => {
    console.error("Global error:", event.error);

    error.value = event.error || new Error(event.message);
    hasError.value = true;
  });
}
</script>
