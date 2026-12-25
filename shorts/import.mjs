// 批次匯入與成效計算（後台與 Node 測試共用，不依賴 DOM、不連線）。
import { SLUG_RE, httpsUrl } from "./util.mjs";

// 可由匯入資料帶入的公開欄位。
export const CONTENT_FIELDS = ["title", "category", "keywords", "summary", "originalPost", "hashtags", "transcript", "youtubeUrl", "facebookUrl", "instagramUrl", "videoFile", "duration", "originalDate", "originalYear", "bookLinks", "fbVideoId", "fbPostId", "source", "fetchedAt"];
// 內部成效資料，只寫入僅管理員可讀的 shortVideoStats。
export const METRIC_FIELDS = ["views", "shares", "saves", "comments", "reach", "avgWatchSec"];
const VERBATIM = new Set(["originalPost", "transcript"]);
const URL_FIELDS = ["youtubeUrl", "facebookUrl", "instagramUrl", "videoFile"];
const LIST_FIELDS = new Set(["keywords", "hashtags", "bookLinks"]);

export const reelId = (url) => String(url || "").match(/facebook\.com\/(?:reel|watch\/?\?v=|[^/?]+\/videos)\/?(\d{6,})/)?.[1] || "";
// Excel 常把長數字寫成 ="123"。
export const plainId = (v) => String(v ?? "").trim().replace(/^="?|"$/g, "").replace(/^'/, "");
export const list = (v) => (Array.isArray(v) ? v : String(v ?? "").split(/[,，、]/)).map((x) => String(x).trim()).filter(Boolean);
export const hashtagsOf = (text) => [...new Set(String(text || "").match(/#[^\s#]+/g) || [])];

// 缺值一律回傳 null，不以 0 代替。
export function number(v) {
  const s = String(v ?? "").replace(/,/g, "").trim();
  return s && Number.isFinite(Number(s)) && Number(s) >= 0 ? Number(s) : null;
}
export function rate(part, whole) {
  const a = number(part), b = number(whole);
  return a === null || !b ? null : (a / b) * 100;
}

export function normalize(row) {
  const out = {};
  for (const k of CONTENT_FIELDS) {
    if (LIST_FIELDS.has(k)) { const v = list(row[k]); if (v.length) out[k] = v; continue; }
    let v = String(row[k] ?? "");
    if (!VERBATIM.has(k)) v = v.trim();
    if (v.trim()) out[k] = v;
  }
  const videoId = plainId(row.fbVideoId) || reelId(row.facebookUrl);
  if (videoId) out.fbVideoId = videoId;
  if (out.fbPostId) out.fbPostId = plainId(out.fbPostId);
  if (!out.hashtags && out.originalPost) { const tags = hashtagsOf(out.originalPost); if (tags.length) out.hashtags = tags; }
  const metrics = {};
  for (const k of METRIC_FIELDS) { const n = number(row[k]); if (n !== null) metrics[k] = n; }
  const slug = String(row.slug || "").trim() || (videoId ? `fb-${videoId}` : "");
  return { slug, content: out, metrics };
}

const keysOf = (v) => [v.fbVideoId || reelId(v.facebookUrl), v.fbPostId, youtubeKey(v.youtubeUrl), v.instagramUrl?.split("?")[0].replace(/\/$/, "")]
  .map((x, i) => x && `${i}:${x}`).filter(Boolean);
const youtubeKey = (url) => String(url || "").match(/(?:shorts\/|v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/)?.[1] || "";

// 回傳匯入計畫：新增（一律草稿）、只更新成效、錯誤。既有影片的內容一律不覆蓋。
export function planImport(existing, rows) {
  const index = new Map();
  for (const v of existing) { index.set(`slug:${v.slug}`, v.slug); for (const k of keysOf(v)) index.set(k, v.slug); }
  const plan = { add: [], existing: [], errors: [] }, incoming = new Map();
  rows.forEach((row, i) => {
    const line = i + 1, { slug, content, metrics } = normalize(row);
    const fail = (reason) => plan.errors.push({ line, reason });
    const badUrl = URL_FIELDS.find((k) => content[k] && !httpsUrl(content[k]));
    if (badUrl) return fail(`${badUrl} 不是有效的 https 網址`);
    const keys = keysOf(content);
    const hit = keys.map((k) => index.get(k)).find(Boolean) || index.get(`slug:${slug}`);
    if (hit) {
      if (incoming.has(hit)) return fail(`與第 ${incoming.get(hit)} 筆重複`);
      incoming.set(hit, line);
      return plan.existing.push({ line, slug: hit, metrics });
    }
    if (!SLUG_RE.test(slug)) return fail("缺少影片 ID，也沒有合格的網址代稱");
    if (!content.title) {
      const first = content.originalPost?.split("\n").map((x) => x.trim()).find(Boolean);
      if (!first) return fail("缺少標題與原始貼文");
      content.title = [...first].slice(0, 60).join("");
    }
    index.set(`slug:${slug}`, slug); for (const k of keys) index.set(k, slug);
    incoming.set(slug, line);
    plan.add.push({ line, slug, content, metrics });
  });
  return plan;
}

export const SORTS = {
  views: ["觀看次數", (v, s) => number(s?.views)],
  shares: ["分享次數", (v, s) => number(s?.shares)],
  shareRate: ["分享率", (v, s) => rate(s?.shares, s?.views)],
  saves: ["收藏次數", (v, s) => number(s?.saves)],
  saveRate: ["收藏率", (v, s) => rate(s?.saves, s?.views)],
  date: ["發布日期", (v) => Date.parse(v.originalDate || "") || null],
  value: ["長期知識價值", (v) => number(v.valueScore)],
  relation: ["著作與課程關聯", (v) => (v.bookLinks?.length || 0) + (v.courseLinks?.length || 0) || null]
};
// 由大到小；缺資料的排在最後。
export function sortBy(videos, stats, key) {
  const pick = SORTS[key]?.[1];
  if (!pick) return videos;
  return [...videos].sort((a, b) => (pick(b, stats[b.slug]) ?? -1) - (pick(a, stats[a.slug]) ?? -1));
}
