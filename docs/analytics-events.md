# 靈元院 GA4 事件分類（SEO／GEO P0-5）

> 本文件放在 `docs/`，部署時會被排除，不會出現在正式網站。
> GA4 評估 ID：`G-D5XXE93FHC`（`analytics-config.js`）。未設定 GTM 時，`analytics.js` 會以 `gtag("event")` 直接送出事件。

## 修正前的問題
直接安裝 GA4（gtag.js、未使用 GTM）時，`dataLayer.push({ event: "..." })` 不會送到 GA4。
2026-11-29 在正式站實測：`view_books_page`、`click_books_buy` 只進了 dataLayer，GA4 只收到 `page_view` 和 `user_engagement`。
P0-5 修正後，同一批事件會同時推入 dataLayer，並送到 GA4。使用 GTM 時維持只推 dataLayer，避免重複計算。

## 三層事件
| 層級 | 事件名稱 | 意義 | 觸發方式 | 主要參數 |
|---|---|---|---|---|
| 第一層：一般互動 | `social_click` | 點擊社群或影音平台（FB、IG、YouTube、Telegram、Spotify、Apple Podcasts、LINE、Threads、X） | 自動判斷連結網域 | `social_platform`、`link_text`、`link_url`、`button_location` |
| 第一層 | `contact_click` | 點擊 email 或電話連結（不送出地址或號碼） | 自動判斷 `mailto:`、`tel:` | `contact_method`、`link_text`、`button_location` |
| 第一層 | 既有事件 | `click_books_com_tw`、`click_books_buy`、`view_books_page`、`click_course`、`click_membership`、`click_event_registration`、`click_external_link`、`member_login`、`view_article_detail`、`article_read_complete` | 名稱與規則不變 | 同原本 |
| 第二層：合作洽詢意圖 | `collaboration_inquiry_intent` | 表示想洽詢合作的點擊（尚未代表真正送出洽詢） | 見下方規則 | `collab_category`、`contact_method`、`link_text`、`link_url`、`button_location` |
| 第三層：實際合作成果 | `collaboration_outcome`（規劃） | 回覆、會議、簽約、上線等實際成果 | 網站無法自動得知，須由人工或後端記錄（見下方） | `collab_category`、`outcome_stage`、`source` |

### 第二層觸發規則
符合任一條件就送出 `collaboration_inquiry_intent`：
1. 連結或其外層元素標示 `data-analytics-intent="collaboration"`；
2. 連到站內 `/collaboration/` 頁面（P0-7 建立）；
3. `mailto:` 連結的主旨（`subject`）含「合作」。

合作類別用 `data-collab-category` 標示；沒有標示時為 `general`。P0-7 的合作頁應在每個類別的洽詢按鈕加上：

```html
<a href="…" data-analytics-intent="collaboration" data-collab-category="podcast_video">洽詢合作</a>
```

| `collab_category` | 類別（每一類都需經靈元院個別審核，不代表無條件接受） |
|---|---|
| `media_interview` | 電視、廣播及網路媒體採訪 |
| `podcast_video` | Podcast 與影音節目合作 |
| `publishing` | 出版及著作推廣 |
| `brand_collab` | 品牌聯名與異業合作 |
| `aesthetics_goods` | 靈性美學與生活選物 |
| `wellness_brand` | 健康養生與身心養護品牌 |
| `lecture_education` | 專業講座及教育課程 |
| `culture_arts` | 宗教文化與藝術交流 |
| `general` | 未分類 |

### 第三層：實際合作成果（不在前端自動送出）
實際成果發生在網站之外，例如 email 往來、會議、簽約，前端無法正確判斷，所以不在網站程式中偽造這個事件。可以選擇的做法：
- **A. 人工記錄（建議先採用）**：用試算表記錄每一筆合作（日期、類別、階段 `replied`／`meeting`／`agreed`／`published`、來源），每月和 GA4 的第二層事件數對照，計算轉換率。
- **B. GA4 資料匯入**：把成果整理成 CSV，用 GA4「資料匯入」上傳。
- **C. Measurement Protocol**：需要在 GA4 建立 API secret。API secret 屬於機密，**不得寫入 repo 或 GitHub Actions 紀錄**；這個做法要等你另外核准。

## 隱私處理
- 頁面網址（`page_location`、`page_path`）與 `link_url` 中，`token`、`email`、`code`、`key` 等查詢參數一律改成 `redacted`。例如活動專屬連結的 token 不會送進 GA4。
- `mailto:`、`tel:` 只送出聯絡方式類型，不送出 email 地址或電話號碼。
- 會員識別沿用 `article-insights.js` 既有規則：只送 Firebase UID 與會員層級，不送 Gmail、姓名、電話。

## GA4 後台待辦（需要擁有者在 GA4 介面操作）
1. 「管理 → 自訂定義」新增事件範圍的自訂維度：`collab_category`、`contact_method`、`social_platform`、`button_location`、`link_text`。
2. 「管理 → 事件」把 `collaboration_inquiry_intent` 標記為**重要事件（key event）**。
3. 視需要把 `click_books_buy`、`click_event_registration` 也標為重要事件。

## 搜尋平台驗證（待補外部資料）
以下都需要擁有者先在平台上取得驗證資料。網站程式**不得**放入任何虛構的驗證碼：
- Google Search Console：網域資源的 DNS TXT 紀錄（建議），或網址前置字元資源的 `google-site-verification` meta 標記。
- Bing Webmaster Tools：可以直接從 Google Search Console 匯入；或使用 `msvalidate.01` meta 標記、DNS 紀錄。
- 驗證完成後，提交 `https://lyyuan.tw/sitemap.xml`（P0-4）。
