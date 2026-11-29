#!/usr/bin/env node
// 靈元院公開影片 SEO：從已核對的公開清單產生獨立觀看頁與影片 Sitemap。
// node scripts/seo/build-video-pages.mjs --write  重新產生
// node scripts/seo/build-video-pages.mjs --check  驗證內容和白名單同步（CI）
// 不讀取 Firestore、會員影片、私人影片或任何權限資料。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const write = process.argv.includes("--write");
const check = process.argv.includes("--check");
if (write === check) { console.error("請指定 --write 或 --check"); process.exit(1); }

const base = "https://lyyuan.tw";
const catalog = JSON.parse(fs.readFileSync(path.join(repo, "data/public-videos.json"), "utf8"));
const talks = fs.readFileSync(path.join(repo, "talks/index.html"), "utf8");
const footer = fs.readFileSync(path.join(repo, "partials/site-footer.html"), "utf8").trim();
const footerCss = fs.readFileSync(path.join(repo, "site-footer.css"));
const footerVersion = crypto.createHash("sha1").update(footerCss).update(footer).digest("hex").slice(0, 8);
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const xml = esc;
const errors = [];
const seenIds = new Set();
const seenSlugs = new Set();
const videos = catalog.videos || [];

if (videos.length !== 8) errors.push(`目前核准公開影片應為 8 支，實際 ${videos.length} 支`);
for (const v of videos) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(v.id || "")) errors.push(`YouTube ID 不合法：${v.id}`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.slug || "")) errors.push(`公開網址 slug 不合法：${v.slug}`);
  if (seenIds.has(v.id) || seenSlugs.has(v.slug)) errors.push(`影片 ID 或 slug 重複：${v.id}`);
  seenIds.add(v.id); seenSlugs.add(v.slug);
  if (!v.title || !v.description || !v.channel || !v.category) errors.push(`影片公開欄位不完整：${v.id}`);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(v.uploadDate || "") || Number.isNaN(Date.parse(v.uploadDate))) errors.push(`發布日期不合法：${v.id}`);
  if (!/^PT(?:(?:\d+H)?(?:\d+M)?)\d+S$/.test(v.duration || "")) errors.push(`影片長度不合法：${v.id}`);
  if (!/^\/books\.html#[a-z0-9-]+$/.test(v.relatedBookUrl || "")) errors.push(`延伸閱讀僅限已公開書籍頁：${v.id}`);
  if (!talks.includes(`data-video-id="${v.id}"`) || !talks.includes(`https://www.youtube.com/watch?v=${v.id}`)) errors.push(`影片未列於現有公開的 /talks/ 清單：${v.id}`);
  if (!talks.includes(`href="/talks/video/${v.slug}/"`)) errors.push(`影音總覽缺少獨立影片連結：${v.slug}`);
}
if (errors.length) { console.error(errors.map((x) => "✗ " + x).join("\n")); process.exit(1); }

function watchPage(v) {
  const url = `${base}/talks/video/${v.slug}/`;
  const thumb = `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
  const embed = `https://www.youtube-nocookie.com/embed/${v.id}`;
  const youtube = `https://www.youtube.com/watch?v=${v.id}`;
  const date = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(v.uploadDate));
  const title = `${v.title}｜宇色老師影音｜靈元院`;
  const schema = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    "name": v.title,
    "description": v.description,
    "thumbnailUrl": [thumb],
    "uploadDate": v.uploadDate,
    "duration": v.duration,
    "embedUrl": embed,
    "url": url,
    "publisher": { "@type": "Organization", "name": v.channel }
  };
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(v.description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="video.other">
<meta property="og:site_name" content="靈元院">
<meta property="og:locale" content="zh_TW">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(v.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${thumb}">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@400;500;600&family=Noto+Sans+TC:wght@400;500;600&display=swap">
<link rel="stylesheet" href="/talks/video-watch.css?v=20261129-1">
<link rel="stylesheet" href="/site-footer.css?v=${footerVersion}">
<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script>
<script src="/analytics-config.js"></script>
<script src="/analytics.js" defer></script>
</head>
<body>
<nav class="video-nav" aria-label="主要導覽"><div class="video-nav-inner"><a class="brand" href="/">靈元院</a><div class="video-nav-links"><a href="/">首頁</a><a href="/talks/">宇色精選影音</a><a href="/books.html">宇色靈修著作</a></div></div></nav>
<header class="video-hero">
  <p class="eyebrow">LING YUAN YUAN · VIDEO</p>
  <h1>${esc(v.title)}</h1>
  <p class="meta">${esc(v.category)}　·　影片來源：${esc(v.channel)}　·　發布日期：${esc(date)}</p>
</header>
<main class="video-content">
  <article>
    <div class="video-player"><iframe src="${embed}" title="${esc(v.title)}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>
    <div class="video-visit"><a href="${youtube}" target="_blank" rel="noopener noreferrer">在 YouTube 觀看原始影片</a><a href="/talks/">返回全部精選影音</a></div>
    <div class="video-copy">
      <section aria-labelledby="video-summary-title"><h2 id="video-summary-title">影片內容介紹</h2><p>${esc(v.description)}</p><p>本頁保留原始影片來源及公開介紹文字；如需了解其他修行與信仰主題，可繼續瀏覽靈元院精選影音。</p></section>
      <aside class="video-side"><h2>延伸閱讀</h2><p>影片相關的宇色老師著作介紹：</p><a href="${esc(v.relatedBookUrl)}">${esc(v.relatedBookTitle)}</a></aside>
    </div>
    <div class="video-more"><a href="/talks/">瀏覽更多宇色影音與媒體專訪</a></div>
  </article>
</main>
${footer}
</body>
</html>
`;
}

function videoSitemap() {
  const items = videos.map((v) => {
    const page = `${base}/talks/video/${v.slug}/`;
    const thumb = `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
    const player = `https://www.youtube-nocookie.com/embed/${v.id}`;
    return `  <url>
    <loc>${xml(page)}</loc>
    <video:video>
      <video:thumbnail_loc>${xml(thumb)}</video:thumbnail_loc>
      <video:title>${xml(v.title)}</video:title>
      <video:description>${xml(v.description)}</video:description>
      <video:player_loc allow_embed="yes">${xml(player)}</video:player_loc>
      <video:publication_date>${xml(v.uploadDate)}</video:publication_date>
    </video:video>
  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${items.join("\n")}
</urlset>
`;
}

const outputs = videos.map((v) => [path.join(repo, "talks", "video", v.slug, "index.html"), watchPage(v)]);
outputs.push([path.join(repo, "video-sitemap.xml"), videoSitemap()]);
for (const [file, expected] of outputs) {
  if (write) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, expected);
  } else if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== expected) {
    errors.push(`影片頁／Sitemap 尚未同步：${path.relative(repo, file)}`);
  }
}
if (errors.length) { console.error(errors.map((x) => "✗ " + x).join("\n")); process.exit(1); }
console.log(`${write ? "已產生" : "驗證通過"}：${videos.length} 支公開影片、獨立觀看頁與 video-sitemap.xml`);
