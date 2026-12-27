# 監控與稽核

> **對應 master board**：平台管理 → 監控與稽核
> **主要角色**：平台管理者（role 0）、店主（部分）
> **最後對照原始碼**：2026-12-27（§4 稽核日誌、§8 已知缺口）；其餘章節 2026-08-21

## 1. 定位

系統活著嗎、相依健康嗎、誰動了什麼、資料救不救得回來。四塊：健康檢查、監控指標、稽核日誌、備份還原。

## 2. 健康端點不可互換

| 端點 | 會不會碰相依？ | 用途 |
| --- | --- | --- |
| `GET /info` | **不會**，只回靜態中繼資料 | 「Worker 活著嗎」——冒煙測試、LB liveness，最便宜 |
| `GET /api/v1/monitoring/health` | 會：D1 `SELECT 1` + KV **讀取**，另加 Analytics Engine 的延遲與錯誤率 | 「相依健康嗎」——儀表板、告警、頻繁輪詢 |
| `GET /api/v1/system/health` | 會：同樣的 D1 探針 + 同一支唯讀 KV 探針 | 兩支都可以輪詢。這支另外會回報 D1 讀取的 `servedByPrimary`／`servedByRegion` |
| `GET /api/v1/system/health?deep=1` | 會：D1，加上 KV put + get +（背景）delete，再加一筆 uptime evidence 寫入 | 驗證 KV **寫入**路徑。**需要 bearer token**——公開豁免是比對路徑的，刻意不涵蓋這個 |

### KV 寫入約是 KV 讀取的 4 倍、D1 探針的 4.5 倍——公開路徑上一筆都不要放

2026-09-05 對 production 實測（Worker 已回到 APAC，#322 修後）：
D1 `SELECT 1` 約 95ms、KV 讀取約 210ms、每一筆 KV 寫入約 420ms。

公開的 `/api/v1/system/health` 過去每次匿名呼叫要花掉**三筆寫入等級的往返**
（探針的 put + get + delete，再加 uptime evidence 的 put），端點自報 900–1500ms。
現在是「一次 KV 讀取」與 D1 探針**並行**，寫入路徑移到需要認證的 `?deep=1`（#324）。

### 每支探針各自計時

`runBasicHealthCheck` 原本兩支檢查都回報 `Date.now() - startTime`，
而那個 `startTime` 在 D1 查詢**之前**就起算了——D1 花掉的時間會在 KV 的數字裡**再被算一次**。
#324 量到的「KV 是 D1 的三倍」就是這麼來的：它記錄的 KV 356–421ms 裡，
有 115–169ms 其實是 D1 探針被重複計入。現在兩支探針並行且各自計時，
KV 檢查另外帶一個 `probe: "read" | "read-write"` 欄位，讓延遲數字能對上產生它的工作量。

`GET /health` 會轉址到 `/api/v1/monitoring/health`，而且那個回應是裸的
`{ overall, components }`，**不是**統一的 `{ success, data }` 信封。

`/api/v1/system/health/ready` 與 `/live` 是 kubernetes 式探針，**需要 bearer token**。
沒有未認證的 `/api/v1/health` 路由——舊 router 已被 System／Monitoring 兩個 feature 取代。

### 健康要從探針來，不是從計數器來

`MonitoringService` 保有 per-isolate 的行程內計數器。只看計數器的話，
一個沒服務過任何流量的 isolate 會在 D1 掛掉時回報「完全健康」。
所以 `getHealthStatus()` **兩個訊號都用**：探針失敗 → `critical`；探針成功 → 落回計數器推導的狀態，
讓「連得上但很慢」仍能顯示 `warning`。動這段時兩個訊號都要留著。

探針結果快取 **10 秒**（`HEALTH_PROBE_TTL_MS`），所以十個開著的儀表板共用一次探測。

## 3. 監控指標與告警

| 動作 | 端點 |
| --- | --- |
| 指標讀取／清除 | `GET /api/v1/monitoring/metrics`、`DELETE /monitoring/metrics` |
| 回報錯誤 | `POST /monitoring/errors` |
| 告警規則 CRUD | `GET/POST/PUT/DELETE /monitoring/alerts/rules[/:id]` |
| 近期告警／預設值／測試 | `GET /monitoring/alerts/recent`、`/alerts/defaults`、`POST /alerts/test` |
| 總覽與效能報表 | `GET /monitoring/overview`、`/reports/performance` |

門檻常數寫在 `PERFORMANCE_THRESHOLDS`：API 回應 500ms 警告／1000ms 危險、
DB 查詢 100ms／500ms、錯誤率 5%／10%、快取命中率 60%／30%。
這組數字與 CLAUDE.md 的效能目標（P99 < 300ms、P95 < 100ms）是兩套標準，**不要混用**。

系統側另有 `POST /api/v1/system/error-report`、`/errors`、`/performance`、
`GET /system/error-stats`、`DELETE /system/error-reports/cleanup`。錯誤會自動送 Slack。

## 4. 稽核日誌

| 動作 | 端點 | 角色 |
| --- | --- | --- |
| 查詢全平台稽核日誌 | `GET /api/v1/audit-logs` | **僅 role 0** |
| 查詢單店稽核日誌 | `GET /api/v1/audit-logs/restaurants/:restaurantId` | role 0/1，店主限自己的店 |
| 查詢安全事件 | `GET /api/v1/auth/security-events` | **僅 role 0** |
| 管理者動作 | `POST /api/v1/manager/...` | role 0/1 |

沒有任何端點接受外部送來的稽核紀錄。舊的 `POST /api/v1/audit/actions`（離線操作回報）讓任何已登入員工
寫入未經查證的內容，前端也早已不用，2026-12-23 移除。

### 後端自動寫入的範圍

`audit_logs` 由後端在變更成功後寫入，不依賴前端回報。

| 範圍 | `action` | 變更前的值 |
| --- | --- | --- |
| 訂單狀態（含付款結單、全額退款、POS 退款、外送平台自動接單、候位入座／取消） | `order_confirm`、`order_cancel`、`order_update` | 有 |
| 訂單內容：建立、加點、改數量、折扣 | `order_create`、`order_update` | 沒有，細節在 `changes.metadata` |
| 菜單品項、分類、選項群組、選項（含批次價格／供應狀態／搬分類） | `menu_create`、`menu_update`、`menu_delete` | 有 |
| 經理代操作的供應狀態 | `update_menu_availability` | 有 |
| 餐廳資料與設定、店家代碼、店家 QR、店家模式、聯絡管道與 FAQ、服務項目、停用 | `restaurant_update` | 有 |
| 員工角色、方案、地區政策 | `user_role_change`、`plan_change`、`system_config` | 有 |
| 員工新增、改資料、停用、封存、復原、改密碼、平台管理員等級 | `user_create`、`user_update`、`user_archive`、`user_restore`、`password_change` | 有，機密與個資除外 |
| 平台開關某店的功能模組、停用整店 | `subscription_update` | 有 |
| 收款帳號、外送平台連接、收銀機、桌位、座位、優惠券與 POS 促銷、班別、班表、主管代打卡、假別、請假餘額、食譜、訂位與服務預約時段 | `record_create`、`record_update`、`record_delete`、`record_restore`，以 `resource` 區分 | 有，機密除外 |
| 損益費率 | `restaurant_update` | 有 |
| 登入、登入失敗、登出（`resource = 'logins'`） | `login`、`login_failed`、`logout` | 不適用 |
| 帳號鎖定、申請與完成重設密碼、驗證 Email、連結與解除第三方登入（同為 `resource = 'logins'`） | `account_locked`、`password_reset_requested`、`password_reset_completed`、`email_verified`、`oauth_identity_linked`、`oauth_identity_unlinked` | 不適用 |
| 會員個資揭露、名單匯出、封鎖標記，QR code，永久刪除餐廳 | 各自的 action | 沒有或只有 metadata |

訂單狀態紀錄的 `metadata.role` 是操作者的實際角色（`admin`、`owner`、`chef`、`service`、`cashier`）；系統自動變更為 `system`，金流商回呼為 `provider`。PR #535 上線後、此修正部署前的紀錄，除付款結單外一律寫成 `admin`，請以 `user_id` 為準。

菜單與餐廳的紀錄由 `apps/api/src/shared/utils/audited-change.ts` 比對變更前後的資料列產生：

- 只存**有變動的欄位**；新增與硬刪除存整列。內容沒變就不寫。批次操作每個品項一筆。
- 刪除選項時，一併被刪掉的各品項覆寫值存在該筆的 `before.itemOverrides`。刪除品項的最後一個選項群組會清空舊版 `options`，另記一筆該品項的 `menu_update`。
- 值是資料庫欄位，**金額是分**（`priceCents: 15000` 是 NT$150）。
- 變更後的讀取在回應送出後才做，同一毫秒級區間內的其他寫入可能被記到同一位操作者名下。
- 寫入失敗只記 error log，不影響原本的操作。

**機密不進稽核**：`audit-trail.ts` 的 `AUDITED_COLUMNS` 對含機密或個資的表採**白名單**，沒列出的欄位一律不存。
密碼、金鑰、webhook 密鑰、時薪、電話、Email、地址只記成 `"***"`（有改，但不存值），商店代號只留末四碼。
在這些表加欄位時，要列進白名單才會被記錄。

**登入與安全事件**（`resource = 'logins'`）含 IP，`cleanupOldLoginAudits` 每週清掉超過 90 天的。
帳號不存在的失敗登入只記 IP 與裝置，不記輸入的內容：使用者可能誤把密碼打在帳號欄。
密碼錯誤的紀錄沒有 `user_id`，因為無法證明是本人。帳號鎖定後的重試，同一帳號與 IP 每 15 分鐘只記一筆。

批次建立時段、班表，以及批次發放假別，各記一筆摘要（`metadata.event`、`metadata.count`），不逐筆記。

**沒有寫入稽核的操作**：餐廳與租戶開通（含開通時建立的第一個店主帳號）、入座／離席／清桌、員工自己打卡與換班、
請假申請與審核（審核者存在申請列上）、食材與庫存（另有 `ingredient_stock_movements`）、廚房品項狀態。

### 店主看得到什麼？

後台「操作紀錄」頁（`/dashboard/audit-log`，role 0、1）讀 `GET /api/v1/audit-logs/restaurants/:restaurantId`，
可依類別與日期篩選。店主只能查自己的店，而且：

- 列訂單、菜單、餐廳、桌位、優惠券、員工、收款帳號、會員八類；方案與模組開關等平台紀錄不列。
- 登入紀錄數量多，不在「全部」裡，選「登入紀錄」才會列出。
- 平台管理員只顯示身分，不顯示姓名或 id；回應不含 IP 與 user agent。
- 排除 `metadata.offline` 的紀錄：那是已移除的 `POST /audit/actions` 寫的，內容未經查證。

### 平台管理員的「安全紀錄」頁

後台「平台管理 → 安全紀錄」（`/dashboard/platform/security`，僅 role 0，不需先選餐廳）讀
`GET /api/v1/auth/security-events`，列出全平台的登入與安全事件：時間、事件、帳號與所屬店家、IP、裝置。

- 頁面可依事件類型與日期篩選，每頁 50 筆；API 另外支援 `severity`。
- 帳號鎖定、重設密碼等事件沒有 `restaurant_id`，店主的「操作紀錄」頁看不到，只有這裡查得到。
- 查無帳號的嘗試顯示「查無此帳號」。

### 能不能拿來還原？

不能直接還原：沒有讀取 `audit_logs` 並寫回的程式。它能回答「改之前是多少」，再由人改回去。
現有的還原是其他機制：員工封存可復原（`POST /users/:id/restore`）、優惠券啟停可復原，
整庫則用 D1 Time Travel（見 §5 與 runbook）。

已刪除的菜單品項和桌位可在後台「已刪除」視窗復原（role 0、1，各列最近 100 筆）：

- `POST /menu/items/:id/restore`：品項維持停售，由店主確認後再上架；原分類若已刪除會一併復原。顧客的收藏不會回來。寫入 `menu_restore` 稽核。
- `POST /tables/:id/restore`：原 QR code 立刻恢復有效（貼紙若曾外流，需備妥並啟用新碼才會讓舊貼紙失效），一起刪除的座位一併復原。桌號已被別桌使用時回 409 `TABLE_NUMBER_TAKEN`。

永久刪除餐廳會一併刪掉該店的 `audit_logs`，只留下一筆 `restaurant_delete`。表上沒有禁止修改或刪除的 trigger，
除登入與安全事件（90 天）外也沒有保留期限。

## 5. 備份與還原

| 動作 | 端點 |
| --- | --- |
| 建立／上傳 | `POST /api/v1/backup/create`、`/upload` |
| 列表／明細／下載 | `GET /backup/list`、`/:id`、`/:id/download` |
| 還原 | `POST /backup/:id/restore` |
| 刪除 | `DELETE /backup/:id` |
| 設定 | `GET /backup/configurations/:restaurant_id`、`POST /backup/configurations` |
| 健康與指標 | `GET /backup/system/health`、`/restaurants/:restaurant_id/metrics` |
| 告警 | `GET /backup/alerts/:restaurant_id`、`PATCH /alerts/:id/acknowledge`、`/resolve` |

排程備份由獨立的 `apps/backup-scheduler`（Cron Worker）觸發，匯出到 R2。

## 6. Edge cases 與失敗模式

| 情境 | 系統行為 | 風險 |
| --- | --- | --- |
| 拿 `/info` 當相依健康檢查 | 永遠 200——D1 掛了也一樣 | 🔴 P0 |
| 用 `/api/v1/system/health?deep=1` 做高頻輪詢 | 每次兩筆 KV 寫入，成本與配額都在燒；需要 token，匿名者打不到 | 🟠 P1 |
| 期待 `/health` 回統一信封 | 它回裸 payload，解析會壞 | 🟡 P2 |
| 未帶 token 打 `/health/ready`、`/live` | 401 | 🟡 P2 |
| isolate 沒流量 | 計數器全 0，但探針仍會如實回報相依狀態 | 🔴 P0（已防） |
| 10 秒內重複查健康 | 回快取結果，不重打探針 | — |
| 非 role 0 查稽核日誌 | 403 | 🔴 P0 |
| Analytics Engine 未綁定 | 延遲／錯誤率欄位缺值，其餘健康資訊照常 | 🟡 P2 |

## 7. 對應程式碼與測試

**程式碼**

- `apps/api/src/features/monitoring/services/MonitoringService.ts:360` — `getHealthStatus`、探針快取、門檻
- `apps/api/src/features/monitoring/routes/index.ts`
- `apps/api/src/features/system/routes/index.ts` — 深度健檢與錯誤回報
- `apps/api/src/features/manager/routes/audit-logs.ts`
- `apps/admin-dashboard/src/views/AuditLogView.vue` — 單店操作紀錄頁
- `apps/admin-dashboard/src/views/PlatformSecurityView.vue` — 平台安全紀錄頁
- `apps/api/src/features/authentication/services/AuthService.ts` — `logSecurityEvent`、`getSecurityEvents`
- `packages/database/src/services/audit-trail.ts`、`apps/api/src/shared/utils/audited-change.ts` — 後端寫入
- `apps/api/src/features/backup/routes/index.ts`
- `apps/backup-scheduler/` — 排程備份

**測試**

- `apps/api/src/features/manager/routes/audit-logs.test.ts`
- `apps/api/src/__tests__/integration/audit-trail.real.integration.test.ts`
- `apps/api/src/__tests__/integration/audit-coverage.real.integration.test.ts` — 員工、收款、店務設定、登入，以及機密不外洩
- `apps/admin-dashboard/src/views/AuditLogView.test.ts`、`PlatformSecurityView.test.ts`
- `apps/api/src/features/backup/routes/index.test.ts`
- `apps/admin-dashboard/src/views/MonitoringView.test.ts`

**相關文件**

- [runbooks/backup-restore-runbook.md](../runbooks/backup-restore-runbook.md)
- [runbooks/incident-triage-runbook.md](../runbooks/incident-triage-runbook.md)
- [runbooks/rollback-runbook.md](../runbooks/rollback-runbook.md)

## 8. 已知缺口

- **登入與安全事件以外的全平台稽核沒有畫面**。`GET /audit-logs` 僅限 role 0，沒有日期篩選，`count` 是本頁筆數而不是總數。
- **單店稽核頁不能依操作者或單一品項篩選**，也不顯示總筆數。排序會讀該店全部紀錄，量大時要補
  `(restaurant_id, created_at_ms)` 索引。
- **安全紀錄頁不能依帳號或 IP 搜尋**，也不會在帳號被鎖定時主動通知。
- **稽核涵蓋仍有缺口**：未涵蓋的操作見 §4。
- **監控門檻與效能目標是兩套數字**，沒有對齊。
- **備份還原沒有定期演練紀錄**，還原路徑只在 runbook 裡描述。
