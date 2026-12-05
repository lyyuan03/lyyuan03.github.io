# 靈元院 GA4 合作洽詢與社群／聯絡事件

> 本文件放在 `docs/`，部署時會被排除，不會出現在正式網站。
> 本檔是把 #588 的合作洽詢事件移植到 #593 的追蹤架構上。送出方式、網址過濾與「不傳送 Firebase UID」都以 #593 為準。
> GA4 評估 ID：`G-D5XXE93FHC`（`analytics-config.js`）。網站直接安裝 gtag.js，未使用 GTM；`analytics.js` 以 `gtag("event")` 送出事件。

## 與 #593 的關係
- 送出方式沿用 #593：未使用 GTM 時呼叫 `gtag("event")`；若改用 GTM 容器則只推 dataLayer，避免重複計算。
- 網址參數採 #593 的白名單：只保留 `id`、`category` 與 `utm_*`，`token`、`email` 等其他查詢參數不會送進 GA4。`mailto:`、`tel:` 的 `link_url` 只會是 `mailto` 或 `tel`，不帶出地址或號碼。
- 個資欄位（Email、電話、姓名、`user_id`、`uid`、`member_id` 等）不會送出；文字中的 Email 與電話會被遮蔽。**不傳送 Firebase UID。**
- 每次點擊最多一個事件。下列較特定的 #593 事件優先於一般社群點擊：`click_books_com_tw`、`click_books_buy`、`lamp_cta_click`、`member_video_open`、`article_select`、`click_course`、`click_membership`、`click_event_registration`。
- 合作洽詢意圖優先於 `contact_click`、`social_click` 與其他一般點擊。

## 本 PR 新增的事件
| 層級 | 事件名稱 | 意義 | 觸發方式 | 主要參數 |
|---|---|---|---|---|
| 第一層：一般互動 | `social_click` | 點擊社群或影音平台（FB、IG、YouTube、Telegram、Spotify、Apple Podcasts、LINE、Threads、X） | 自動判斷連結網域（會員影片區的 YouTube 仍送 `member_video_open`） | `social_platform`、`link_text`、`link_url`、`button_location` |
| 第一層 | `contact_click` | 點擊 email 或電話連結（不送出地址或號碼） | 自動判斷 `mailto:`、`tel:`（主旨含「合作」的 email 改送第二層） | `contact_method`、`link_text`、`button_location` |
| 第二層：合作洽詢意圖 | `collaboration_inquiry_intent` | 表示想洽詢合作的點擊（尚未代表真正送出洽詢） | 見下方規則 | `collab_category`、`contact_method`、`link_text`、`link_url`、`button_location` |
| 第三層：實際合作成果 | `collaboration_outcome`（規劃） | 回覆、會議、簽約、上線等實際成果 | 網站無法自動得知，不在前端送出（見下方） | `collab_category`、`outcome_stage`、`source` |

#593 既有事件（例如 `click_books_com_tw`、`lamp_signup_success`、`login`、`home_click`）名稱與規則不變。

### 第二層觸發規則
符合任一條件就送出 `collaboration_inquiry_intent`：
1. 連結或其外層元素標示 `data-analytics-intent="collaboration"`；
2. 連到站內 `/collaboration/` 或 `/collaboration.html` 頁面；
3. `mailto:` 連結的主旨（`subject`）含「合作」。

合作類別用 `data-collab-category` 標示；沒有標示、或不是下列八個代碼時為 `general`。每一類都需經靈元院個別審核，不代表無條件接受。合作頁的洽詢按鈕建議這樣寫：

```html
<a href="…" data-analytics-intent="collaboration" data-collab-category="podcast_video">洽詢合作</a>
```

| `collab_category` | 類別 |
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

`contact_method`：`mailto:` 為 `email`；連到合作頁為 `collaboration_page`；站外連結為 `external`；其他站內連結為 `internal`。

### 第三層：實際合作成果（不在前端自動送出）
實際成果發生在網站之外，例如 email 往來、會議、簽約，前端無法正確判斷，所以不在網站程式中偽造這個事件。可以選擇的做法：
- **A. 人工記錄（建議先採用）**：用試算表記錄每一筆合作（日期、類別、階段 `replied`／`meeting`／`agreed`／`published`、來源），每月和 GA4 的第二層事件數對照，計算轉換率。
- **B. GA4 資料匯入**：把成果整理成 CSV，用 GA4「資料匯入」上傳。
- **C. Measurement Protocol**：需要在 GA4 建立 API secret。API secret 屬於機密，**不得寫入 repo 或 GitHub Actions 紀錄**；這個做法要等你另外核准。

## GA4 後台待辦（需要擁有者在 GA4 介面操作）
1. 「管理 → 自訂定義」新增事件範圍的自訂維度：`collab_category`、`contact_method`、`social_platform`、`button_location`、`link_text`（若 #593 已建立同名維度則不必重複）。
2. 「管理 → 事件」把 `collaboration_inquiry_intent` 標記為**重要事件（key event）**。

## 回復方式
- 合併前：關閉本 PR。
- 合併後：在本 PR 頁面按「Revert」建立回復 PR，經審核合併後即可拿掉這三個事件；#593 的其他追蹤維持不變。GA4 已收到的事件仍會保留在 GA4 中。
