# Podcast 闖關島

聽英文 Podcast、答 AI 出的小題目、收集單字的闖關遊戲。網頁版可以直接用，也可以安裝成 App（PWA），離線也能練。

**網址：** https://erwin50331.github.io/en-podcast-island/

## 有什麼

- 19 個英／美／澳／加口音的 Podcast，500 多集附專屬題組（只考英文用法，不放逐字稿）
- 挑戰關卡、挖掘地圖、夢幻島、等級與徽章、單字本、統計
- 許願池：推薦想練的 Podcast（Formspree 代收）
- 紀錄只存在自己的裝置，可以在「回味 → 備份紀錄」匯出／匯入
- 封面圖由 Spotify 官方 oEmbed 載入，repo 不放圖檔

## 題目是怎麼來的

題目是用 AI 產生的：AI 依每一集的內容出題，只考英文單字、片語和用法，不放逐字稿，也不照抄節目內容。題組整理好之後放在 `data/packs.json`，網站本身玩的時候不會即時呼叫 AI。

AI 偶爾會出錯或出得不夠精準。遇到怪怪的題目，可以在答題後按「這題有問題？回報」或「上訴」。

## 安裝教學

Podcast 闖關島是「可以安裝的網頁」（PWA）。安裝後會出現在主畫面或桌面，點開是全螢幕，就像一般 App；不用經過 App Store，也不會出現「未知來源」之類的警告。App 裡的「安裝 App」頁也有同樣的教學。

### Android 手機（Chrome）

1. 用 **Chrome** 打開 https://erwin50331.github.io/en-podcast-island/
2. 畫面下方通常會跳出「**安裝應用程式**」，按「安裝」就好。
3. 沒跳出來的話：點右上角「⋮」選單 →「**安裝應用程式**」或「**加到主畫面**」→「安裝」。
4. 主畫面會多一隻戴耳機的小狗圖示，點它就能開始玩。

> Samsung 網際網路：點右下角「≡」選單 →「**新增頁面至**」→「**主畫面**」。

### iPhone / iPad（Safari）

1. 用 **Safari** 打開 https://erwin50331.github.io/en-podcast-island/
2. 點畫面下方的「**分享**」按鈕（方框加向上箭頭）。
3. 往下找「**加入主畫面**」。沒看到的話，點「更多」或拉到清單最下面。
4. 名稱可以不改，按右上角「**加入**」。
5. 回到主畫面，點小狗圖示就會用全螢幕打開。

> iOS 16.4 以後，Chrome、Edge 的「分享 → 加入主畫面」也可以。
>
> **注意：** iPhone 上「從主畫面打開的 App」和「Safari 裡的網頁」紀錄是分開存的。如果你先在 Safari 玩過，請先到「回味 → 備份紀錄」匯出，再到主畫面的 App 裡匯入。

### 電腦（Windows / Mac / Chromebook）

**Chrome 或 Edge（推薦）**

1. 打開 https://erwin50331.github.io/en-podcast-island/
2. 網址列右邊會出現「**安裝**」小圖示（螢幕加向下箭頭），點它 →「安裝」。
3. 沒看到的話：
   - Chrome：右上角「⋮」→「**投放、儲存及分享**」→「**安裝頁面…**」。
   - Edge：右上角「…」→「**應用程式**」→「**將此網站安裝為應用程式**」。
4. 安裝後會出現在開始功能表／應用程式資料夾，也可以釘選到工作列或 Dock。

**Mac 的 Safari（macOS Sonoma 以後）**

1. 用 Safari 打開網址。
2. 上方選單「**檔案**」→「**加入 Dock**」→「加入」。

> Firefox 目前不支援安裝網頁 App，請改用 Chrome、Edge 或 Safari。

### 電腦版安裝檔（準備中）

之後會另外提供 Windows（`.exe` / `.msi`）和 Mac（`.dmg`）安裝檔。因為還沒有付費的開發者簽章，第一次打開時系統會跳出警告，這是正常的：

- **Windows**：出現「Windows 已保護您的電腦」（SmartScreen）時，點「**其他資訊**」→「**仍要執行**」。
- **Mac**：出現「無法打開，因為無法驗證開發者」時，先按「完成」，然後到「**系統設定 → 隱私權與安全性**」，往下找到這個 App，按「**強制打開**」（或「仍要打開」），輸入密碼確認。只需要做一次。

只想用的話，上面的網頁安裝版就已經是完整功能。

### 更新與移除

- **更新**：不用做任何事。每次打開時，有網路就會自動拿到最新版和新題組。
- **移除**：跟一般 App 一樣。手機長按圖示 →「移除」；電腦在 App 視窗右上角選單 →「解除安裝」。移除前記得先「備份紀錄」，紀錄只存在這台裝置。
- **換手機或電腦**：舊裝置「回味 → 備份紀錄 → 下載備份」，新裝置同一頁「匯入備份」。

## 常見問題

### Windows 的 Firefox 顏色看起來偏亮、偏鮮豔？

這不是網站的問題，是 Windows 版 Firefox 預設不幫網頁顏色做「色彩管理」，在廣色域螢幕上所有網站的顏色都會被拉得更飽和。Chrome、Edge、Safari（Mac／iPhone）都會自動校正，看到的才是原本設計的顏色。

想讓 Firefox 顏色正確（所有網站都會一起變正確）：

1. 在網址列輸入 `about:config`，按「接受風險並繼續」
2. 搜尋 `gfx.color_management.mode`，把值從 `2` 改成 `1`
3. 關掉 Firefox 再重新打開

## 之後上架 Google Play（準備事項）

目標是把這個網頁版用 Trusted Web Activity（TWA，例如 Bubblewrap 或 PWABuilder）包成 Android App。現在的設定已經照這個規格準備好：

- `manifest.webmanifest` 有固定的 `id`、`start_url`、`scope`、中文名稱和短名稱、主題色，以及 192／512 的一般圖示和 maskable 圖示（Android 圓形、方形圖示都不會被切到）。
- `screenshots/` 有手機直式和電腦橫式截圖，Chrome 的安裝視窗和之後的商店頁都可以用。
- Service worker 支援離線，TWA 的品質檢查會用到。

上架前還要做的事：

1. **網址驗證（Digital Asset Links）**：Google 要求 `/.well-known/assetlinks.json` 放在網域的**根目錄**。現在網址是 `erwin50331.github.io/en-podcast-island/`，所以要另外建一個 `erwin50331/erwin50331.github.io` repo 放這個檔案，或改用自己的網域。檔案內容要等產生 App 簽章後才知道。
2. Google Play 開發者帳號（一次性 25 美元）和實名驗證。
3. 新的個人帳號要先做封閉測試：至少 12 人安裝、連續 14 天，之後才能申請正式上架。大約預留 3 週。
4. 商店頁需要：512×512 圖示（`icons/icon-512.png`）、1024×500 主視覺圖、至少 2 張手機截圖、隱私權政策網址。

## 檔案

| 路徑 | 說明 |
| --- | --- |
| `index.html` | 整個 App（單一檔案） |
| `manifest.webmanifest`、`icons/`、`screenshots/` | PWA 設定、圖示、安裝視窗截圖 |
| `sw.js` | Service worker：頁面和題組走 network-first（上線就拿新版），其他檔案 cache-first，離線時用快取 |
| `data/packs.json` | 題組資料 |
| `scripts/build_packs.py` | 把匯出的題組轉成 `data/packs.json` |

## 更新題組

1. 把題組匯出成一個資料夾，每集一個 `<集數 id>.json`。
2. 執行 `python3 scripts/build_packs.py <資料夾> data/packs.json`。只有 `original: true` 的題組會被收錄，非官方來源的逐字稿連結會被拿掉。
3. Commit 並 push 到 `main`。已安裝的人下次打開 App 就會自動拿到新題組，並看到「新題組到貨」提示。

## 本機預覽

```bash
python3 -m http.server 8000
# 打開 http://localhost:8000/
```
