# 分析與設定

> **對應 master board**：店家後台 → 分析與設定
> **主要角色**：店主（role 1）、管理者（role 0）
> **最後對照原始碼**：2026-12-27（§5 服務費設定）；其餘 2026-09-22

## 1. 定位

四塊：營運分析、AI 洞察、訂閱與帳務、系統設定。
其中**訂閱**不只是一個設定頁——它是全系統的閘門，決定這家店的每一個模組能不能用。

## 2. 營運分析

| 動作 | 端點 |
| --- | --- |
| 儀表板 | `GET /api/v1/analytics/dashboard`、`/owner-dashboard`、`/realtime-dashboard` |
| 營收／商品／顧客／效能 | `GET /analytics/revenue`、`/products`、`/customers`、`/performance` |
| 財務報表 | `GET /analytics/financial-report` |
| 匯出 | `GET /analytics/export` |
| 即時推送 | `GET /analytics/sse` |
| 同步 | `POST /analytics/:restaurantId/sync`、`POST /analytics/batch-sync` |

### 2.1 平台管理者的多幣別金額

店主（role 1）的查詢必定由自己的 `restaurantId` 限定，因此金額只有該店的一種幣別；
平台管理者（role 0）可以不帶 `restaurantId`，結果可能同時涵蓋 TWD、MYR、VND。
這類回應中的金額一律是 `MoneyByCurrency`：

```json
[
  { "currency": "TWD", "amountCents": 10000 },
  { "currency": "MYR", "amountCents": 10000 }
]
```

不得把不同幣別的 cents 相加。`/performance` 的營收、AOV 與成長率、`/customers`
的顧客終身價值與消費額，以及 `/financial-report` 的營收、稅額、淨營收和期間比較，
都按幣別分組。商品／分類的單一 revenue 會附帶 `currency`。財務報表的 `limit`
只限制圖表／明細 bucket；摘要仍覆蓋整個選取的日期區間。

## 3. AI 洞察

| 動作 | 端點 |
| --- | --- |
| 讀取／設定供應商 | `GET /api/v1/ai-analytics/config/:restaurantId`、`POST /ai-analytics/config` |
| 測試供應商 | `POST /ai-analytics/test-provider` |
| 可用模型 | `GET /ai-analytics/models/:provider` |
| 產生洞察 | `POST /ai-analytics/generate` |
| 商品分析 | `GET /ai-analytics/products/traffic-drivers/:restaurantId`、`/bestsellers/`、`/profit-leaders/`、`/analysis/` |
| 用量 | `GET /ai-analytics/usage/:restaurantId` |

供應商測試失敗時只回 `AI_PROVIDER_TEST_FAILED`（儲存設定回 400；`test-provider` 回 200 `success: false`），
供應商的原始訊息只進 log。

API key 存在 `apiKeyEncrypted`，讀取時一律回 `"***"`，**不會**把明文回給前端。

## 4. 訂閱、模組與配額

### 4.1 三層決定「這家店能不能用某模組」

`resolveModule`（`apps/api/src/middleware/moduleGate.ts`）與 `moduleGate` 的順序：

1. `isActive` 為 false → 一律拒絕
2. `moduleOverrides[module]` 有值 → **以覆寫為準**（可強開也可強關）
3. 否則回退到 `PLAN_DEFAULT_MODULES[planTier][module]`
4. 國家區域政策 `modules.disabled` 關掉的模組 → 拒絕（`MODULE_NOT_AVAILABLE_IN_REGION`）

試用到期**不會**被拒絕：只是提醒（nag-only），方案仍是 `trial`、模組照常可用。

role 0 完全繞過閘門。

### 4.2 快取

訂閱狀態在 KV 快取 **1 小時**（`CACHE_TTL_SECONDS = 3600`，`subscription:{restaurantId}`）。
任何改動 `is_active` / `plan_tier` / `module_overrides` 的寫入者——後台、店主自助降級、
billing webhook、cron——都必須呼叫 `invalidateSubscriptionCacheForEnv`，否則最長 1 小時內
舊狀態仍然生效。

### 4.3 端點

| 動作 | 端點 | 角色 |
| --- | --- | --- |
| 訂閱列表／單店 | `GET /api/v1/admin/subscriptions`、`/:restaurantId` | 0 |
| 建立訂閱 | `POST /admin/subscriptions` | 0 |
| 改模組／方案／狀態 | `PATCH /admin/subscriptions/:restaurantId/modules`、`/plan`、`/status` | 0 |
| 查詢方案、排定或取消降級、管理員升級或轉付費 | `GET /api/v1/billing/plan`、`GET /billing/plan/impact`、`POST /billing/plan/change`、`DELETE /billing/plan/pending` | 0、1 |
| 用量與事件 | `GET /admin/subscriptions/:restaurantId/usage`、`/usage/events` | 0 |
| 金流商回調 | `POST /api/v1/billing/webhooks/:provider` | 公開 + 驗簽 |

### 4.4 配額

配額與模組是兩件事：模組管「能不能用」，配額管「用多少」。
`quotaGate(meterKey)` / `enforceQuota` 依 `PLAN_QUOTAS[planTier][meterKey]` 判斷，
超過回 429 `QUOTA_EXCEEDED`。**`QUOTA_ENFORCEMENT_MODE` 預設是 `disabled`**——
沒有設定成 `enforce` 時，配額只記錄不阻擋。429 的 `error.details.meterKey` 指出是哪個
店家配額用完（一般限流的 429 沒有這個欄位）。用量由每小時的 `usage-aggregator` 彙總；
`GET /api/v1/me/usage` 的每個 meter 帶 `state`（`ok` / `warning` / `over`）與 `enforced`。

### 4.5 方案變更

店主要升級（basic < pro < enterprise）或從 trial 轉到任何付費方案，須聯絡客服，
由平台管理員（role 0）操作。店主看到的選項標示 `approval_required`，不顯示升級按鈕。
直接送出變更會收到 403 `PLAN_APPROVAL_REQUIRED`。試用到期仍可使用，轉付費後不能回到 trial。

店主可自行排定降級，也可在生效前取消。降級於本期結束時生效，由每日 billing cron
或店主下一次開方案頁時套用。管理後台的 `PATCH .../plan` 走 `adminChange()`，
包含降級在內的方案變更都立即生效。兩條路徑在變更生效時都保留模組覆寫，
並開啟新的 30 天計量週期，用量從 0 重新計算。詳見 `docs/architecture/modular-billing.md` 的 Plan Changes。

## 5. 系統設定

| 動作 | 端點 |
| --- | --- |
| 餐廳基本資料 | `PUT /api/v1/restaurants/:id` |
| 聯絡資訊 | `GET/PUT /restaurants/:id/contact-profile` |
| 服務品項 | `GET/POST/PUT/DELETE /restaurants/:id/service-items[...]` |
| 店家模式 | `PUT /restaurants/:id/shop-mode` |
| 通知設定 | `GET/PUT /api/v1/admin/notification-settings` |
| 設定同步 | `POST /admin/settings/sync`、`POST /users/settings/sync` |

餐廳 `settings` JSON 內的這些欄位會直接影響下單金額：`minOrderAmount`、`taxRate`、`serviceChargeRate`、
`serviceChargeOnTakeaway`、`serviceChargeOnDelivery`（見 [01](./01-customer-ordering.md) §3.2 第 11–12 步）。

服務費率設定後，內用一律收取。**外帶與外送預設不收**，店家在「系統設定 → 訂單設定」分別開啟
「外帶也收服務費」「外送也收服務費」才會收。判斷集中在 `packages/utils/src/service-charge.ts` 的 `paysServiceCharge`。

「重置為預設值」只重置後台偏好（介面語言、自動登出、備餐提醒與預設備餐時間、訂單保留天數、桌號、
通知與安全設定），不動餐廳資料、營業時間、幣別、時區、稅率、費用與接單設定；按儲存後才生效。

> **JSON 設定欄位不可以放密鑰。** OAuth 憑證、access／refresh token、client secret、webhook secret
> 一律只能存在加密欄位裡。

## 6. Edge cases 與失敗模式

| 情境 | 系統行為 | 錯誤碼 | 風險 |
| --- | --- | --- | --- |
| 沒有訂閱紀錄 | 403「Subscription not found」 | `SUBSCRIPTION_NOT_FOUND` | 🟠 P1 |
| 帳號沒有綁餐廳 | 403 | `NO_RESTAURANT` | 🟡 P2 |
| 試用到期 | 放行（nag-only），前端顯示提醒 | — | 🟡 P2 |
| 剛改完模組但仍被擋 | KV 快取最長 1 小時；忘記失效就是這個症狀 | — | 🟠 P1 |
| 降級時收銀班還開著 | 立即生效的換方案回 409；排程的降級延後到班別關閉 | `PLAN_CHANGE_BLOCKED_OPEN_SHIFT` | 🟡 P2 |
| billing webhook 簽章錯誤 | 401 | `WEBHOOK_SIGNATURE_INVALID` | 🔴 P0 |
| billing webhook body 不是 JSON | 400 | `WEBHOOK_INVALID_JSON` | 🟡 P2 |
| 配額超過但模式是 `disabled` | 放行，只記錄 | — | 🟠 P1 |
| 讀取 AI 設定 | 永遠回 `"***"`，不回明文 | — | 🔴 P0（已防） |
| 調整 `taxRate`、`serviceChargeRate` 或外帶／外送服務費開關 | **立即影響新訂單金額**，已成立訂單不變 | — | 🟠 P1 |

## 7. 對應程式碼與測試

**程式碼**

- `apps/api/src/middleware/moduleGate.ts` — 模組解析、KV 快取、失效
- `apps/api/src/middleware/quotaGate.ts` — 配額與 `QUOTA_ENFORCEMENT_MODE`
- `apps/api/src/features/subscriptions/routes/index.ts`
- `apps/api/src/features/billing/routes/index.ts` + `services/BillingWebhookService.ts`、`services/PlanChangeService.ts`
- `apps/api/src/features/analytics/routes/index.ts`、`ai-analytics/routes/index.ts`
- `packages/ai-analytics/src/services/ProductAnalysisService.ts`

**測試**

- `apps/api/src/app-factory.feature-gate.test.ts`
- `apps/api/src/features/billing/routes/index.test.ts`
- `apps/api/src/features/ai-analytics/routes/index.test.ts`
- `tests/e2e/admin/`（`admin-real`）：`settings`、`billing`、`support-and-insights`（營運分析）

**手動探索 QA（production）**

- [店家後台流程 QA 2026-09-01](../investigations/2026-09-01-admin-dashboard-flow-qa.html) — F11–F20（本輪首次走這兩條）

**相關文件**

- [architecture/modular-billing.md](../architecture/modular-billing.md)
- [specs/modular-billing-and-usage-metering.md](../specs/modular-billing-and-usage-metering.md)
- [runbooks/billing-incident-response.md](../runbooks/billing-incident-response.md)

## 8. 已知缺口

- **配額預設不強制**。`QUOTA_ENFORCEMENT_MODE` 未設成 `enforce` 時，超量只被記錄。
- **模組快取失效靠呼叫端自律**。沒有集中攔截，新增寫入路徑時很容易漏掉。
- **訪客路徑上的 module gate 需要自行提供 restaurantId**（`resolveGuestRestaurantId`），
  沒有提供就會因為 `NO_RESTAURANT` 被擋——這也是 `POST /guest-orders` 不掛 module gate 的原因之一。
