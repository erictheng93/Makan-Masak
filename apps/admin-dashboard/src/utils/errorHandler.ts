import { useToast } from "vue-toastification";
import { apiUrl } from "@/services/api-url";
import { t } from "@/i18n";
import UndoToast from "@/components/common/UndoToast.vue";
import { resolveAdminUserFacingError } from "@/utils/userFacingError";
import { getAuthToken } from "@/utils/authTokenProvider";
import { currentLoginPath } from "@/utils/loginShop";

/**
 * One failure -> at most one toast.
 *
 *  - The axios interceptor owns a toast for every failed request, but defers
 *    it one macrotask (`handleError(..., { defer: true })`) so the caller's
 *    catch runs first. A caller that handles the error and shows its own
 *    message (e.g. useAsyncAction) calls `markErrorHandled(error)`; the
 *    deferred toast then skips it. A caller whose catch shows an error toast
 *    need not: main.ts reports it through `noteToast`, which has the same
 *    effect. Only a message shown inline still needs the call. A caller that
 *    catches and only logs leaves the user the interceptor's toast.
 *  - Unhandled rejections / Vue errors toast through the same path. Each error
 *    object is toasted once (`notified`) whichever hook sees it first, and
 *    handled errors are skipped.
 *  - Deliberate suppressions stay: silent telemetry URLs,
 *    DEDICATED_UI_ERROR_CODES, and 401/403 on the login page or without a token.
 *  - All text is i18n (`errors.global.*`); API errors use the localized
 *    user-facing copy, never the server's prose.
 */
const toast = useToast();
const notified = new WeakSet<object>();
const handled = new WeakSet<object>();

/** Call from a catch that shows its own message, so no second toast follows. */
export function markErrorHandled(error: unknown): void {
  if (typeof error !== "object" || error === null) return;
  handled.add(error);
  const inner = (error as { originalError?: unknown }).originalError;
  if (typeof inner === "object" && inner !== null) handled.add(inner);
}

/** Error toasts shown by views, i.e. not by this handler. */
let viewErrorToasts = 0;
let showingOwnToast = false;

/** main.ts calls this for every toast, before it is shown. */
export function noteToast(shown: { type?: string }): void {
  if (shown.type === "error" && !showingOwnToast) viewErrorToasts++;
}

type AuthRefreshHandler = () => Promise<boolean>;

let authRefreshHandler: AuthRefreshHandler | undefined;

export function setAuthRefreshHandler(handler: AuthRefreshHandler): void {
  authRefreshHandler = handler;
}

// 錯誤類型定義
export enum ErrorType {
  NETWORK = "network",
  API = "api",
  SSE = "sse",
  VALIDATION = "validation",
  PERMISSION = "permission",
  // 訂閱 / 方案問題（moduleGate 中介層回的 403）。刻意與 PERMISSION 分開：
  // 這不是「權限不足或登入已過期」，使用者的登入狀態是好的，該做的是
  // 升級方案或聯絡客服，因此不可觸發任何登出 / 導向登入頁的流程。
  SUBSCRIPTION = "subscription",
  UNKNOWN = "unknown",
}

/**
 * apps/api/src/middleware/moduleGate.ts 會以 403 + 這些 code 回應。
 * 它們代表「方案/訂閱」問題，不是授權問題。
 */
export const SUBSCRIPTION_ERROR_CODES = [
  "SUBSCRIPTION_NOT_FOUND",
  "MODULE_NOT_ENABLED",
  "NO_RESTAURANT",
] as const;

export type SubscriptionErrorCode = (typeof SUBSCRIPTION_ERROR_CODES)[number];

export function isSubscriptionErrorCode(
  code: unknown,
): code is SubscriptionErrorCode {
  return (
    typeof code === "string" &&
    (SUBSCRIPTION_ERROR_CODES as readonly string[]).includes(code)
  );
}

/**
 * Error codes whose recovery is already rendered by a view-level panel.
 * The global interceptor still logs/parses them, but it must not add a second
 * generic toast on top of that dedicated UI.
 */
export const DEDICATED_UI_ERROR_CODES = [
  "COUPON_CODE_EXISTS",
  "MENU_ITEM_MODIFIED",
  // PlatformPoliciesView answers this one with a confirm dialog.
  "POLICY_BLOCKED_BY_UNKNOWN_COUNTRY",
  "GROUP_ORDER_FINALIZATION_RECOVERY_IN_PROGRESS",
  "GROUP_ORDER_FINALIZATION_RECOVERY_RECLAIMED",
  // 店家尚未串接外送平台是正常狀態，IntegrationsSettings 以「未連接」卡片呈現。
  "INTEGRATION_NOT_FOUND",
] as const;

export type DedicatedUiErrorCode = (typeof DEDICATED_UI_ERROR_CODES)[number];

export function isDedicatedUiErrorCode(
  code: unknown,
): code is DedicatedUiErrorCode {
  return (
    typeof code === "string" &&
    (DEDICATED_UI_ERROR_CODES as readonly string[]).includes(code)
  );
}

/**
 * 被 throw / reject 的值可以是任何東西 —— axios error、Error、本檔產生的
 * ErrorDetails，或一個裸值。要讀它的欄位就得先確認它真的是物件。
 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * 從統一錯誤信封 `{ success: false, error: { code, message } }` 取出
 * 機器可讀的 error code。舊路由可能還把 error 當字串回，這時沒有 code。
 *
 * 同時接受原始 axios error 與包了一層 originalError 的形狀。auth-client 的
 * 攔截器現在一律 reject 原始 axios error（它曾經改用 errorHandler 的回傳值，
 * 那個物件沒有 response，把所有依 code 分支的復原 UI 都關掉了），所以第二
 * 層在目前的資料流下用不到 —— 留著只是為了不因呼叫端換包裝而再度失靈。
 */
export function extractApiErrorCode(error: unknown): string | undefined {
  for (const candidate of [error, asRecord(error)?.originalError]) {
    const response = asRecord(asRecord(candidate)?.response);
    const apiError = asRecord(asRecord(response?.data)?.error);
    if (typeof apiError?.code === "string") {
      return apiError.code;
    }
  }
  return undefined;
}

/**
 * 每個訂閱錯誤 code 對應一句在地化、可行動的說明。
 * 刻意用 switch + 字面 key（而非樣板字串）以便 i18n parity 測試能靜態掃到。
 */
function subscriptionErrorMessage(code: SubscriptionErrorCode): string {
  switch (code) {
    case "SUBSCRIPTION_NOT_FOUND":
      return t("errors.subscription.subscriptionNotFound");
    case "MODULE_NOT_ENABLED":
      return t("errors.subscription.moduleNotEnabled");
    case "NO_RESTAURANT":
      return t("errors.subscription.noRestaurant");
  }
}

export enum ErrorSeverity {
  LOW = "low",
  MEDIUM = "medium",
  HIGH = "high",
  CRITICAL = "critical",
}

export interface ErrorDetails {
  type: ErrorType;
  severity: ErrorSeverity;
  code?: string | number;
  message: string;
  originalError?: unknown;
  context?: Record<string, unknown>;
  timestamp: Date;
  userAgent?: string;
  url?: string;
  userId?: number | string;
  restaurantId?: string;
}

// 離線狀態管理
class OfflineManager {
  private isOnline = navigator.onLine;
  private callbacks: Array<(isOnline: boolean) => void> = [];
  private pendingRequests: Array<() => Promise<unknown>> = [];

  constructor() {
    this.setupEventListeners();
  }

  private setupEventListeners() {
    window.addEventListener("online", () => {
      this.isOnline = true;
      this.notifyCallbacks();
      this.processPendingRequests();
    });

    window.addEventListener("offline", () => {
      this.isOnline = false;
      this.notifyCallbacks();
    });
  }

  private notifyCallbacks() {
    this.callbacks.forEach((callback) => callback(this.isOnline));
  }

  private async processPendingRequests() {
    const requests = [...this.pendingRequests];
    this.pendingRequests = [];

    for (const request of requests) {
      try {
        await request();
      } catch (error) {
        console.error("Failed to process pending request:", error);
        // 重新加入失敗的請求
        this.pendingRequests.push(request);
      }
    }
  }

  // Transitions only. This used to invoke the callback once on registration
  // "to report the current state", which meant every app boot fired the
  // online branch and told the user their connection had been restored from
  // an outage that never happened. Callers that want the current value read
  // getStatus() instead — it has always been there.
  onStatusChange(callback: (isOnline: boolean) => void) {
    this.callbacks.push(callback);
  }

  addPendingRequest(request: () => Promise<unknown>) {
    this.pendingRequests.push(request);
  }

  getStatus() {
    return this.isOnline;
  }
}

function readPersistedCsrfToken(): string | undefined {
  try {
    return (
      localStorage.getItem("mm_csrf_token_auth") ??
      localStorage.getItem("mm_csrf_token") ??
      undefined
    );
  } catch {
    return undefined;
  }
}

function readCsrfCookie(): string | undefined {
  const cookies = document.cookie.split("; ");
  return ["__Host-mm_csrf=", "csrf_token="]
    .map((prefix) => cookies.find((c) => c.startsWith(prefix)))
    .find(Boolean)
    ?.split("=")[1];
}

// 錯誤上報服務
class ErrorReportingService {
  private readonly REPORT_ENDPOINT = apiUrl(
    "/system/error-report",
    import.meta.env.VITE_API_BASE_URL,
  );
  private readonly MAX_RETRIES = 3;
  private readonly MAX_QUEUE_SIZE = 50;
  private reportQueue: ErrorDetails[] = [];
  private isReporting = false;

  async reportError(error: ErrorDetails) {
    if (this.reportQueue.length >= this.MAX_QUEUE_SIZE) {
      this.reportQueue.shift();
    }

    this.reportQueue.push({
      ...error,
      userAgent: navigator.userAgent,
      url: window.location.href,
    });

    if (!this.isReporting) void this.processReportQueue();
  }

  private async processReportQueue() {
    this.isReporting = true;
    try {
      while (this.reportQueue.length) {
        // Retry only this batch. New reports wait for their own attempt.
        await this.sendBatch(this.reportQueue.splice(0));
      }
    } finally {
      this.isReporting = false;
    }
  }

  private async sendBatch(errors: ErrorDetails[]) {
    const token = getAuthToken();
    for (let attempt = 0; attempt < this.MAX_RETRIES; attempt++) {
      try {
        // The API compares the header to its `__Host-mm_csrf` cookie. That cookie
        // is host-only on the API origin, so in production document.cookie on the
        // admin origin cannot see it: read the token the auth client persisted
        // from the X-CSRF-Token response header (see auth-client
        // create-api-client.ts), and fall back to the cookie for the same-origin
        // dev proxy. The cookie itself reaches the API via credentials: "include".
        if (token !== getAuthToken()) return;
        const csrfToken = readPersistedCsrfToken() ?? readCsrfCookie();
        const response = await fetch(this.REPORT_ENDPOINT, {
          method: "POST",
          credentials: "include",
          signal: AbortSignal.timeout(15_000),
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
          },
          body: JSON.stringify({ errors }),
        });

        if (
          response.ok ||
          (response.status < 500 &&
            response.status !== 429 &&
            response.status !== 408)
        )
          break;
      } catch {
        // A disconnected client can retry the same batch after backoff.
      }
      if (attempt + 1 < this.MAX_RETRIES) {
        await new Promise((resolve) =>
          setTimeout(resolve, 30_000 * 2 ** attempt),
        );
      }
    }
  }
}

// 主要錯誤處理器
export class ErrorHandler {
  private static instance: ErrorHandler;
  public offlineManager = new OfflineManager();
  public reportingService = new ErrorReportingService();
  public userNotificationEnabled = true;

  static getInstance(): ErrorHandler {
    if (!ErrorHandler.instance) {
      ErrorHandler.instance = new ErrorHandler();
    }
    return ErrorHandler.instance;
  }

  // 處理一般錯誤
  handleError(
    error: unknown,
    context?: Record<string, unknown>,
    options: { defer?: boolean } = {},
  ): ErrorDetails {
    const errorDetails = this.parseError(error, context);

    // 記錄錯誤
    console.error("Error handled:", errorDetails);

    // 上報錯誤（高嚴重性）
    if (
      errorDetails.severity === ErrorSeverity.HIGH ||
      errorDetails.severity === ErrorSeverity.CRITICAL
    ) {
      this.reportingService.reportError(errorDetails);
    }

    // 顯示用戶提示
    if (this.userNotificationEnabled) {
      if (options.defer) {
        const before = viewErrorToasts;
        setTimeout(() => {
          // The caller's catch ran meanwhile and told the user itself.
          if (viewErrorToasts !== before) markErrorHandled(error);
          this.notifyOnce(error, errorDetails);
        }, 0);
      } else {
        this.notifyOnce(error, errorDetails);
      }
    }

    return errorDetails;
  }

  private notifyOnce(error: unknown, details: ErrorDetails) {
    const key = typeof error === "object" && error !== null ? error : null;
    if (key) {
      if (handled.has(key) || notified.has(key)) return;
      notified.add(key);
    }
    showingOwnToast = true;
    try {
      this.showUserNotification(details);
    } finally {
      showingOwnToast = false;
    }
  }

  // 解析錯誤
  private parseError(
    error: unknown,
    context?: Record<string, unknown>,
  ): ErrorDetails {
    let type = ErrorType.UNKNOWN;
    let severity = ErrorSeverity.MEDIUM;
    let message = t("errors.global.unknown");
    let code: string | number | undefined;

    // Error 實例也是物件，所以 asRecord 一樣能讀到它的 name / message。
    const record = asRecord(error);

    // 根據錯誤類型進行分類
    if (error instanceof TypeError || error instanceof ReferenceError) {
      severity = ErrorSeverity.CRITICAL;
    } else if (
      record?.name === "NetworkError" ||
      record?.code === "NETWORK_ERROR" ||
      record?.code === "ERR_NETWORK"
    ) {
      type = ErrorType.NETWORK;
      severity = ErrorSeverity.HIGH;
      message = t("errors.global.network");
    } else if (record?.response) {
      // API 錯誤 — unified format: { success: false, error: { code, message } }
      type = ErrorType.API;
      const response = asRecord(record.response);
      const status = response?.status;
      code =
        typeof status === "number" || typeof status === "string"
          ? status
          : undefined;
      message = resolveAdminUserFacingError(
        error,
        t,
        "errors.global.serverError",
      );

      const apiErrorCode = extractApiErrorCode(error);

      if (typeof code === "number" && code >= 500) {
        severity = ErrorSeverity.HIGH;
      } else if (code === 403 && isSubscriptionErrorCode(apiErrorCode)) {
        // 訂閱 / 方案問題：登入狀態正常，別誤報成「權限不足或登入已過期」。
        type = ErrorType.SUBSCRIPTION;
        severity = ErrorSeverity.MEDIUM;
        message = subscriptionErrorMessage(apiErrorCode);
      } else if (code === 403 || code === 401) {
        type = ErrorType.PERMISSION;
        severity = ErrorSeverity.MEDIUM;
        message = resolveAdminUserFacingError(
          error,
          t,
          "errors.global.permission",
        );
      }
    } else if (typeof record?.message === "string" && record.message) {
      message = record.message;
    }

    return {
      type,
      severity,
      code,
      message,
      originalError: error,
      context,
      timestamp: new Date(),
    };
  }

  // 已知的背景遙測 / 健康檢查 endpoint — 即使後端回 5xx 也不該彈
  // toast 干擾使用者，這些訊號自有專屬的 widget 顯示（例如儀表板的
  // 「系統健康狀態」區塊已經以警告燈號呈現 /monitoring/health 的結果）。
  private static readonly SILENT_ERROR_URL_PATTERNS: readonly string[] = [
    "/monitoring/health",
    "/monitoring/metrics",
    // The monitoring dashboard's refresh moved from /metrics to /overview and
    // its alert feed polls /alerts/recent. Both run on a timer, so a global
    // toast here would fire once a minute for as long as an outage lasts. The
    // view raises one toast on the transition into failure and then lets its
    // ageing "last update" clock carry the signal.
    "/monitoring/overview",
    "/monitoring/alerts/recent",
    "/analytics/performance",
    "/system/error-report",
  ];

  private isSilentTelemetryError(error: ErrorDetails): boolean {
    const url = (error.context?.url as string | undefined) ?? "";
    return ErrorHandler.SILENT_ERROR_URL_PATTERNS.some((pattern) =>
      url.includes(pattern),
    );
  }

  private hasDedicatedRecoveryUi(error: ErrorDetails): boolean {
    return isDedicatedUiErrorCode(extractApiErrorCode(error));
  }

  // 顯示用戶提示
  private showUserNotification(error: ErrorDetails) {
    if (
      this.isSilentTelemetryError(error) ||
      this.hasDedicatedRecoveryUi(error)
    ) {
      return;
    }

    // 在登入頁或尚無 token 時抑制「權限不足」toast — 這些是預期中的
    // 401/403 (例如初次進站觸發受保護 API 的 auto-refetch)，不應當成錯誤顯示。
    if (error.type === ErrorType.PERMISSION) {
      const onLoginPage =
        typeof window !== "undefined" &&
        (window.location?.pathname?.startsWith("/login") ||
          window.location?.pathname?.startsWith("/s/"));
      const hasToken = !!getAuthToken();
      if (onLoginPage || !hasToken) {
        return;
      }
    }

    // A plan limit, not a fault: say which one and offer the way out. Reuses
    // the Undo toast's message + one-button layout.
    if (extractApiErrorCode(error) === "QUOTA_EXCEEDED") {
      toast.error(
        {
          component: UndoToast,
          props: {
            message: error.message,
            label: t("billing.quota.viewPlans"),
          },
          listeners: {
            undo: () =>
              void import("@/router").then(({ router }) =>
                router.push({ name: "Billing", hash: "#plans" }),
              ),
          },
        },
        { timeout: 8000, closeOnClick: false },
      );
      return;
    }

    const duration = error.severity === ErrorSeverity.HIGH ? 8000 : 4000;

    if (error.severity === ErrorSeverity.CRITICAL) {
      toast.error(`${t("errors.global.criticalPrefix")} ${error.message}`, {
        timeout: false,
      });
    } else if (error.severity === ErrorSeverity.HIGH) {
      toast.error(`${t("errors.global.systemPrefix")} ${error.message}`, {
        timeout: duration,
      });
    } else {
      if (error.severity === ErrorSeverity.LOW) {
        toast.warning(error.message, { timeout: duration });
      } else {
        toast.error(error.message, { timeout: duration });
      }
    }
  }

  // 設置用戶通知狀態
  setUserNotificationEnabled(enabled: boolean) {
    this.userNotificationEnabled = enabled;
  }

  // 獲取離線管理器
  getOfflineManager() {
    return this.offlineManager;
  }
}

// 廚房專用錯誤處理器
export class KitchenErrorHandler extends ErrorHandler {
  private sseReconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000; // 1秒

  static handleSSEError(error: Event, eventSource?: EventSource) {
    const handler = ErrorHandler.getInstance() as KitchenErrorHandler;
    return handler.handleSSEConnectionError(error, eventSource);
  }

  static handleAPIError(error: unknown, context?: Record<string, unknown>) {
    const handler = ErrorHandler.getInstance();
    // Deferred so the caller can mark the error handled first.
    return handler.handleError(error, context, { defer: true });
  }

  // 處理 SSE 連接錯誤
  handleSSEConnectionError(error: Event, eventSource?: EventSource): void {
    const errorDetails: ErrorDetails = {
      type: ErrorType.SSE,
      severity: ErrorSeverity.HIGH,
      message: t("errors.global.sseDisconnected"),
      originalError: error,
      context: {
        readyState: eventSource?.readyState,
        url: eventSource?.url,
        reconnectAttempts: this.sseReconnectAttempts,
      },
      timestamp: new Date(),
    };

    console.error("SSE Connection Error:", errorDetails);

    // 上報錯誤
    this.reportingService.reportError(errorDetails);

    // 顯示連接狀態
    if (this.userNotificationEnabled) {
      toast.warning(t("errors.global.sseReconnecting"), { timeout: 3000 });
    }

    // 自動重連
    this.attemptSSEReconnect(eventSource);
  }

  // SSE 自動重連
  private attemptSSEReconnect(_eventSource?: EventSource) {
    if (this.sseReconnectAttempts >= this.maxReconnectAttempts) {
      toast.error(t("errors.global.sseReconnectFailed"), {
        timeout: false,
      });
      return;
    }

    this.sseReconnectAttempts++;

    // 指數退避重連策略
    const delay =
      this.reconnectDelay * Math.pow(2, this.sseReconnectAttempts - 1);

    setTimeout((): void => {
      try {
        console.log(
          `Attempting SSE reconnection ${this.sseReconnectAttempts}/${this.maxReconnectAttempts}`,
        );

        // 重新建立 SSE 連接的邏輯應該由呼叫方提供
        // 這裡觸發一個自定義事件，讓元件處理重連
        window.dispatchEvent(
          new CustomEvent("sse-reconnect-attempt", {
            detail: {
              attempt: this.sseReconnectAttempts,
              maxAttempts: this.maxReconnectAttempts,
            },
          }),
        );
      } catch (error) {
        console.error("SSE reconnection failed:", error);
        this.attemptSSEReconnect();
      }
    }, delay);
  }

  // 重置 SSE 重連計數
  resetSSEReconnectAttempts() {
    this.sseReconnectAttempts = 0;
  }

  // 設置 SSE 連接成功
  setSSEConnected(_eventSource: EventSource) {
    // Store event source reference if needed
    this.resetSSEReconnectAttempts();

    if (this.sseReconnectAttempts > 0) {
      toast.success(t("errors.global.sseRestored"), { timeout: 2000 });
    }
  }

  // 處理 API 請求錯誤
  // 三條分支都只 reject，沒有任何 resolve 路徑，所以是 Promise<never>。
  handleAPIRequest(
    error: unknown,
    context?: Record<string, unknown>,
  ): Promise<never> {
    const errorDetails = this.handleError(error, context);

    // 如果是網絡錯誤且處於離線狀態
    if (
      errorDetails.type === ErrorType.NETWORK &&
      !this.offlineManager.getStatus()
    ) {
      return this.handleOfflineRequest(error, context);
    }

    // 如果是權限錯誤，嘗試刷新 token
    if (
      errorDetails.type === ErrorType.PERMISSION &&
      errorDetails.code === 401
    ) {
      return this.handleTokenRefresh(error, context);
    }

    return Promise.reject(errorDetails);
  }

  // 處理離線請求
  private handleOfflineRequest(
    _originalError: unknown,
    _context?: Record<string, unknown>,
  ): Promise<never> {
    const toast = useToast();
    toast.warning(t("errors.global.offlineQueued"));

    return new Promise<never>((_resolve, reject) => {
      // 創建重試請求函數
      const retryRequest = async () => {
        try {
          // 這裡應該重新執行原始請求
          // 實際實現需要根據具體的 API 客戶端來決定
          console.log("Retrying request after network recovery:", _context);
          // resolve(retriedResult)
          reject(new Error("Request retry not implemented"));
        } catch (error) {
          reject(error);
        }
      };

      // 添加到離線隊列
      this.offlineManager.addPendingRequest(retryRequest);
    });
  }

  // 處理 Token 刷新
  private async handleTokenRefresh(
    _originalError: unknown,
    _context?: Record<string, unknown>,
  ): Promise<never> {
    try {
      const success = authRefreshHandler ? await authRefreshHandler() : false;

      if (success) {
        const toast = useToast();
        toast.info(t("errors.global.sessionRefreshed"));
        // 這裡應該重新執行原始請求
        return Promise.reject(new Error("Please retry the request"));
      } else {
        // Token 刷新失敗，跳轉到登入頁
        toast.error(t("errors.global.sessionExpired"), { timeout: 5000 });
        window.location.href = currentLoginPath();
        return Promise.reject(_originalError);
      }
    } catch (error) {
      console.error("Token refresh failed:", error);
      return Promise.reject(_originalError);
    }
  }
}

// 導出單例實例
export const errorHandler = ErrorHandler.getInstance();

// 全局錯誤處理器
export function setupGlobalErrorHandler() {
  // 處理未捕獲的 Promise 錯誤
  window.addEventListener(
    "unhandledrejection",
    (event: PromiseRejectionEvent): void => {
      console.error("Unhandled promise rejection:", event.reason);
      errorHandler.handleError(event.reason, { type: "unhandledRejection" });
      event.preventDefault(); // 防止錯誤在控制台顯示
    },
  );

  // 處理未捕獲的 JavaScript 錯誤
  window.addEventListener("error", (event: ErrorEvent): void => {
    console.error("Unhandled error:", event.error);
    errorHandler.handleError(event.error, {
      type: "globalError",
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
  });

  // 監聽網絡狀態變化
  // The two strings live under `exampleUsage` because that is where they were
  // first added; they are the only translated pair for this event, so reuse
  // them rather than growing a seventh copy across six locale files.
  let offlineToast: ReturnType<typeof toast.warning> | undefined;
  errorHandler.getOfflineManager().onStatusChange((isOnline: boolean): void => {
    if (isOnline) {
      if (offlineToast !== undefined) toast.dismiss(offlineToast);
      offlineToast = undefined;
      toast.success(t("exampleUsage.networkRestored"), { timeout: 2000 });
    } else {
      offlineToast = toast.warning(t("exampleUsage.networkDisconnected"), {
        timeout: false,
      });
    }
  });
}

export default ErrorHandler;
