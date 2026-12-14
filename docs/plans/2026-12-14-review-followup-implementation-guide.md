# 專案掃描後續：實作指導文件

- 日期：2026-12-14
- 基準 commit：`fba475506`（掃描報告是在 `73f1739` 產出的，兩者之間差一個依賴安全更新）
- 來源：外部掃描報告 `Makan-review-73f1739`，經對照原始碼驗證後收斂成本文件
- 用途：實作者照本文件施工；完成後由稽核者依每節的「驗收條件」逐項檢查

## 0. 總覽

| 編號 | 工作 | 性質 | 是否必做 |
| --- | --- | --- | --- |
| PR-1 | 修列印佇列容量判斷 | 正式環境 bug | 必做，最優先 |
| PR-2 | 移除未使用的依賴 | 清理 | 必做 |
| PR-3 | `npx` 改 `pnpm exec` | 供應鏈防護 | 建議做 |
| PR-4 | customer-app 的 dayjs 改原生 | 減少依賴 | 選做 |
| PR-5 | print-agent 的 dotenv 改原生 | 減少依賴 | 選做 |
| M-1 | 量測候位時間重算的實際查詢數 | 只量測，不改碼 | 建議做 |

通用規則：

- 每個 PR 一個分支、一個 worktree（`scripts/session-worktree.sh <branch>`）。不要在主 checkout 直接改，那裡有其他 session 在用。
- PR-2 和 PR-4、PR-5 都會動 `pnpm-lock.yaml`，請依序合併，不要平行開。
- 推 PR 分支前跑 `pnpm verify`；PR 上的 CI 是最終關卡。
- commit 訊息與 PR 描述不加任何 AI 署名。
- 本文件沒寫到的重構一律不做。施工中發現的其他問題，記到 `TODOS.md`，不要順手修。

## 1. 已處理、不需要再做的項目

掃描報告的「優先安全更新」整節已被 `fba475506` 處理，lockfile 目前為：

| 套件 | 報告當時 | 現在 | 修補門檻 |
| --- | --- | --- | --- |
| `vue-i18n`、`@intlify/core-base` | 11.4.16 | 11.4.27 | 11.4.22 |
| `css-what` | 6.2.2 | 8.1.0 | 8.1.0 |
| `minimatch`（11.x 那一支） | 11.0.9 | 11.0.12 | 11.0.10 |

## 2. 明確不做的項目

- **TypeScript 7 全面升級**：vue-tsc 與 typescript-eslint 支援 TS 7.1 API 之前，升級會同時弄壞 lint、五個 Vue app 的 typecheck 和 `packages/database` 的 build。見 `CLAUDE.md`「TypeScript is installed twice, on purpose」。
- **Hono 5、Pinia 4、Vite 8、Vitest 5、Tailwind CSS 4**：目前沒有非升不可的理由，各自是獨立的遷移專案，不在本輪範圍。
- **報告第四節 P1、P2 的效能項目**（廚房批次 API、語言按需載入、預約時段批次 INSERT、銷售預測、報表動態 import）：數字是從程式碼推算的，正式資料庫資料量很小，先不動。只做 M-1 的量測。
- **Patch、Minor 例行升級**（Vue 3.5.47、Drizzle 0.45.4、axios、ws、uuid、Wrangler、Turbo）：交給既有的排程依賴更新流程，不併入本輪。

---

## PR-1：修列印佇列容量判斷

### 問題

`packages/queue-core/src/print/services/PrintJobManager.ts:104`：

```ts
if (this.jobs.size >= this.config.maxQueueSize) {
  throw new PrintJobError("Print queue is full");
}
```

`jobs` 這個 Map 同時存放等待中和已結束的工作，而已結束的工作沒有任何路徑會被移除：

- `cleanupCompletedJobs()`（同檔第 478 行）在整個 repo 沒有呼叫端。
- `config/defaults.ts` 的 `cleanup.cleanupInterval`、`cleanup.completedJobRetention` 沒有人讀。
- 就算有人呼叫，它只清 `completed` 和 `cancelled`，`failed` 永遠留著。

結果：print-agent 每次啟動後累計建立 100 筆工作（`MAX_QUEUE_SIZE` 預設值），之後所有列印請求都被拒絕，只有重啟能恢復。印表機完全閒置時也一樣。

### 修法

只改 `PrintJobManager.ts`，並新增一個測試檔。

1. 容量只計「還沒結束」的工作，也就是狀態為 `pending`、`printing`、`paused` 的工作。
   - 等待重試的工作在 `retryDelay` 期間狀態仍是 `printing`（見 `handleJobError`），所以會被算進去，這是對的。
2. 已結束的工作（`completed`、`failed`、`cancelled`）只保留最近的固定筆數，超過就從最舊的開始刪。
   - 上限用檔案內的常數即可，建議 200。不要為它新增設定欄位。
   - `Map` 的迭代順序就是插入順序，所以依序迭代、遇到已結束的就刪，刪到剩下上限筆數為止。
   - 修剪放在 `createJob` 開頭、容量檢查之前。只有這一個呼叫點，不要加計時器。
3. 加一行 `// ponytail:` 註解說明：歷史只保留在記憶體、上限固定，需要長期稽核紀錄時改由持久層負責。

不要做的事：

- 不要把工作拆成「活動」和「歷史」兩個集合。`getJob`、`getJobsByDevice`、統計函式都讀同一個 Map，拆開會擴大改動範圍。
- 不要把 `cleanupCompletedJobs` 接上 `setInterval`。修剪已經涵蓋它的用途。這個函式本身留著或刪掉都可以，若刪除要連 `jobs_cleaned_up` 事件型別一起刪，並確認沒有訂閱者。
- 不要調高 `maxQueueSize` 預設值來「解決」問題。

### 測試

新增 `packages/queue-core/src/print/services/PrintJobManager.test.ts`，至少涵蓋：

1. **回歸案例**：`maxQueueSize` 設為 2，讓超過 2 筆工作依序完成後，再呼叫 `createJob` 仍然成功。這個測試在修正前必須是紅的。
2. **容量仍然有效**：不呼叫 `initialize()`（工作會停在 `pending`），建立 2 筆後第 3 筆拋出 `PrintJobError`。
3. **歷史有上限**：完成的工作數超過保留上限後，`getQueueStatistics().total` 不會超過「上限加活動中的數量」。
4. **失敗的工作也會被修剪**：executor 一律 reject、`maxRetries` 設為 1，跑超過上限筆數後 `failed` 的數量不超過上限。

測試注意事項：

- 處理迴圈是 `setInterval(…, 1000)`，用 `vi.useFakeTimers()` 加 `vi.advanceTimersByTimeAsync()` 推進，不要真的等。
- 每個測試結束要 `await manager.shutdown()`，否則 interval 會洩漏到下一個測試。
- 依專案測試規範，不要對時間戳或產生的 job id 做精確比對。

### 驗收條件

- [ ] `PrintJobManager.ts:104` 的判斷不再使用 `jobs.size`。
- [ ] 上述四個測試存在，且第 1 個在還原修正後會失敗。
- [ ] `pnpm exec turbo run typecheck lint test --filter=./packages/queue-core --filter=./apps/print-agent` 全綠。
- [ ] 沒有新增設定欄位，沒有新增計時器，`packages/shared-types` 沒有被改動（除非選擇刪除 `jobs_cleaned_up`）。
- [ ] diff 只涉及 `PrintJobManager.ts` 和新測試檔。

### 施工時會看到、但不在本 PR 範圍的問題

請記到 `TODOS.md`，不要一起修：

- `retryJob()` 實際上永遠回傳 `false`：工作只有在 `attempts >= maxAttempts` 時才會變成 `failed`，而 `retryJob` 又要求 `attempts < maxAttempts`。
- `pauseDeviceJobs()` 把執行中的工作標成 `paused`，但 `processJob` 仍在跑，跑完會直接蓋成 `completed`。
- `handleJobError` 排的重試 `setTimeout` 在 `shutdown()` 時沒有清掉。
- `getQueueStatistics().completed` 修正後變成「最近保留的筆數」而不是累計值。若有畫面把它當累計數顯示，需要另外處理。

---

## PR-2：移除未使用的依賴

### 要刪的宣告

以下套件在原始碼中沒有任何 import（已用全 repo 搜尋確認，文件裡的範例程式不算）：

| 套件 | 從哪個 `package.json` 移除 |
| --- | --- |
| `lodash-es`、`@types/lodash-es` | `apps/admin-dashboard`、`apps/customer-app`、`apps/management-portal` |
| `@pinia/testing` | `apps/admin-dashboard`、`apps/management-portal` |
| `@vueuse/components` | `apps/customer-app` |
| `qrcode-reader` | `apps/customer-app` |
| `@paralleldrive/cuid2` | `packages/database` |

以下兩個找不到 import，但請先各自再確認一次才刪：

| 套件 | 位置 | 確認方式 |
| --- | --- | --- |
| `glob` | 根 `package.json` | `git grep -nE "require\(['\"]glob['\"]\)\|from ['\"]glob['\"]"`，注意不要把 `globals` 算進去 |
| `sql.js` | 根 `package.json`、`apps/api/package.json` | 刪除後跑 `apps/api` 的單元測試與 real-integration 測試。`apps/api/src/__tests__/sql.js.d.ts` 和 `.gitignore:194` 的例外規則若確定沒用，一併移除 |

`sql.js` 若刪除後任何測試失敗，就還原並在 PR 描述註明，不要硬刪。

### 要同步清的設定

| 檔案 | 要移除的內容 |
| --- | --- |
| `apps/admin-dashboard/vite.config.ts` | `manualChunks` 裡的 `lodash-es` 分支（約第 175 行）、`optimizeDeps.include` 的 `"lodash-es"`（約第 216 行） |
| `apps/customer-app/vite.config.ts` | `manualChunks` 裡的 `qrcode-reader` 分支（約第 217 行）和 `lodash-es` 分支（約第 247 行） |
| `apps/customer-app/vite.config.optimized.ts` | `utils-vendor` 陣列裡的 `"lodash-es"`（約第 166 行）、`optimizeDeps.exclude` 的 `"qrcode-reader"`（約第 248 行） |

`vite.config.optimized.ts` 沒有任何 script 使用，但 `apps/customer-app/src/tests/pwa-dead-code-regression.test.ts` 會讀它的內容，改完要確認該測試仍通過。

### 不要動的東西

- `pnpm-workspace.yaml` 的 `lodash`、`lodash-es` overrides：間接依賴仍會用到，這是安全釘選。
- `pnpm-workspace.yaml` 的 `js-beautify>glob`、`workbox-build>glob`：那是間接依賴的釘選，和根目錄的直接依賴無關。
- 根目錄的 `supports-color` devDependency：它看起來沒被 import，但負責讓整個 workspace 只有一份 vitest。見 `CLAUDE.md`。
- `packages/shared/utils/codeSplitting.ts` 裡提到 `lodash` 的正規表示式：無害，留著。

### 步驟

1. 改 `package.json` 和上表的 vite 設定。
2. `pnpm install </dev/null`（背景或代理執行時 stdin 不關會卡住）。
3. `pnpm check:single-test-runner`。任何讓 pnpm 重新解析 lockfile 的變更都可能把 vitest 拆成兩份，輸出必須只有一個 instance。
4. `pnpm exec tsc --version` 應為 7.x，`node -p "require('typescript').version"` 應為 6.x。
5. 建置受影響的三個 Vue app，例如 `pnpm exec turbo run build --filter=./apps/customer-app --filter=./apps/admin-dashboard --filter=./apps/management-portal`。
6. `pnpm verify`。

### 驗收條件

- [ ] 上表列出的宣告全數移除；`glob`、`sql.js` 若保留，PR 描述有寫原因。
- [ ] `git grep -nE "lodash-es|qrcode-reader|@vueuse/components|@pinia/testing|cuid2" -- 'apps/*/package.json' 'packages/*/package.json' 'apps/*/vite.config*.ts'` 沒有輸出。
- [ ] `pnpm install --frozen-lockfile </dev/null` 成功，代表 lockfile 與 `package.json` 一致。
- [ ] `pnpm check:single-test-runner` 通過。
- [ ] 三個 Vue app 建置成功。
- [ ] lockfile 的 diff 只有「移除」和其連帶的重新解析，沒有不相關套件的版本跳動。若有，在 PR 描述逐一說明。
- [ ] `pnpm-workspace.yaml` 沒有被改動。

---

## PR-3：`npx` 改 `pnpm exec`

### 為什麼

`npx <工具>` 在本機找不到該工具時會直接從 registry 下載並執行，繞過 lockfile。`pnpm exec` 只執行已安裝的版本，找不到就失敗。

### 範圍

掃描報告說 14 處，實際分三類：

**A. `package.json` scripts（8 處，必改）**

`db:generate`、`db:backup`、`db:test-migrations`、`setup:secrets`、`script`、`audit:qr-format`、`test:visual`、`test:visual:update`。

把 `npx <bin>` 換成 `pnpm exec <bin>`。`db:generate` 只改字串，不要執行它（見 `CLAUDE.md`，它的 snapshot 狀態是舊的）。

**B. `.github/workflows/update-visual-baselines.yml`（6 處，必改）**

第 63 到 67 行的 `npx vite preview` 和第 86 行的 `npx playwright test`。前五行有 `cd apps/<app> &&`，`pnpm exec` 在該目錄下會解析到該 app 的 `vite`，行為不變。

**C. 腳本裡以程式方式呼叫 `npx`（選改）**

- `scripts/audit-qr-format.ts:73`
- `scripts/backfill-restaurant-customers.ts:96`
- `scripts/backup-database.ts:67`
- `scripts/setup-secrets.ts:72`
- `scripts/test-migrations-v2.ts:68`
- `scripts/build-and-upload-bundle.sh:55,62,69`
- `scripts/migration/update-imports.js:182`

這類要小心 Windows：`execFileSync("npx", …)` 換成 `pnpm` 時，Windows 上的執行檔是 `pnpm.cmd`，現有程式已經有 `npx.cmd` 的平台判斷，要一併改成對應寫法。沒把握就只做 A 和 B，C 留到下一輪。

檔案開頭的 `#!/usr/bin/env npx tsx` 和註解裡的使用說明不用改。

### 驗收條件

- [ ] `git grep -n "npx " -- package.json .github/workflows` 沒有輸出。
- [ ] 每個被改到的工具都確認過能解析：`pnpm exec tsx --version`、`pnpm exec playwright --version`、`pnpm exec drizzle-kit --version`、在 `apps/customer-app` 下 `pnpm exec vite --version`。任何一個失敗，代表該工具原本就是靠 `npx` 臨時下載的，要補成 devDependency 或在 PR 描述說明。
- [ ] 至少實際跑過一個改到的 script 作為冒煙測試，建議 `pnpm test:visual`（有 `--pass-with-no-tests`）。
- [ ] 若做了 C 類，在 Windows 上實際執行過至少一支被改的腳本（可用唯讀或 dry-run 模式，例如 `backfill-restaurant-customers.ts --dry-run`）。

---

## PR-4（選做）：customer-app 的 dayjs 改原生

### 現況

`dayjs` 只有 `apps/customer-app/src/utils/format.ts` 在用。該檔原本匯出四個日期函式，但實際有呼叫端的只有兩個：

- `formatDateTime`：`TimelineItem.vue`、`OrderTrackingView.vue`
- `formatDate`：`ShopReviewsSection.vue`

`formatRelativeTime` 和 `formatTime` 沒有任何呼叫端。

> 修訂紀錄：本節初版誤以為相對時間（`fromNow()`）有在使用，要求用 `Intl.RelativeTimeFormat` 取代。稽核時發現它是死碼，改為直接刪除。以下是實際採用的做法。

實際用到的能力只有三種固定格式：`YYYY-MM-DD HH:mm`、`YYYY-MM-DD`、`HH:mm`。

### 行為差異

- 無效日期：dayjs 會回傳字串 `"Invalid Date"`，改為回傳空字串。
- 字串解析改用原生 `Date`，比 dayjs 嚴格。以空格分隔的 `"2026-01-02 12:00:00"` 在部分 Safari 會解析失敗而顯示空白；目前呼叫端傳入的是毫秒數字或 ISO 字串，不受影響。
- 只有日期的字串（`"2026-01-02"`）視為本地日曆日，不是 UTC 午夜。

### 修法

- 刪除 `formatRelativeTime` 和 `formatTime`。
- `formatDateTime`、`formatDate` 簽章維持不變，呼叫端不動。
- `formatDateTime` 的 `format` 參數型別收斂成上述三種字串的聯集，讓未支援的格式在編譯期就報錯。
- 固定格式用 `Date` 的本地時間 getter 加 `padStart`。不要用 `toISOString()`，那是 UTC，會讓台灣時間差八小時。
- 移除 `package.json` 的 `dayjs`，以及 `vite.config.ts` 和 `vite.config.optimized.ts` 裡的 `dayjs`。

### 驗收條件

- [ ] `git grep -n dayjs -- apps/customer-app ':!*.md'` 沒有輸出。
- [ ] `git grep -nE "\b(formatRelativeTime|formatTime)\b" -- apps/customer-app/src` 沒有輸出。
- [ ] `format.ts` 有對應測試，涵蓋：三種格式、輸入為 Unix 毫秒數字與 ISO 字串與 `Date`、`null` 與空字串回傳空字串、無效日期、跨日與個位數月日的補零。
- [ ] 測試設定 `TZ`，不依賴執行機器的時區。
- [ ] 呼叫端沒有改動，customer-app 的 typecheck 通過。
- [ ] `pnpm check:single-test-runner` 通過，customer-app 建置成功。
- [ ] PR 描述說明上述行為差異。

---

## PR-5（選做）：print-agent 的 dotenv 改原生

### 現況

`apps/print-agent/src/index.ts:8,14` 用 `dotenv` 的 `config()` 載入 `.env`，這是全 repo 唯一的使用處。Node 22.18 以上內建 `process.loadEnvFile()`。

### 行為差異，必須處理

`.env` 不存在時，`dotenv` 的 `config()` 不會拋錯；`process.loadEnvFile()` 會拋 `ENOENT`。print-agent 可以只靠系統環境變數啟動，所以必須接住這個錯誤，只忽略 `ENOENT`，其他錯誤照常拋出。

兩者相同的地方：都不會覆蓋已經存在的環境變數。

### 驗收條件

- [ ] `apps/print-agent/package.json` 不再有 `dotenv`，原始碼沒有 `dotenv` 的 import。
- [ ] 沒有 `.env` 檔時 print-agent 能正常啟動（至少走到設定驗證那一步）。
- [ ] 有 `.env` 檔時其中的值有被讀到。
- [ ] `.env` 存在但無法讀取時不會被靜默吞掉。
- [ ] `pnpm exec turbo run typecheck lint test --filter=./apps/print-agent` 全綠。

收益很小（少一個依賴），如果時間有限可以跳過。

---

## M-1：量測候位時間重算的查詢數

只量測，不改碼，不開 PR。

掃描報告推算「50 組候位至少 251 條 SQL」。資料量小時看不出問題，但 D1 每次查詢約 95ms 的往返成本，如果真的是逐筆查詢，50 組就是數十秒，會直接超過 API 的 P99 300ms 目標。

做法：

1. 找到候位時間重算的進入點，對本機 D1 建 50 組候位資料。
2. 實際計算一次重算執行了幾條查詢（包一層計數，或看 wrangler 的查詢紀錄）。
3. 把結果記到 `TODOS.md`：實際查詢數、觸發頻率（每次叫號都觸發，還是只在特定操作時）。

判斷標準：單次重算超過 10 條查詢，而且在叫號這類高頻操作上觸發，就列為 P1 另開工作；否則維持現狀。

---

## 第二輪工作（T-1 到 T-3）

第一輪的 PR-1 到 PR-5 與 M-1 已完成並通過稽核。以下三項是第一輪留下的後續工作。

| 編號 | 工作 | 分支從哪裡開 |
| --- | --- | --- |
| T-1 | 候位預估時間依排隊位置計算，並消除重複查詢 | `main` |
| T-2 | 列印工作生命週期的三個缺陷 | `fix/print-job-capacity`（同一個檔案） |
| T-3 | 腳本裡以程式方式呼叫的 `npx` | `chore/locked-cli-scripts`，或直接加在該分支上 |

### T-1：候位預估時間依位置計算

位置：`packages/database/src/services/WaitingListService.ts` 的 `recalculateWaitTimes`（約第 1401 行）與 `estimateWaitTime`（約第 1073 行）。

#### 兩個問題，一次解決

1. **查詢數**：M-1 量到 50 組候位一次重算執行 252 條 SQL。來源是每一組都呼叫一次 `estimateWaitTime`（4 條讀取）再加 1 條 UPDATE。
2. **算法缺陷**：重算時的「前方人數」是所有等待中、桌型相容的組別，包含自己和排在後面的人。結果是同人數的組別不論排第幾，預估時間都相同；而且隊伍越長，排第一的人顯示的時間也跟著變長。

#### 規則

「桌型相容」沿用現有定義：容量在「人數」到「人數加 2」之間的桌位；相容的候位組別是 `party_size <= 我的人數 + 2` 的組別。

| 情境 | 前方人數 |
| --- | --- |
| 新加入的人詢問預估時間 | 所有等待中、桌型相容的組別（維持現況） |
| 重算已在隊伍中的組別 | 只算候位號碼比我小、桌型相容的組別 |

其餘公式不動：平均翻桌時間、尖峰與離峰係數、有空桌且前方沒人時為 5 分鐘、否則最少 10 分鐘、桌位即將釋出時的扣減。

不要做成全隊強制遞增。不同桌型的組別互不競爭，強制遞增會高估小桌的等待時間。

#### 修法

- 把預估計算抽成一個不碰資料庫的純函式，輸入是：我的人數、前方相容組數、桌位資料、平均翻桌時間、現在時間。
- `estimateWaitTime`（新加入者詢價）與 `recalculateWaitTimes` 都呼叫這個函式，兩邊不能各算各的。
- 重算流程改成：一次讀出當天等待中的組別、一次讀出桌位、一次讀出平均翻桌時間，在記憶體算出每一組的預估值，再用一次批次寫回。
- 依專案規範使用 Drizzle 的寫法，不新增原始 SQL 字串。
- 確認顧客端顯示的是資料庫裡存的 `estimated_wait_minutes`，還是每次即時呼叫估算。若是即時呼叫，該路徑也要帶入位置，否則畫面上仍是舊算法。結論寫進 PR 描述。

#### 驗收條件

- [ ] 沿用 M-1 的量測方式，50 組（人數 2 到 5）一次重算不超過 6 條查詢。量測結果寫進 PR 描述。
- [ ] 同桌型的組別，預估時間依候位號碼不遞減。
- [ ] 排第一且有空桌時為 5 分鐘。
- [ ] 不同桌型互不影響：前面加一桌 8 人，不會讓後面 2 人桌的預估變長。
- [ ] 隊伍後方有人加入時，前方組別的預估不變。
- [ ] 新加入者拿到的預估，等於他加入後立刻重算得到的值。
- [ ] 重算失敗仍不會讓入座、取消、逾期這三個操作失敗。
- [ ] 純函式有獨立的單元測試，不需要資料庫；重算流程另有一個使用真實 D1 的測試。
- [ ] 測試固定現在時間，尖峰與離峰係數不會讓測試依執行時段而變。
- [ ] 顧客端的資料來源已確認並寫在 PR 描述。
- [ ] PR 描述說明顧客會看到的變化：排在前面的組別顯示的等待時間會變短。

第一輪曾考慮「每個人數只估算一次」的做法，驗收條件是結果與修改前相同。那個做法保留了算法缺陷，已被本節取代。

### T-2：列印工作生命週期

位置：`packages/queue-core/src/print/services/PrintJobManager.ts`，測試加在同目錄既有的 `PrintJobManager.test.ts`。

#### 三個缺陷與修法

| 缺陷 | 修法 |
| --- | --- |
| `retryJob()` 永遠回傳 `false`：工作用完重試次數才會變成 `failed`，它卻要求還有剩餘次數 | 手動重試給失敗的工作一次新的嘗試機會，重新進入佇列 |
| `handleJobError` 排的重試 `setTimeout` 在 `shutdown()` 時沒有清掉 | 記住計時器，`shutdown()` 時全部清除 |
| `pauseDeviceJobs()` 把執行中的工作標成 `paused`，但 `processJob` 仍在跑，跑完直接蓋成 `completed` | 已送進印表機的工作不標成 `paused`，讓它印完；暫停只擋還沒開始的工作 |

暫停的語意選「讓它印完」，是因為已送出的資料收不回來，標成 `paused` 只會讓狀態與實際情況不符。

#### 驗收條件

- [ ] 失敗的工作呼叫 `retryJob()` 回傳 `true`，狀態回到 `pending`，之後會被再次執行。
- [ ] 手動重試後再次失敗，工作回到 `failed`，不會無限重試。
- [ ] 對非 `failed` 的工作呼叫 `retryJob()` 仍回傳 `false`。
- [ ] `shutdown()` 之後推進假計時器，沒有任何工作被改回 `pending`，也沒有殘留的計時器。
- [ ] 暫停裝置時，執行中的工作狀態維持 `printing`，完成後為 `completed`；同裝置尚未開始的工作不會被執行，直到恢復。
- [ ] 恢復裝置後，被擋住的工作正常執行。
- [ ] PR-1 的五項容量測試仍全數通過。第三項「counts printing and paused jobs」目前依賴「執行中的工作被標成 `paused`」，語意改變後需要調整；調整後仍須證明暫停期間的工作佔用容量。
- [ ] `pnpm exec turbo run typecheck lint test --filter=./packages/queue-core --filter=./apps/print-agent` 全綠。
- [ ] 沒有新增設定欄位；`packages/shared-types` 若有改動，PR 描述說明原因。

不在範圍內：`getQueueStatistics().completed` 改成累計值。要先確認有沒有畫面把它當累計數顯示。

### T-3：腳本裡以程式方式呼叫的 `npx`

第一輪 PR-3 的 C 類。

#### 範圍

- `scripts/audit-qr-format.ts`
- `scripts/backfill-restaurant-customers.ts`
- `scripts/backup-database.ts`
- `scripts/setup-secrets.ts`
- `scripts/test-migrations-v2.ts`
- `scripts/build-and-upload-bundle.sh`
- `scripts/migration/update-imports.js`

檔案開頭的 `#!/usr/bin/env npx tsx` 與註解、使用說明裡的 `npx` 不用改。

#### 注意事項

- Windows 上的執行檔是 `pnpm.cmd`。現有程式對 `npx.cmd` 有平台判斷的地方，要改成對應寫法。
- `setup-secrets.ts` 目前是「先試 `wrangler`，失敗再退回 `npx`」。改完後退回的對象是 `pnpm exec`，找不到時要失敗，不能再有任何會臨時下載工具的路徑。
- 這些腳本有幾支會連正式環境（備份、設定 secrets、`--remote`）。驗證時只用本機、dry-run 或唯讀模式，不要對正式環境執行。

#### 驗收條件

- [ ] `git grep -nE "[\"']npx(\.cmd)?[\"']" -- scripts` 沒有輸出。
- [ ] `git grep -nE "^\s*npx " -- scripts` 沒有輸出。
- [ ] 在 Windows 上實際執行過 `scripts/backfill-restaurant-customers.ts --dry-run`（本機 D1），輸出貼在 PR 描述。
- [ ] `scripts/audit-qr-format.ts` 對本機 D1 執行成功。
- [ ] `bash -n scripts/build-and-upload-bundle.sh` 通過。
- [ ] 沒有對正式環境執行任何腳本。
- [ ] diff 只有呼叫方式的改動，腳本的其他行為不變。

---

## 稽核方式

實作完成後請提供每個 PR 的分支名稱或 PR 編號。稽核會做以下事情：

1. 逐項核對該節的驗收條件，並重新執行其中的指令，不採信自述結果。
2. 讀完整 diff，檢查有沒有超出本文件範圍的改動。
3. PR-1：把修正暫時還原，確認回歸測試會失敗。
4. PR-2、PR-4、PR-5：檢查 lockfile diff，確認沒有夾帶不相關的版本變動，並重跑 `pnpm check:single-test-runner`。
5. 確認「不要動的東西」沒有被動到。
6. 確認 commit 訊息與 PR 描述沒有 AI 署名。

偏離本文件的地方不一定是錯，但請在 PR 描述寫明偏離了什麼、為什麼。
