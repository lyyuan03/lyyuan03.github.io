# 靈元院・修習學院

## 新增或修改課程
1. 編輯 `academy/courses.json`。
2. `node scripts/build-academy.mjs`
3. 新增課程時，把新頁面加進 `scripts/sync-course-rhythm.mjs` 清單。
4. `node --test scripts/tests/academy.test.mjs`

不要手改 `academy/*.html`。全站頁尾、course-rhythm.css、課程頁導覽有變動時，重跑步驟 2。

## 欄位（沒填的區塊不顯示）
必填：`slug`（小寫英數與連字號）、`name`、`summary`、`status`、`order`、`cover{src,alt,width,height}`。
選填：`intro[]`、`teacher`（`"osel"` 取用共用督導資料，或 `{name,image,bio[]}`）、`audience[]`、`prerequisites[]`、`goals[]`、`chapters[{title,lessons[]}]`、`format`、`hours`、`preview{title,url}`、`materials[]`（只填名稱）、`price`、`accessPeriod`、`notices[]`、`faq[{q,a}]`、`related[slug]`、`visible`。
`cover.placeholder: true` 會在圖上標示「暫用圖片」。

本資料檔是公開的，不得放入付費內容、私人影片網址或講義下載網址。

## 線上課程頁
`courses.json` 的 `online` 區段產生 `academy/online.html`，學院首頁的入口用 `online.entry`（與 `featured` 分開）。舊 `/courses/` 原頁保留。

- `featured` 與 `groups[].courses[]` 欄位相同：`id`、`name`、`anchor`、`cover`、`question`、`desc`、`who`、`facts[]`、`label`（展開鈕文字）、`chapters[{title,lessons[],nth,official}]`（`nth` 如「第一堂」；`official` 為正式課綱名稱，選填）。
- 綠界課程另填 `formName`（照綠界品名原字）、`price`、`access`、`url`。官網課名用「奧祕」，綠界品名保留「奧秘」。
- `tag` 為課名上方的用途標示（例：07 的「會員前行課程」）；`note` 可填單一字串或陣列。
- 暫不開放報名的課程填 `closed`，不得填 `url`，產生器會擋下。
- 封面放 `assets/academy/online/`，1600 × 900 WebP，圖上已有課名，不再疊字、不翻轉。

## 版型與技術
編輯式不對稱格線、米紙底配夜綠首屏；CSS Grid、Flexbox、Custom Properties、clamp()、minmax()、aspect-ratio、Container Queries、邏輯屬性、transition／keyframes、IntersectionObserver、prefers-reduced-motion。未引入任何套件（不用 Motion、GSAP）。

## 設計參考（2026-12-30 查閱）
只參考版面原則，未取用原始碼、素材或提示詞。

| 區塊 | 參考 | 採用原則 | 適合理由 | 手機版 |
|---|---|---|---|---|
| 首屏 | https://motionsites.ai/design/book-archive 、 https://motionsites.ai/ | 深底讓主體浮出、大標與大圖分區、動態只用於進場 | 出版、書目的氣質；不採 3D 與視訊背景 | 標題、介紹、按鈕、圖片依序直排 |
| 導覽 | https://www.navbar.gallery/navbar/orchid | 桌面與手機各自配置 | 沿用官網導覽，只加一個入口，不做大型選單 | 八個項目同列，字級隨寬度調整 |
| 課程入口 | https://www.cta.gallery/cta/hello-world-studio （CTA Gallery 多為電子報與行銷入口，參考價值有限） | 單一主按鈕，次要行動用文字連結 | 本階段只提供介紹 | 主按鈕滿版 |
| 圖文理念 | https://unsection.com/section/samuel-snider-studio-story-feature-section | 文字窄欄配大圖、大量細線 | 像刊物內頁 | 標題、圖、引文直排 |
| 常見問題 | https://unsection.com/section/animos-support-questions-faq-section | 手風琴問答 | 改用原生 details 與細分隔線，不做卡片 | 單欄 |
| 學院入口列 | https://www.footer.design/styles/grid | 大字與格線入口 | 有刊物版權頁的感覺；全站頁尾維持原樣 | 欄數自動收合 |

## Hallmark、Unslop
未安裝、未執行任何外部工具。儲存庫內找不到獨立的安全審查紀錄，只有 `site-atelier.css` 檔頭的授權註記。本頁僅手動套用原則：
Hallmark（MIT，https://github.com/Nutlope/hallmark ）；Unslop by Damir Sokolovsky (@heydamir)，CC BY 4.0，https://github.com/heydamir/unslop （原則改寫應用）。

## 後台整合（尚未實作）
建議 Firestore `academyCourses/{slug}` 存公開欄位（同上），於 `admin.html` 增加編輯分頁；部署時比照 `scripts/build-shorts.mjs` 讀取已發布資料產生靜態頁。影片、講義、觀看權限放另一組受保護集合與 Storage，沿用既有會員資格判定。Firestore 規則屬受保護核心，需另開 PR 並經同意。

## 上線前
只有 `academy/online.html` 開放搜尋收錄（2027-01-02），標題、摘要、分享圖填在 `online.seo`，結構化資料由產生器依課程資料輸出。學院首頁與建構中的課程頁維持 `noindex`；日後要開放時，在 `page()` 傳入 `index: true`，並把網址加進 `scripts/build-shorts.mjs` 的 `PAGES`。
