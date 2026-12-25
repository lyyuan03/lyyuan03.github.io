// 短影音共用函式（瀏覽器與 Node 產頁腳本共用，不依賴 DOM）。
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,80}$/;
export const httpsUrl = (v) => (/^https:\/\/[^\s"'<>]+$/i.test(String(v || "").trim()) ? String(v).trim() : "");
export function youtubeId(url) {
  const m = String(url || "").match(/^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:shorts\/|watch\?(?:[^#]*&)?v=|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}
export const coverOf = (v) => httpsUrl(v.coverUrl) || (youtubeId(v.youtubeUrl) ? `https://i.ytimg.com/vi/${youtubeId(v.youtubeUrl)}/hqdefault.jpg` : "/logo.png");
export const pageUrl = (slug) => `/shorts/${encodeURIComponent(slug)}/`;
export function cardHtml(v, categoryName = "") {
  return `<a class="sv-card" href="${pageUrl(v.slug)}" data-slug="${esc(v.slug)}">
  <span class="sv-cover"><img src="${esc(coverOf(v))}" alt="" loading="lazy" width="450" height="800" style="object-position:50% ${Number(v.coverPosition ?? 50)}%"><span class="sv-play" aria-hidden="true"></span>${v.duration ? `<span class="sv-time">${esc(v.duration)}</span>` : ""}</span>
  <span class="sv-title">${esc(v.title)}</span>
  <span class="sv-meta">${esc([categoryName, v.originalDate].filter(Boolean).join("｜"))}</span></a>`;
}
export const newestFirst = (a, b) => String(b.originalDate || b.publishDate || "").localeCompare(String(a.originalDate || a.publishDate || ""));
export const bySort = (a, b) => (Number(a.sortOrder) || 999) - (Number(b.sortOrder) || 999) || newestFirst(a, b);
