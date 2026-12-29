# 自架退路：workerd 源站 + Cloudflare 邊緣

> **狀態：備用方案，未排定執行。** 評估日期 2026-12-28，實測版本 workerd `1.20261223.1`。
> workerd 變動很快，啟用前請先重做[第 8 節](#8-啟用前要重新確認)的檢查。

## 1. 結論

- **可行，限單機。** 四個 Worker 合併成一個程序後，已在 workerd 上啟動並通過基本測試。
- **叢集模式不採用。** 它仍是實驗性功能，每次寫入都要等物件儲存上傳完成，且有未解問題（[#9091](https://github.com/cloudflare/workerd/issues/9091)、[#9092](https://github.com/cloudflare/workerd/issues/9092)）。
- **不使用 celld。** 專案[已封存](https://github.com/denoland/celld)，功能併入 workerd。

### 這條退路能擋什麼

| 情境 | 有效？ |
|---|---|
| Workers、D1、KV 等服務的費用、限制或政策改變 | ✅ |
| Workers 或 D1 長時間故障，但 CDN、Tunnel 正常 | ✅ |
| Cloudflare 帳號被停權或無法登入 | ❌ DNS、Tunnel、Pages 都在同一帳號 |
| Cloudflare 全球網路故障 | ❌ |

後兩種情境需要另備 DNS、TLS、前端主機和流量防護。最低限度的準備是：**網域註冊商不要只放在 Cloudflare，D1 與 R2 備份也要有一份在 Cloudflare 以外。**

## 2. 目標架構

```text
瀏覽器
  │
Cloudflare：DNS、TLS、WAF、CDN
  ├─ Pages：customer / admin / kitchen / onboarding（維持現狀）
  └─ Tunnel（由源站主動連出）
        │
      單一主機，不開放任何對外連入埠
        ├─ cloudflared
        └─ workerd 127.0.0.1:8787
             ├─ api.makanmasak.com         → apps/api
             ├─ realtime.makanmasak.com    → apps/realtime
             ├─ manage-api.makanmasak.com  → apps/management-api
             └─ images.makanmasak.com      → apps/image-processor
```

前端留在 Pages、API 網域不變，所以前端不必修改或重新部署。

### 源站防護：用 Tunnel，不要只靠 IP 白名單

Cloudflare 的 IP 由所有客戶共用。只放行這些 IP，其他 Cloudflare 客戶仍能連到源站，並自行指定 `CF-Connecting-IP`（[官方說明](https://developers.cloudflare.com/fundamentals/reference/http-headers/#trust-visitor-ip-headers)）。

| 做法 | 判斷 |
|---|---|
| **Cloudflare Tunnel，並封鎖所有連入** | ✅ 採用 |
| 自有憑證的 Authenticated Origin Pulls（zone 或 hostname 層級）+ IP 白名單 | 可作替代，不能與 Tunnel 併用 |
| 全域 Authenticated Origin Pulls | ❌ 憑證為所有客戶共用 |
| 只有 IP 白名單 | ❌ |

workerd 必須只監聽 `127.0.0.1`。實測它會原樣接受請求自帶的 `CF-Connecting-IP`，而限流與稽核都信任這個標頭。

另外要在 Cloudflare 啟用 **Add visitor location headers**，源站才會收到 `CF-IPCountry`。`request.cf` 在 workerd 只有連線位址，沒有 ASN 等資訊。

## 3. 實測紀錄

環境為 macOS arm64、單一 workerd 程序、空資料庫。打包來源是當時的工作目錄，含未提交的套件更新。

| 項目 | 結果 |
|---|---|
| 現有設定直接執行 | ❌ `services`、`ai`、`vectorize`、`send_email`、`analytics_engine_datasets`、`script_name` 會被拒絕；移除後可啟動 |
| 合併四個 Worker | ✅ 各服務都有回應，約 250 MB 記憶體 |
| Migration | ✅ platform 53 個、management 19 個檔案全部成功 |
| D1 | ✅ FTS5 查詢、`withSession`、batch 失敗回滾、重啟後保留 |
| KV、R2、Cache API、Rate Limit | ✅ 單次操作成功 |
| Queue、Cron | ✅ 訊息可送出、排程會觸發；未驗證各工作的執行結果 |
| WebSocket | ✅ JWT 驗證、heartbeat、廣播；錯誤 token 被拒 |
| 線上備份 | ✅ `sqlite3 .backup`，`integrity_check` 為 ok |
| 還原到全新資料目錄 | ✅ |
| 用 `sqlite3` 離線建庫後交給 workerd | ✅ |
| Worker 連線到私有 IP | ❌ 使用 wrangler 設定時會被拒絕 |

**尚未驗證：** 正式資料匯入、完整點餐流程、Linux、負載、Tunnel 上的 WebSocket、大量連線與休眠喚醒、磁碟寫滿或突然斷電。

## 4. 需要的程式改動

### 4.1 合併入口

wrangler 格式的設定一次只能執行一個 Worker，因此用一個入口依網域分流。這是結構示意，不是完成品：

```js
import api from "./api.js";
import realtime, { RealtimeSession } from "./realtime.js";
import management from "./management-api.js";
import images from "./image-processor.js";
export { RealtimeSession };

// 依 Host 選服務；未知的 Host 回 404，不要預設導向 API。
// 每個服務都要有自己的 env，不能共用同一份。
```

- **環境變數會撞名。** `CORS_ORIGIN`、`API_BASE_URL`、`JWT_SECRET`、`INTERNAL_API_TOKEN` 在多個 Worker 中同名，值可能不同。用前綴存放，再由入口組出各服務的 `env`。
- **綁定要對應。** `PLATFORM_DB` 指向 `DB`；`AUDIT_ARCHIVE` 指向 `BACKUP_STORAGE`，兩者在正式環境是同一個 bucket。
- **`MANAGEMENT_API`** 換成呼叫 `management.fetch()` 的物件，並移除 `CF-Connecting-IP`，維持現有內部呼叫的行為。
- **Cron 要分流。** 依 `event.cron` 只呼叫對應的服務。`management-api` 和 `image-processor` 的處理函式不檢查 cron，全部轉送會讓它們每次觸發都執行。
- **`RealtimeSession`** 移除 `script_name`，改成同一個 Worker 內的 class。

若想保留多個 Worker，可改用 workerd 原生的 Cap'n Proto 設定。它也能放行私有網路，但與本專案的整合尚未驗證。

### 4.2 替換不支援的服務

| 服務 | 做法 | 必要性 |
|---|---|---|
| Email 綁定 | 改用 HTTP API；可沿用 Cloudflare Email Service 的 REST API，或換成其他廠商。`NotificationService` 已有 provider 結構，`OnboardingService` 則直接使用綁定 | 切換前必要 |
| Analytics Engine | 沒有綁定時監控數字會是空的；改接外部監控 | 可延後，但要先有存活監控 |
| Workers AI、Vectorize | 語意搜尋預設關閉，要設 `DISCOVERY_SEMANTIC_ENABLED=true` 才啟用。關閉時仍有 FTS5 和前綴搜尋 | 不需處理 |
| 圖片 | 只讀寫 R2，不依賴 Cloudflare Images | 只需複製物件 |
| 租戶部署 | 見[第 7 節](#7-風險登記)風險 6 | 不需處理 |

## 5. 資料遷移

正式資料庫是從舊版 schema 演進而來，與 baseline 不同（見 `CLAUDE.md`），**不能假設資料可以直接匯入新 schema**。

1. 從 D1 匯出。資料庫含 FTS5 虛擬表，`wrangler d1 export` 不支援；使用現有的 `scripts/archive/d1_snapshot.py`，或解密[每日封存](../../scripts/archive/README.md)。產物是完整的 SQLite 檔，已重建搜尋索引；用空資料庫實測，可直接交給 workerd 開啟。

   若決定沿用正式環境的 schema，直接使用該檔並跳到第 6 步。若要改用新的 STRICT schema，繼續第 2 步。
2. 比對 table、column、index、trigger 差異，逐項決定如何處理。
3. 在離線機器用 `sqlite3` 套用 migration 建立新庫。
4. **先移除 trigger，再匯入資料，最後重建。** 現有超過 100 個 trigger，有的會拒絕寫入，有的會更新統計，匯入時觸發可能造成錯誤或重複計算。
5. 重建 `dish_search_fts`，不要搬移它的 shadow tables。
6. 執行 `PRAGMA integrity_check` 與 `PRAGMA foreign_key_check`。
7. 核對每張表的筆數，以及訂單、付款、退款、儲值餘額的總額；金額要依幣別分開加總。

匯入新 schema 會套用 STRICT，舊資料若有型別錯誤會在這一步失敗。這是預期的檢查，不要改回非 STRICT 來繞過。

**放入 workerd：** 檔名由資料庫 ID 推導。先用空的資料目錄啟動並查詢一次，記下 `<data-dir>/d1/D1Database/` 內的檔名；停止 workerd 後，移除該檔與 `-wal`、`-shm`，再放入準備好的檔案。

其他資料：

| 資料 | 處理方式 |
|---|---|
| R2 圖片、備份、稽核封存 | 用 S3 API 複製，核對數量與大小 |
| `TOKEN_BLACKLIST` | **必須處理。** 遺漏會讓已撤銷的 token 重新生效。最簡單的做法是在所有服務同時更換 `JWT_SECRET`（若有設定 `REALTIME_JWT_SECRET` 也一併更換），讓所有人重新登入 |
| 其他 KV | 主要是快取；切換前逐一確認，不要直接假設可丟棄 |
| Durable Object | 不必搬。只存房間資訊，連線時會重建 |
| Queue | 停止寫入後等它清空 |

## 6. 維運與切換

### 6.1 主機

- 固定 workerd 版本，不使用 `latest`。D1、KV、R2、Queues、Cron 都需要 `--experimental`。
- 用 systemd 或容器自動重啟，資料目錄放在持久磁碟並監控剩餘空間。
- 監控 `/api/v1/monitoring/health`、磁碟、備份時間與 Cron 是否準時執行。
- 只執行一個 workerd 程序，不要讓兩個程序共用同一份資料目錄。

### 6.2 備份

自架後沒有 D1 Time Travel（目前為 30 天、分鐘級還原）。最低要求：

- 兩個 D1 資料庫定時執行 `sqlite3 <檔案> ".backup <目的檔>"`。不要直接複製使用中的 `.sqlite` 檔，會漏掉 WAL 內容。
- R2 資料一併備份。
- 加密後存到主機以外，且至少一份不在 Cloudflare。
- 每季還原到全新主機一次，並記錄花費時間。

**可能遺失的資料量等於備份間隔。** 若不能接受，需另外評估連續複製工具；目前尚未驗證與 workerd 的相容性。

### 6.3 切換步驟

1. 在測試網域部署，以 `SMOKE_*_URL` 執行 `pnpm smoke:order-flow`。
2. 用正式資料完整演練一次，記錄停機時間。
3. 公告停機，停止舊環境寫入，**並停用舊 Worker 的 Cron**。兩邊同時執行可能造成重複扣款、對帳或通知。此時保留 Queue consumer，否則 Queue 無法清空。
4. 等 Queue 清空，**再停用舊 Worker 的 Queue consumer**，最後記下 D1 Time Travel bookmark。consumer 會寫入 D1，順序不能對調。主佇列清空不代表全部成功，另外檢查 `makanmasak-search-sync-dlq-prod`；有訊息時，匯入後要重建搜尋索引。
5. 匯出、匯入並核對資料。
6. 移除舊 Worker 的 custom domain，將網域指向 Tunnel。
7. 執行 smoke test，並檢查付款 webhook、簡訊、Email 和印表機。
8. 恢復營業。

**回退界線：** 第 8 步之前可以直接切回舊環境，但要重新啟用舊 Worker 的 Cron 與 Queue consumer。之後新訂單只存在自架端，切回必須先反向搬移資料。舊 D1 至少保留 30 天。

## 7. 風險登記

以下評級適用於本文件的架構，不是完全離開 Cloudflare 的情況。

| # | 風險 | 等級 | 對策 |
|---|---|---|---|
| 1 | 資料遷移錯誤，或災難時無法還原 | **高** | 第 5、6.2 節 |
| 2 | 單一主機故障，所有店家停擺 | **高** | 備援主機映像、還原演練；接受停機時間 |
| 3 | 資料服務仍是實驗性功能，升級可能破壞相容性 | **高** | 固定版本，用正式資料副本測試升級 |
| 4 | 密鑰遺失 | **高** | 見下方「現在就要做的事」 |
| 5 | 跨 Worker 整合：變數撞名、Cron 重複執行 | 中 | 第 4.1 節 |
| 6 | 租戶部署系統依賴 Cloudflare API | 低 | 只有 `/deployments`、`/updates` 相關路由使用；開店與 onboarding 只寫資料庫 |
| 7 | WebSocket 大量連線、斷線後同步 | 中 | 負載測試與 smoke test |
| 8 | 源站被繞過、IP 偽造 | 中（未用 Tunnel 則為高） | 第 2 節 |
| 9 | 限流計數在重啟後歸零 | 低 | 只影響 Rate Limit 綁定；登入失敗與訪客點餐計數存在 D1 |
| 10 | 單一資料庫寫入瓶頸 | 低，待實測 | D1 在 Cloudflare 上同樣由單一主節點處理寫入，不是自架才有的限制 |

### 現在就要做的事

這些工作不必等到搬遷，越晚做越難補救：

- [ ] 確認所有正式 secret 在密碼管理器中有副本。Cloudflare 設定後不會再顯示內容。
  - 2026-12-28 查得的名稱（日後用 `wrangler secret list --env production` 重查）：
    - `api`：`ALERT_EMAIL_TO`、`CLOUDFLARE_API_TOKEN`、`ENCRYPTION_KEY`、`INTERNAL_API_TOKEN`、`JWT_SECRET`、`QR_SIGNING_KEY`
    - `management-api`：`INTERNAL_API_TOKEN`、`JWT_SECRET`、`MANAGEMENT_JWT_SECRET`、`PLATFORM_NOTIFICATION_EMAIL`、`PLATFORM_NOTIFICATION_EMAIL_FROM`
    - `realtime`、`image-processor`：`JWT_SECRET`
  - 遺失 `ENCRYPTION_KEY`：資料庫中已加密的憑證（AI 金鑰、外送平台、店家支付）無法解開。
  - 遺失 `QR_SIGNING_KEY`：已印出的桌位與座位 QR 碼失效。
- [x] D1 匯出腳本與每日加密封存：`scripts/archive/`、`.github/workflows/production-d1-archive.yml`（自 2026-11-17 起成功執行）。
- [ ] 封存再存一份到 Cloudflare 以外。目前只存在同一帳號的 R2，帳號停權時會一起失去。
- [x] 封存失敗或沒有執行時主動通知。API Worker 每天檢查，缺少時寄到 `ALERT_EMAIL_TO`（2026-12-29 部署，並確認收到測試信）。
- [x] 確認網域註冊商帳號可獨立登入（2026-12-29 確認）。

可順手改善，但不急：集中取得用戶端 IP 的程式（目前 18 個檔案直接讀取 `CF-Connecting-IP`），以及讓 `OnboardingService` 共用 Email provider。

## 8. 啟用前要重新確認

- [ ] workerd 的 D1、KV、R2、Queues、Cron 是否已脫離實驗階段：[README](https://github.com/cloudflare/workerd#supported-services)
- [ ] `workerd serve --help` 的支援欄位與限制是否改變
- [ ] 各 `wrangler.toml` 是否新增綁定、Cron 或環境變數
- [ ] 合併後的程式能否啟動，所有 migration 能否套用
- [ ] 語意搜尋與租戶部署是否仍未使用
- [ ] 第 3 節「尚未驗證」的項目

## 參考資料

- [workerd](https://github.com/cloudflare/workerd)、[Docker 部署](https://github.com/cloudflare/workerd/blob/main/docker/README.md)、[systemd 部署](https://github.com/cloudflare/workerd/blob/main/docs/systemd.md)
- [Cloudflare：保護源站](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/)、[Tunnel](https://developers.cloudflare.com/tunnel/)、[Authenticated Origin Pulls](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/)
- [D1 匯出限制](https://developers.cloudflare.com/d1/best-practices/import-export-data/)、[Email Service](https://developers.cloudflare.com/email-service/)
- [備份還原手冊](../runbooks/backup-restore-runbook.md)、[部署指南](./DEPLOYMENT_GUIDE.md)
