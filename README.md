# Podcast 闖關島

聽英文 Podcast、答原創小題目、收集單字的闖關遊戲。網頁版可以直接用，也可以安裝成 App（PWA），離線也能練。

**網址：** https://erwin50331.github.io/en-podcast-island/

## 有什麼

- 19 個英／美／澳／加口音的 Podcast，500 多集附原創題組（只考英文用法，不放逐字稿）
- 挑戰關卡、挖掘地圖、夢幻島、等級與徽章、單字本、統計
- 許願池：推薦想練的 Podcast（Formspree 代收）
- 紀錄只存在自己的裝置，可以在「回味 → 備份紀錄」匯出／匯入
- 不呼叫任何 AI；封面圖由 Spotify 官方 oEmbed 載入，repo 不放圖檔

## 檔案

| 路徑 | 說明 |
| --- | --- |
| `index.html` | 整個 App（單一檔案） |
| `manifest.webmanifest`、`icons/` | PWA 設定與圖示 |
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
