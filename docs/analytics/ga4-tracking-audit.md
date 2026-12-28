# 靈元院官網 GA4 追蹤稽核與事件規格（2026-12-02）

本文件隨草稿 PR #593 提交，供宇色老師核定。尚未合併、尚未部署；GA4、Search Console 的設定都**沒有修改**。

## 一、稽核結果

### 現況（正式環境，以已登入的瀏覽器唯讀查看）

| 項目 | 結果 |
|---|---|
| 安裝方式 | 直接安裝 Google tag（gtag.js），評估 ID `G-D5XXE93FHC`；**沒有 GTM 容器** |
| GA4 資源 | 帳戶「Default Account for Firebase」→ 資源 `lyyuan03-membership`（p546095269）→ 網站串流「Lyyuan Website」（15283053155） |
| 使用者同意設定 | 網站沒有設定同意模式（consent），也沒有 Cookie 橫幅 |
| 加強型評估 | **關閉**，只收集網頁瀏覽（捲動、外連、影片、表單、站內搜尋都沒有收集） |
| 串流網址 | 空白 |
| 過去 28 天收到的事件 | page_view、session_start、first_visit、user_engagement（自動）；article_view、article_read_progress、paid_article_unlock（article-insights.js，以 gtag 送出） |
| 從未收到的事件 | click_books_com_tw、click_books_buy、view_books_page、click_course、click_membership、click_event_registration、click_external_link、member_login、view_article_detail、article_read_complete（都經 lyyuanTrack 送出） |
| 自訂維度 | 0 個（因此 article_id、read_threshold 等參數目前在報表中看不到） |
| 關鍵事件 | 只有預設的 purchase（沒有資料） |
| 事件資料保留 | **2 個月**（使用者資料 14 個月） |
| Search Console 連結 | 沒有；官方帳戶與個人帳戶的 Search Console 都沒有 lyyuan.tw 資源 |
| 過去 7 天流量（首頁卡片） | Direct 172、Referral 58、Organic Social 41、Organic Search 14 個工作階段；reurl.cc 58 個工作階段；「文章後台」40 次瀏覽也被計入 |

### lyyuanTrack 沒有送出的根本原因

| 可能原因 | 判斷 | 證據 |
|---|---|---|
| 測試環境限制 | **排除** | 同一個 CI 環境中，以 gtag 送出的對照事件有產生 collect 請求，lyyuanTrack 事件沒有 |
| GTM 設定錯誤 | **不適用** | 網站沒有安裝 GTM（`gtmId` 為空，正式網站只載入 gtag.js） |
| 正式環境設定問題 | **排除** | 正式網站重新整理後 page_view 正常送出（回應 204）；呼叫 lyyuanTrack 後 8 秒內沒有 collect 請求 |
| **程式錯誤** | **確認** | `analytics.js` 的 lyyuanTrack 用 `dataLayer.push({event: …})` 推一般物件。這是 GTM 的寫法；直接安裝 gtag.js 時，gtag.js 只處理 `gtag()` 指令，不會把一般物件當成事件送出。GA4 過去 28 天的事件清單與此一致。`article-insights.js` 早已註明並用 gtag 送出，所以它的事件有進 GA4 |

### 其他發現
1. **點燈報名頁沒有 GA**：`preview-vokdayja/`（116 年太歲燈報名）沒有載入任何追蹤程式，最重要的轉換頁連 page_view 都沒有。
2. **文章轉址頁遺失來源**：`article/*.html` 會立刻轉到 `articles.html?id=…`。轉址後的來源變成站內頁面，網址上的 UTM 也被丟掉，搜尋與社群流量因此被記成直接流量。
3. **會員識別碼外送**：`article-insights.js` 把 Firebase UID 設為 GA4 的 `user_id`，不符合「不得傳送會員識別資訊」的要求。
4. **修好後會重複計算**：一旦 lyyuanTrack 能送出，`view_article_detail` 會和 `article_view` 重複，`article_read_complete` 會和 `article_read_progress`（90%）重複，書籍頁載入時的 `view_books_page` 會和 page_view 重複。
5. **沒有 GA 的公開頁面**：`services/index.html`、`services/naming.html`、`spiritual-aesthetics.html`（導覽列「靈性美學館」）、`article/this-book-took-thirty-years.html`。
6. **後台流量計入報表**：「文章後台｜靈元院」過去 7 天有 40 次瀏覽。
7. **縮網址**：reurl.cc 被記成來源，原始的 Facebook／LINE 管道看不出來。

## 二、本次修改（PR #593）

| 檔案 | 修改 |
|---|---|
| `analytics.js` | lyyuanTrack 在 gtag 模式改用 `gtag("event")`，GTM 模式維持推入 dataLayer。送出前過濾個資。補上點擊分類（每次點擊最多一個事件）。還原轉址頁的原始來源。後台頁標記 `traffic_type=internal`。移除三個會重複計算的舊事件。載入 `analytics-events.js` |
| `analytics-events.js`（新增） | 生肖內頁閱讀深度、會員限定內容開啟、HTML5 影片、報名表開始填寫 |
| `article-insights.js` | 不再傳送 `user_id`（只保留會員類別 `member_tier`） |
| `site-auth-nav.js` | 按下會員登入並成功登入後送出 `login`（管理員不送；重新整理不重送） |
| `preview-vokdayja/index.html`、`app.js` | 報名頁載入 GA；送出、成功、失敗事件（不帶任何報名資料或報名編號） |
| `article/*.html`（25 頁） | 轉址時保留網址參數（UTM），並記下原始來源供 analytics.js 還原 |
| `services/index.html`、`services/naming.html`、`spiritual-aesthetics.html`、`article/this-book-took-thirty-years.html` | 補上 GA |
| `scripts/tests/analytics-e2e/ga4-events.mjs`、`.github/workflows/analytics-e2e.yml` | 瀏覽器測試 |

**個資防線**（`analytics.js`）：
- 參數名稱是 email、gmail、phone、tel、name、uid、user_id、member_id、address 等的一律不送。
- 文字中的 Email、手機號碼、有分隔符號的市話會遮蔽成 `[redacted]`。
- 網址只保留 `id`、`category` 和 `utm_*` 參數；`mailto:`、`tel:` 連結只記類型。
- 所有值最多 100 字。

## 三、事件規格表

測試結果欄：①程式觸發（gtag 指令）②瀏覽器送出（CI 攔截 collect 請求）③GA4 收到 ④報表呈現。✅ 已驗證、⬜ 待部署或待測試串流、—不適用。

| 事件名稱 | 觸發條件 | 參數 | 用途 | ① | ② | ③④ | 關鍵事件 |
|---|---|---|---|---|---|---|---|
| page_view、session_start、first_visit、user_engagement | GA4 自動 | page_location、page_referrer 等 | 入口頁、流量來源、停留時間 | ✅ | ✅ | ✅ 正式環境已收到 | 否 |
| article_view | 文章頁顯示文章（article-insights.js，既有） | article_id、access_type、member_tier、traffic_source | 文章瀏覽 | 既有 | 既有 | ✅ 已收到 | 否 |
| article_read_progress | 文章讀到 25／50／75／90%，90% 需停留 15 秒（既有） | 同上＋read_threshold | 文章閱讀深度與有效閱讀 | 既有 | 既有 | ✅ 已收到 | 否 |
| paid_article_unlock | 贊助文章解鎖並顯示正文（既有） | 同 article_view | 會員限定內容開啟 | 既有 | 既有 | ✅ 已收到 | 建議（會員價值） |
| article_select | 點擊前往某篇文章的連結（articles.html?id= 或 article/*.html） | article_id、link_location（home、articles_list、article、zodiac…） | 首頁與列表的文章點擊 | ✅ | ✅ | ⬜ | 否 |
| home_click | 首頁上，沒有被其他事件涵蓋的站內連結 | link_text、link_url、link_location（區塊標題或 nav） | 首頁動線 | ✅ | ✅ | ⬜ | 否 |
| zodiac_overview_select | 十二生肖總覽點選生肖（PR #592） | zodiac_to、link_location | 總覽點擊 | ✅ | ✅ | ⬜ | 否 |
| zodiac_switch | 生肖頁換看其他生肖（PR #592） | zodiac_from、zodiac_to、link_location | 生肖間切換 | ✅ | ✅ | ⬜ | 否 |
| zodiac_back_to_overview | 生肖頁回總覽（PR #592） | zodiac_from、link_location | 回總覽 | ✅ | ✅ | ⬜ | 否 |
| zodiac_read_progress | 生肖內頁讀到 25／50／75／90%，90% 需停留 15 秒 | zodiac、read_threshold | 生肖內頁閱讀深度 | ✅ | ✅ | ⬜ | 否 |
| lamp_cta_click | 點擊前往年度點燈或報名頁的連結 | link_text、link_url、link_location、zodiac | 點燈活動點擊 | ✅ | ✅ | ⬜ | 否（微轉換） |
| lamp_signup_start | 報名表第一次輸入 | form_id | 報名表單進入 | ✅ | ✅ | ⬜ | 否 |
| lamp_signup_submit | 報名表通過檢查並送出 | form_id、signup_mode（new／edit） | 送出嘗試 | ✅ | ✅ | ⬜ | 否 |
| lamp_signup_success | 報名後端回應成功 | form_id、signup_mode | 報名成功 | ✅ | ✅ | ⬜ | **是（主要轉換）** |
| lamp_signup_error | 報名送出失敗 | form_id、signup_mode | 找出流失點 | 程式已加（測試涵蓋成功路徑） | — | ⬜ | 否 |
| member_login | 按下會員登入（既有，修好後首度送出） | button_text、button_location | 登入意圖 | ✅ | ✅ | ⬜ | 否 |
| login | 按下會員登入後成功登入（GA4 建議事件） | method=google | 登入成功 | ✅ | ✅ | ⬜ | 建議 |
| member_content_view | 點燈專屬全文載入且可閱讀（每頁一次） | content_type=lamp_zodiac、zodiac | 會員限定內容開啟 | ✅ | ✅ | ⬜ | 建議 |
| member_video_open | 會員影片頁點「觀看」 | video_id、content_type=member_video | 會員影片開啟 | 程式已加 | — | ⬜ | 否 |
| click_books_com_tw／click_books_buy | 點擊博客來或其他購書連結（既有，修好後首度送出） | book_name、link_url、destination_platform | 書籍購買意圖 | ✅ | ✅ | ⬜ | 建議（外站轉換） |
| books_page_click | 從其他頁點往書籍頁（原 view_books_page 的點擊用法） | link_text、link_url | 書籍頁導流 | 程式已加 | — | ⬜ | 否 |
| click_course | 連結文字含「課程」（既有） | link_text、link_url | 課程連結點擊 | ✅ | ✅ | ⬜ | 否 |
| click_membership | 連結文字含「會員」或「登入」（既有） | link_text、link_url | 會員方案點擊 | ✅ | — | ⬜ | 否 |
| click_event_registration | 連結文字含「報名／法會／活動」或 beclass.com（既有） | link_text、link_url、destination_platform | 活動報名外連 | ✅ | — | ⬜ | 建議（外站報名看不到成功） |
| click_external_link | 其他外部連結（既有） | link_text、link_url、destination_domain | 外連 | 程式既有 | — | ⬜ | 否 |
| video_start／video_progress／video_complete | 站內有播放控制的 HTML5 影片；背景循環短片不算 | video_provider=html5、video_title、video_percent | 影片播放與觀看進度 | ✅ | ✅（start、complete） | ⬜ | 否 |

**已移除（從未進入 GA4，修好後會重複計算）**：view_article_detail、article_read_complete、書籍頁載入時的 view_books_page。

**技術上無法取得**：
- 會員影片在 YouTube 私人影片頁播放，網站拿不到觀看進度，只能記錄 member_video_open。
- 站內的 YouTube 嵌入（新書影片、講座、課程頁）需要開啟 GA4「加強型評估 › 影片參與」，並在嵌入網址加 `enablejsapi=1`，才會自動送出 video_start／progress／complete。這需要你核准 GA4 設定。
- beclass 等外站報名的成功與否看不到，只能記錄點擊。

## 四、待核准的 GA4 設定（尚未變更）

### 自訂維度（目前 0 個，不會重複建立）
事件範圍：`article_id`、`access_type`、`member_tier`、`traffic_source`、`read_threshold`、`link_location`、`zodiac`、`zodiac_from`、`zodiac_to`、`content_type`、`form_id`、`signup_mode`、`destination_platform`、`book_name`（共 14 個，標準資源上限 50）。
不建議建立：`link_url`、`link_text`（值太分散，容易變成「(other)」）。

### 關鍵事件
- 主要：`lamp_signup_success`
- 次要：`login`、`paid_article_unlock`、`member_content_view`、`click_books_com_tw`、`click_event_registration`

### 其他建議
1. 事件資料保留由 2 個月改為 **14 個月**，探索報表才能做年度比較。
2. 建立「內部流量」資料篩選器（traffic_type = internal），排除後台。
3. 加強型評估：只開「影片參與」和「檔案下載」，捲動與外連維持關閉，避免和本次的自訂事件重複。
4. 串流網址填入 `https://lyyuan.tw`。
5. 社群貼文改用帶 UTM 的網址（例如 `?utm_source=facebook&utm_medium=social&utm_campaign=2027-zodiac`），不要只用 reurl.cc 縮網址；或在 GA4「不想要的參照網址」加入 reurl.cc。
6. 建立 Search Console 網域或網址前置字元資源，驗證後在 GA4 連結（見下節）。

## 五、Search Console 與後續診斷

**現況**：官方帳戶和個人帳戶都沒有 lyyuan.tw 的 Search Console 資源。repo 裡沒有 `sitemap.xml`，也沒有 `robots.txt`。所以目前**完全沒有**搜尋曝光、點閱率、排名資料。

**建議步驟**：
1. 在 Search Console 新增網址前置字元資源 `https://lyyuan.tw/`，用「Google Analytics」方式驗證（官方帳戶已是 GA4 管理員，不必改網站程式）。
2. 在 GA4「產品連結 › Search Console 連結」連結這個資源與 Lyyuan Website 串流。
3. 另開 PR 產生 `sitemap.xml` 和 `robots.txt`，並提交到 Search Console。

**完成後可以分析**：

| 問題 | 資料來源 |
|---|---|
| 搜尋曝光量、點閱率、排名 | Search Console（GA4 中的 Search Console 報表） |
| 進站後的瀏覽路徑 | GA4 探索 › 路徑探索（page_view＋article_select、zodiac_*） |
| 文章互動與停留 | article_view、article_read_progress、user_engagement |
| 點燈活動轉換率 | lamp_cta_click → page_view（報名頁）→ lamp_signup_start → submit → success（漏斗探索） |
| 會員轉換 | member_login → login → paid_article_unlock／member_content_view |
| 流失位置 | 漏斗中各步的流失；lamp_signup_error；閱讀深度停在哪一段 |

## 六、驗證方式與回復

- 自動測試：`.github/workflows/analytics-e2e.yml`（項目數與結果見 PR #593 說明）。內容包括：實際載入 gtag.js、攔截 collect 請求後中止、報名後端以假資料回應、Firebase 只用 demo 模擬器。
- **③ GA4 收到、④ 報表呈現**要等部署後，或在核准建立「測試資料串流」後，以 DebugView 確認。新功能尚未部署，所以這兩層都沒有在正式網站驗證過。
- 回復：合併後若要回到原版，對 PR #593 的合併提交執行 `git revert -m 1 <合併提交>` 再部署即可。這次沒有修改任何 GA4、Search Console、Firebase 設定或權限規則，不需要另外回復。
