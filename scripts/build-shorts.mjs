// 部署時讀取 Firestore 已發布的短影音（公開讀取，不需金鑰），產生每支影片的靜態頁與 sitemap。
// 讀取失敗只發出警告，不阻擋網站部署；此時 404.html 會把影片網址導向 video.html。
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { esc, SLUG_RE, coverOf, youtubeId, httpsUrl, pageUrl } from "../shorts/util.mjs";

const SITE = "https://lyyuan.tw";
const API = "https://firestore.googleapis.com/v1/projects/lyyuan03-membership/databases/(default)/documents:runQuery";

export const decode = (v) => "arrayValue" in v ? (v.arrayValue.values || []).map(decode)
  : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]))
  : "integerValue" in v ? Number(v.integerValue) : "nullValue" in v ? null : Object.values(v)[0];

const absolute = (u) => (u.startsWith("/") ? SITE + u : u);
const json = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

export function renderPage(template, v) {
  const url = SITE + pageUrl(v.slug), title = `${v.seoTitle || v.title}｜宇色談靈修｜靈元院`;
  const desc = (v.seoDescription || v.summary || v.title).replace(/\s+/g, " ").slice(0, 150);
  const image = absolute(coverOf(v)), yt = youtubeId(v.youtubeUrl);
  const head = `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="video.other"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${esc(image)}"><meta property="og:site_name" content="靈元院"><meta name="twitter:card" content="summary_large_image">
${json({ "@context": "https://schema.org", "@type": "VideoObject", name: v.title, description: desc, thumbnailUrl: [image], uploadDate: v.originalDate || v.publishDate, url, ...(yt ? { embedUrl: `https://www.youtube.com/embed/${yt}` } : httpsUrl(v.videoFile) ? { contentUrl: v.videoFile } : {}) })}
${json({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [["首頁", `${SITE}/`], ["短影音", `${SITE}/shorts/`], [v.title, url]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) })}`;
  const body = `<main class="sv-section" id="sv-video" data-slug="${v.slug}"><h1>${esc(v.title)}</h1><p>載入中…</p></main>`;
  return template.replace(/<!--seo-->[\s\S]*?<!--\/seo-->/, () => head).replace(/<main class="sv-section" id="sv-video">[\s\S]*?<\/main>/, () => body);
}

// 固定收錄的公開頁。只放可公開收錄的頁面；建構中、會員限定與 noindex 頁不得列入。
export const PAGES = ["/", "/academy/online.html", "/courses/", "/courses/lingji-practice.html"];

export function sitemap(videos) {
  const items = videos.map((v) => `<url><loc>${SITE}${pageUrl(v.slug)}</loc><video:video><video:thumbnail_loc>${esc(absolute(coverOf(v)))}</video:thumbnail_loc><video:title>${esc(v.title)}</video:title><video:description>${esc((v.summary || v.title).slice(0, 500))}</video:description>${youtubeId(v.youtubeUrl) ? `<video:player_loc>https://www.youtube.com/embed/${youtubeId(v.youtubeUrl)}</video:player_loc>` : httpsUrl(v.videoFile) ? `<video:content_loc>${esc(v.videoFile)}</video:content_loc>` : ""}</video:video></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n${[...PAGES, "/shorts/"].map((p) => `<url><loc>${SITE}${p}</loc></url>`).join("\n")}\n${items.join("\n")}\n</urlset>\n`;
}

function writeSeoFiles(videos) {
  writeFileSync("sitemap.xml", sitemap(videos));
  writeFileSync("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
}

async function main() {
  let videos = [];
  try {
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "shortVideos" }], where: { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "published" } } } } }) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    videos = (await res.json()).filter((r) => r.document).map((r) => ({ ...decode({ mapValue: r.document }), slug: r.document.name.split("/").pop() }));
  } catch (error) {
    console.log(`::warning title=短影音靜態頁未產生::${error.message}`);
    writeSeoFiles([]); return;
  }
  const template = readFileSync("shorts/video.html", "utf8");
  for (const v of videos.filter((x) => SLUG_RE.test(x.slug))) {
    mkdirSync(`shorts/${v.slug}`, { recursive: true });
    writeFileSync(`shorts/${v.slug}/index.html`, renderPage(template, v));
  }
  writeSeoFiles(videos.filter((x) => SLUG_RE.test(x.slug)));
  console.log(`短影音靜態頁：${videos.length} 支`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main();
