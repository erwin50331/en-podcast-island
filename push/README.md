# 每日蓋島提醒（Cloudflare Worker）

- `worker.js`：API（`/key`、`/sub`、`/off`、`/test`）＋每 15 分鐘的排程，發 Web Push。不用套件。
- `schema.sql`：D1 資料表 `subs`（已在 Cloudflare D1 `podcast-island-push` 建好）。VAPID 金鑰第一次用到時自動產生，存在 `meta` 表。
- 部署：Cloudflare Workers Builds 連這個 repo，根目錄 `/push`，推到正式分支就自動部署。
- 網站呼叫方式：Pages 專案 `podcast-island` 的服務綁定 `PUSH` → 這個 Worker，網站打 `/api/push/*`（`functions/api/push/[[path]].js` 轉送）。
- 規則：預設關閉；一天最多一則（同一個 Google 帳號的多台裝置合計）；當天打卡或請假不發；30 天沒打開 App 自動刪除訂閱。
