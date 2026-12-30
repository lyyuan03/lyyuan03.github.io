# 永久安全文章上架系統

以後上架文章，不需要重新設定權限，也不需要寫一次性程式。

## 運作方式

1. 文章全文與欄位以既有發布服務帳號的**公鑰**加密，存成 `secure-imports/articles/<文章ID>.enc.json`（儲存庫內沒有任何明文）。
2. 該檔合併到 `main` 後，`.github/workflows/publish-article.yml` 用既有的 `FIREBASE_SERVICE_ACCOUNT` secret 解密並寫入 Firestore。
3. 公開試讀段寫入 `articles/{id}`；贊助專屬文章的會員正文寫入受保護的 `paidArticleBodies/{id}`。
4. 寫入前檢查格式、圖片與既有資料；寫入後從 Firestore 回讀驗證，並確認未登入者讀不到會員正文。任何一步失敗，工作流程就會失敗並說明原因。

不修改 `firestore.rules`，也不放寬任何會員權限。

## 上架一篇文章

先把圖片放進 `assets/articles/<文章ID>/` 並合併上線（封面 16:9、獨立縮圖 9:16、內文圖片 1–6 張）。

1. 在**儲存庫以外**的位置準備兩個明文檔：
   - `meta.json`：
     ```json
     {
       "articleId": "文章ID（小寫英數與連字號）",
       "revision": "20261129-draft-v1",
       "visibility": "open 或 paid",
       "publishState": "draft 或 published",
       "title": "標題",
       "category": "spiritual | worldly | spirit-world | reading",
       "excerpt": "摘要（20–400 字）",
       "topics": ["主題一", "主題二"],
       "nextReadingId": "延伸閱讀的文章ID（可省略）",
       "coverImage": "https://lyyuan.tw/assets/articles/<文章ID>/cover.webp",
       "thumbnailImage": "https://lyyuan.tw/assets/articles/<文章ID>/thumbnail-450x800.webp",
       "bookTitle": "", "bookAuthor": "", "bookPublisher": "", "bookPurchaseUrl": "", "bookCoverImage": ""
     }
     ```
   - `body.md`：正文 Markdown，內文圖片用 `![說明](https://lyyuan.tw/assets/articles/<文章ID>/xx.webp)`。贊助專屬文章必須剛好有一個 `<!-- paid-only -->`，之前是公開試讀，之後是會員正文。
   - 補登以前公開過、資料庫沒有紀錄的舊文章時，`meta.json` 可加 `"publishedAt": "2026-08-28T11:05:00.000Z"` 保留原發表日期。
2. 產生加密檔（會先做格式檢查，不合格不會產生）：
   ```bash
   node scripts/article-publisher/encrypt-article.mjs --meta meta.json --body body.md
   ```
3. 開分支，只提交 `secure-imports/articles/<文章ID>.enc.json`，開 PR，合併到 `main`。
4. 到 GitHub Actions 看「Publish article (secure)」是否成功。

## 草稿改發布

同一篇文章換一個新的 `revision`，把 `publishState` 改成 `published`，重新加密提交即可。也可以在後台儲存時發布（草稿建立後，後台可正常編輯）。

## 安全保護

- 公開文章不可含 `<!-- paid-only -->`；贊助專屬文章必須剛好一個。
- 既有文章已發布時，不可退回草稿；不可改變公開／贊助專屬；不可覆寫活動限定文章。
- 內文圖片超過 6 張，需在 `meta.json` 加 `imageCountException: { "max": 8, "reason": "原因" }`（對應 `ARTICLE_IMAGE_COUNT_POLICY.md` 的單篇例外）。
- `workflow_dispatch` 可用文章 ID 重新執行同一個加密檔。
- 明文檔、金鑰、憑證不得提交。
