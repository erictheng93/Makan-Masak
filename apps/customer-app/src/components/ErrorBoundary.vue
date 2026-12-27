<template>
  <div v-if="hasError" class="min-h-screen bg-ios-bg px-4 py-16">
    <main class="mx-auto w-full max-w-md space-y-6">
      <div role="alert">
        <h1 class="text-xl font-semibold">{{ errorTitle }}</h1>
        <p class="mt-1 text-sm text-ios-secondary">{{ errorMessage }}</p>
      </div>

      <div class="space-y-3">
        <button
          type="button"
          class="btn-primary btn-lg w-full"
          @click="handleRetry"
        >
          {{ t("errorBoundary.reload") }}
        </button>
        <button type="button" class="btn-ghost w-full" @click="handleGoHome">
          {{ t("errorBoundary.goHome") }}
        </button>
      </div>

      <!-- 錯誤詳情（開發模式） -->
      <details v-if="isDevelopment && errorDetails">
        <summary class="cursor-pointer text-sm text-ios-secondary">
          {{ t("errorBoundary.showDetails") }}
        </summary>
        <pre
          class="ui-panel mt-2 overflow-auto whitespace-pre-wrap p-3 text-xs"
          >{{ errorDetails }}</pre
        >
      </details>

      <!-- 回報問題 -->
      <div class="text-center">
        <p class="text-sm text-ios-secondary">
          {{ t("errorBoundary.persistentIssue") }}
        </p>
        <button
          type="button"
          data-testid="report-issue"
          class="btn-ghost"
          @click="handleReportError"
        >
          {{ t("errorBoundary.reportIssue") }}
        </button>
      </div>

      <label v-if="manualReport" class="label">
        {{ t("errorBoundary.copyErrorReport") }}
        <textarea
          class="mt-1.5 w-full"
          rows="6"
          readonly
          :value="manualReport"
          @focus="($event.target as HTMLTextAreaElement).select()"
        />
      </label>
    </main>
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
const manualReport = ref("");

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

  const text = JSON.stringify(errorReport, null, 2);
  // Without a clipboard (or when it refuses) the diner copies it by hand.
  const showForCopy = () => {
    manualReport.value = text;
  };
  if (!navigator.clipboard) {
    showForCopy();
    return;
  }
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(t("toast.errorReportCopied")))
    .catch(showForCopy);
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
