# 入駐流程

> **對應 master board**：平台管理 → 入駐流程；店家後台 → 開通與首次設定
> **主要角色**：申請人（無帳號）、平台管理者（role 0）、新店主（role 1）
> **最後對照原始碼**：2026-12-06（入口 A）

## 1. 定位

一家新店從「平台決定收它」到「店主能登入後台」為止。自 2026-09-27 起 production 會自動寄信：
申請人收到收件確認，核准後收到店主帳號與設定密碼連結（Cloudflare Email Service，
`ONBOARDING_EMAIL_ENABLED = "true"`）。寄送失敗時核准照樣成功，送達紀錄記 `failed`，由平台人員轉交。

有兩個入口，寫入的東西相同，差在誰設定店主密碼：

| 入口 | 在哪裡 | 店主密碼 | 服務 |
| --- | --- | --- | --- |
| A. 開店申請 → 核准 | 申請：Onboarding App `:3011`；審核：Admin Dashboard「開店申請」`/dashboard/platform/onboarding` | 店主用一次性連結自己設定 | `apps/management-api` 直接寫兩個 D1 |
| B. 平台直接建店 | Admin Dashboard「帳號管理」`/dashboard/account-management` | 管理者在表單裡代設 | `apps/api`，再經 internal API 通知 management-api |

**Management Portal `:3010` 不參與入駐**——它只有 tenants／deployments／health／licenses／markets。

## 2. 觸發與前置條件

| 項目 | 內容 |
| --- | --- |
| 進入點 | 見 §1 表格 |
| 認證 | 申請端**無需帳號**；審核與直接建店都要 role 0 |
| 綁定（入口 A） | management-api 需同時綁 `MANAGEMENT_DB` 與平台 D1（`PLATFORM_DB`） |
| 綁定（入口 B） | api 需 `MANAGEMENT_API` service binding，且 api 與 management-api 的 `INTERNAL_API_TOKEN` **必須存在且相同** |

## 3. Happy path

### 入口 A：開店申請 → 核准

| # | 動作 | 端點／程式 | 狀態 |
| --- | --- | --- | --- |
| 1 | 送出申請（店名、聯絡人、Email、電話、地址、國家／縣市、可選市集、座標） | `POST /onboarding/applications`；每個 IP 每小時 5 筆（D1 條件 upsert） | → `submitted` |
| 2 | 自動配發 subdomain（內部識別用，不再對申請人顯示網址） | `generateSubdomain` + 最多 5 次重試 | — |
| 3 | 發出 application secret | DB 存 hash；正式環境透過申請信箱寄出 `/status/:id#secret` 查詢連結 | — |
| 4 | 通知平台、寄「已收到申請」信 | `notifyPlatformOfNewApplication`（Slack 或 Email Service，見 `apps/management-api/ONBOARDING_NOTIFICATIONS.md`），`waitUntil` 執行，回應 202；同信箱已有待審申請也回 202，不另建申請，改走下方「找回進度」的重寄規則（冷卻期滿才寄新連結，舊連結隨之失效） | — |
| 5 | 平台審核清單（側欄顯示待審數量） | `GET /admin/onboarding/applications` | — |
| 6 | 核准 | `POST /admin/onboarding/applications/:id/approve` | → `provisioning` |
| 7 | 建立租戶與訂閱 | `createTenantWithSubscription` | 寫 `MANAGEMENT_DB` |
| 8 | 建立平台餐廳與店主帳號 | `createPlatformOwnerAccount` | 寫 `PLATFORM DB`：`restaurants`（`isAvailable: false`，幣別／時區依國別）、`users`、`shop_subscriptions`、`password_reset_tokens`，有選市集時加一筆 `market_join_requests`（待核准，不直接入市集） |
| 9 | 產生設定密碼連結 | `createCredentialDelivery` | — |
| 10 | 標記完成 | `UPDATE onboarding_applications SET status='completed'` | → `completed` |
| 11 | 寄出憑證 | `dispatchCredentialDelivery` → Cloudflare Email Service | 成功記 `sent`，失敗記 `failed` |
| 12 | 寄送失敗時，管理者從核准橫幅取得帳號與連結，轉交店主 | `PlatformOnboardingApplicationsView` | — |
| 13 | 店主開連結設定密碼 | `https://admin.makanmasak.com/reset-password?token=…` → `POST /auth/reset-password` | token 作廢、`tokenVersion + 1` |
| 14 | 店主以該帳號登入 | `POST /auth/login` | — |

駁回：`POST /admin/onboarding/applications/:id/reject` → `rejected`。原因必填（2–500 字），
寫入 `rejection_reason` 並記稽核事件；申請人查詢頁會顯示原因。啟用申請人寄信時也會寄出駁回原因。

**找回進度**：申請人在 `/find-application` 輸入原信箱。啟用寄信時，`POST /onboarding/applications/status-link` 只為該信箱最新一筆未駁回的申請重寄查詢連結，已開通的申請也適用。若查無申請或所有申請都已駁回，端點同樣回應 `202`，但不寄信。

自助申請從送出當下起算 15 分鐘冷卻。冷卻期間要求重寄也會收到 `202`，系統不寄信，原連結仍有效。冷卻期滿後要求重寄，系統會產生新連結、使舊連結失效，並重新起算 15 分鐘。關閉寄信時，新申請的成功頁才直接提供查詢連結。

重寄端點另有自己的限流：每個 IP 每小時 5 次，與送件的額度分開計算；超過時回 `429` `RATE_LIMITED`，不是 `202`。

重新產生設定連結：`POST /admin/onboarding/applications/:id/setup-link`，只接受 `completed`
申請；同一個 batch 作廢舊 token、發新的 24h token，並記稽核事件。後台開通資訊面板有按鈕。

> **店主的初始密碼是「不可用密碼」。** `createPlatformOwnerAccount` 用
> `generateUnusablePassword()` 產生隨機字串再 bcrypt，真正的入口是設定密碼連結。
> 所以核准之後、店主點連結之前，那個帳號是登不進去的。

> **連結網域取 `ADMIN_APP_URL`**（`buildSetupPasswordLink`；production 為
> `https://admin.makanmasak.com`，本機為 `http://localhost:3001`），連結落在店家後台的
> `/reset-password`。沒設時才退回 `CORS_ORIGIN` 的第一個值、再退回 `API_BASE_URL`——
> 以前只有這條退路，所以改 `CORS_ORIGIN` 順序會悄悄把連結送到沒有這個頁面的 app；
> 本機的第一個值還是沒有任何 app 在用的 `localhost:5177`。

> **帳號由聯絡 Email 的 `@` 前綴產生**（`generateAvailableOwnerUsername`），`.` 等字元會換成
> `-`，撞名才加亂碼尾碼。這是因為 api 的登入 schema 只接受 `^[a-zA-Z0-9_-]+$`：
> 過去保留了 `.`，`tan.mei@…` 會得到登不進去的 `tan.mei`。入口 B 的帳號由管理者輸入，
> 建立時就走同一條 schema。登入不檢查 `isVerified`，設完密碼即可登入。

> **餐廳 id 必須是 UUID v7。** 註解寫得很明白：v4 的 owner id 會讓這個租戶的菜單圖片上傳直接壞掉。

> **是否寄信看 `ONBOARDING_EMAIL_ENABLED`。** 不是 `"true"` 就是 `manual`，送達紀錄停在
> `pending`；打開後還要 `ONBOARDING_EMAIL_FROM` 與 `ONBOARDING_NOTIFICATION_EMAIL`
> send_email binding，缺一個就記 `failed`。production 自 2026-09-27 起為 `"true"`，
> 當天實測送達紀錄為 `email / sent`。

> **國別、市集與幣別的部署順序**：平台 `0028`、控制面 `0014` 與回填的歷史規劃見
> `docs/superpowers/reviews/2026-09-21-onboarding-locale-and-market.md`。

### 入口 B：平台直接建店

| # | 動作 | 端點／程式 | 失敗時 |
| --- | --- | --- | --- |
| 1 | （可選）建立餐廳 | `POST /restaurants` → `RestaurantsService.createRestaurant` → `provisionRestaurantTenant` | 停用剛建的餐廳並回錯 |
| 2 | 建立店主並代設密碼 | `POST /users`（`role=1`）→ `UsersService.createUser` → `linkRestaurantOwner` | 停用剛建的店主並回錯 |
| 3 | 管理者把帳號與密碼轉交店主 | 人工 | — |

兩步都經 internal API，缺 `INTERNAL_API_TOKEN` 時 `ManagementTenantClient` 直接拋
`INTERNAL_API_TOKEN is not configured`。

## 4. 補償（rollback）

入口 A 的 `activateApplication` catch 會**反序**執行四步補償：

1. `rollbackCredentialDelivery`
2. `rollbackPlatformOwnerAccount`
3. `rollbackTenantProvisioning`
4. 把申請狀態改回 `submitted`

每一步都包在 `runRollbackStep` 裡，單一步驟失敗不會中斷其他步驟。

入口 B 沒有刪除式補償，只把剛建的餐廳或店主設為停用。

## 5. Edge cases 與失敗模式

| 情境 | 系統行為 | 錯誤碼 | 風險 |
| --- | --- | --- | --- |
| 重複核准已完成的申請 | 直接回既有結果（冪等） | — | 🔴 P0（已防） |
| 核准非 `submitted` 狀態的申請 | 「Cannot complete application with status: X」 | — | 🟠 P1 |
| subdomain 被佔用 | 產生建議清單；連續 5 次都撞則「Unable to generate an available subdomain」 | — | 🟡 P2 |
| 已 `rejected` / `completed` 的申請佔用的 subdomain | 不算佔用（查詢有排除這兩種狀態） | — | ⚪ P3 |
| 沒帶 `X-Onboarding-Secret` 查申請 | 401 | `APPLICATION_SECRET_REQUIRED` | 🟠 P1 |
| 建立店主帳號失敗 | 反序補償（見 §4），申請退回 `submitted` | — | 🔴 P0（已防） |
| 憑證寄送失敗 | **不回滾**，`credentialDelivery.status = failed` 並附錯誤訊息 | — | 🟠 P1 |
| 設定連結過期或遺失（24h） | 管理者在開通資訊面板「重新產生連結」，舊 token 一併作廢 | — | 🟡 P2（已防） |
| 同一 IP 一小時內超過 5 筆申請 | 429 | `RATE_LIMITED` | 🟡 P2（已防） |
| 申請 body 不是合法 JSON | 400（#410 正式驗收） | `INVALID_JSON` | ⚪ P3 |
| 沒設任何通知管道 | 每筆申請 log `notification skipped`；平台只能靠側欄待審數量發現。production Email 管道於 #410 完成驗收 | — | 🟠 P1 |
| 缺 `INTERNAL_API_TOKEN`（入口 B） | 建店或建店主都失敗，剛建的列被停用。2026-09-15 查 production：api 與 management-api 都沒有這把 secret，入口 B 從未在線上跑過；之後有沒有補上未再確認 | — | 🔴 P0 |
| 平台 DB binding 沒設定 | 「Platform DB binding is not configured」 | — | 🔴 P0 |
| 本機開發沒有套齊兩套 migration | 核准會失敗——management 的 0010–0012 與平台 `migrations_fresh` 都要套進同一個 local D1 | — | 🟡 P2 |

## 6. 對應程式碼與測試

**程式碼**

- `apps/management-api/src/routes/onboarding.ts` — 公開申請端點與 secret 驗證
- `apps/management-api/src/routes/admin-onboarding.ts` — 審核端點
- `apps/management-api/src/services/OnboardingService.ts:287` — 核准、供應、補償
- `apps/management-api/src/services/TenantService.ts`
- `apps/admin-dashboard/src/views/PlatformOnboardingApplicationsView.vue` — 審核頁與核准橫幅
- `apps/admin-dashboard/src/views/AccountManagementView.vue` — 入口 B
- `apps/admin-dashboard/src/components/dashboard/SetupChecklistCard.vue` — 店主首次登入的開店清單
- `apps/onboarding-app/src/views/ApplicationStatusView.vue` — 申請人查詢進度
- `apps/api/src/services/managementTenantClient.ts` — 入口 B 的 internal API 呼叫

**測試**

- `apps/management-api/src/__tests__/integration/onboarding-workflow.real.integration.test.ts`
- `apps/api/src/__tests__/integration/onboarding-owner-activation.real.integration.test.ts` — 同一間試用店透過收件信查進度、核准後使用開通信設密碼並登入、上架餐點、儲存外帶設定及啟用店家 QR Code，再由訪客送出首單，店主以自己的帳號查到相同訂單。測試在寄信 binding 擷取信件，使用本機資料庫。
- `apps/admin-dashboard/src/views/PlatformOnboardingApplicationsView.test.ts`
- `apps/management-api/src/__tests__/onboarding-*.test.ts` — 限流、通知、寄信、國別與市集
- `tests/e2e/integration/real-workflows.spec.ts` — nightly 走完兩個入口：申請 → 核准 → 設密碼 → 店主登入，以及後台建店 → 店主登入（#379）

## 7. 驗收紀錄與已知缺口

- **申請者信件**（#374）：開通信、駁回信、「已收到申請」信在 2026-09-27 起於 production 開啟（`c0f92c6b`，走 Cloudflare Email Service）。
- **平台通知已驗收**：2026-09-22 已確認 Email 通知送達及側欄待審數量，見 [#410](https://github.com/erictheng93/Makan-Masak/issues/410)。
- **入口 B 在 production 從未跑過**：缺 `INTERNAL_API_TOKEN`（見 §5）。
- **新店在探索頁的呈現**（#386，已修）：入駐不問營業時間，`business_hours` 為 NULL 時
  `getOpeningHoursStatus` 回 `unavailable`，卡片顯示「未提供營業時間」，不再是「休息中」；
  `type: "onboarding"` 與 `onboarding-*` 的 district 不再出現在公開探索 payload。
- **跨兩個 D1 沒有交易**（D1 本來也沒有跨庫交易），一致性完全靠 §4 的補償。
- 舊的 Cloudflare 驗證／完成流程已退役，只保留在歷史文件裡。

已補上（原列於此）：申請人查詢頁（#375）、重新產生設定連結（#376）、新店佔位地址（#377）、
首次登入開店清單（#378）、全流程整合測試（#379）、平台通知與限流（#380，程式面）、
駁回原因（#381）、自助申請改走試用方案、申請頁不再宣稱獨立部署、24 小時上線、專屬網址與已寄確認信。
