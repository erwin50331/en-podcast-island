# 每日蓋島提醒（Cloudflare Worker）

- `worker.js`：API（`/key`、`/sub`、`/off`、`/test`）＋每 15 分鐘的排程，發 Web Push。不用套件。
- `schema.sql`：D1 資料表 `subs`（已在 Cloudflare D1 `podcast-island-push` 建好）。VAPID 金鑰第一次用到時自動產生，存在 `meta` 表。
- 部署：Cloudflare Workers Builds 連這個 repo，根目錄 `/push`，推到正式分支就自動部署。
- 網站呼叫方式：Pages 專案 `podcast-island` 的服務綁定 `PUSH` → 這個 Worker，網站打 `/api/push/*`（`functions/api/push/[[path]].js` 轉送）。
- 規則：預設關閉；一天最多一則（同一個 Google 帳號的多台裝置合計）；當天打卡或請假不發；30 天沒打開 App 自動刪除訂閱。

## 匿名使用統計（同一個 Worker）

- `/api/stat/ping`：網站每台裝置一天回報一次（隨機代碼、是不是從 App 開、平台大類、打卡與測驗次數）。只記正式網址來的，預覽網址不計。
- `/api/stat/dash`：儀表板 `stats.html` 用。要帶 Firebase 登入憑證，信箱要等於 Worker 密鑰 `ADMIN_EMAIL`（Cloudflare 後台 → Worker → Settings → Variables and Secrets，類型選 Secret；不要寫進 repo）。
- 資料表 `st_dev`（每台裝置一列）、`st_day`（每天每台一列，保留 400 天），第一次用到時自動建立。
