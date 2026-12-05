#!/usr/bin/env node
// 文選列表的可爬取連結（SEO P1-3）
//
// articles.html 的文章卡片由 JS 產生，不執行 JS 的爬蟲（多數 AI 搜尋與檢索爬蟲）在原始 HTML 中看不到任何文章連結。
// 本工具依 repo 內的 static-articles.js，在 articles.html 的 <main id="article-root"> 內產生一段 <noscript> 文章連結清單：
//   - 有 JS 的訪客：<noscript> 不顯示，JS 會照常以卡片取代整個 article-root，畫面不變。
//   - 不執行 JS 的爬蟲與訪客：可以讀到每篇公開文章的 <a href> 連結。
// 只輸出公開欄位（標題、分類名稱、網址），只收已發布、非活動限定的文章；不輸出摘要、內文或付費內容。
// 連結沿用現行的 articles.html?id=，不改 canonical（文章 canonical 遷移屬 P1-4）。
//
//   node scripts/seo/article-links.mjs --write   重新產生
//   node scripts/seo/article-links.mjs --check   驗證 articles.html 內的清單與 static-articles.js 一致（CI）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const pageFile = path.join(root, "articles.html");
const START = "<!-- seo:article-links:start -->";
const END = "<!-- seo:article-links:end -->";
// 與 articles-core 的 articleAccess() 一致：未標示 accessType 視為公開；event（活動限定）不列入。
const categoryLabels = { spiritual: "靈．修行", worldly: "人．俗世", "spirit-world": "異．靈界", reading: "思．讀物" };
const write = process.argv.includes("--write");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const { staticArticles } = await import(pathToFileURL(path.join(root, "static-articles.js")).href);

const listed = staticArticles
  .filter((a) => a.status === "published" && a.accessType !== "event" && !a.requiredPermission && !a.eventId)
  .filter((a) => a.id && a.title)
  .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")) || a.id.localeCompare(b.id));

const items = listed.map((a) => {
  const label = categoryLabels[a.category] ? `（${categoryLabels[a.category]}）` : "";
  return `<li><a href="articles.html?id=${encodeURIComponent(a.id)}">${esc(a.title)}</a>${label}</li>`;
});
const block = `${START}
<noscript>
<nav class="article-noscript-list" aria-label="文選文章列表">
<h2>靈元院文選</h2>
<ul>
${items.join("\n")}
</ul>
</nav>
</noscript>
${END}`;

const html = fs.readFileSync(pageFile, "utf8");
const loading = '<main id="article-root"><div class="empty">文章載入中…</div>';
let next;
if (html.includes(START) && html.includes(END)) next = html.replace(new RegExp(`${START}[\\s\\S]*?${END}`), () => block);
else if (html.includes(loading + "</main>")) next = html.replace(loading + "</main>", `${loading}\n${block}\n</main>`);
else { console.error("✗ 找不到 articles.html 的 article-root 載入區塊"); process.exit(1); }

const errors = [];
const blockText = next.slice(next.indexOf(START), next.indexOf(END));
for (const a of staticArticles.filter((x) => x.status !== "published" || x.requiredPermission || x.eventId)) {
  if (blockText.includes(`articles.html?id=${encodeURIComponent(a.id)}"`)) errors.push(`未發布或活動限定文章出現在清單：${a.id}`);
}
if (/paid-only|member-only/.test(blockText)) errors.push("清單含付費／會員內容標記");
if (!next.includes(`${loading}\n${START}`) || !next.includes(`${END}\n</main>`)) errors.push('清單必須位於 <main id="article-root"> 內（JS 會整段取代）');
if (!write && next !== html) errors.push("articles.html 的文章連結清單與 static-articles.js 不一致，請執行 node scripts/seo/article-links.mjs --write");

if (errors.length) { console.error(errors.map((e) => "✗ " + e).join("\n")); process.exit(1); }
if (write) { fs.writeFileSync(pageFile, next); console.log(`已更新 articles.html 文章連結清單：${listed.length} 篇`); }
else console.log(`文選可爬取連結檢查通過：${listed.length} 篇已發布公開文章`);
