// 短影音共用函式（瀏覽器與 Node 產頁腳本共用，不依賴 DOM）。
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,80}$/;
export const httpsUrl = (v) => (/^https:\/\/[^\s"'<>]+$/i.test(String(v || "").trim()) ? String(v).trim() : "");
export function youtubeId(url) {
  const m = String(url || "").match(/^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:shorts\/|watch\?(?:[^#]*&)?v=|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}
export const coverOf = (v) => httpsUrl(v.coverUrl) || (youtubeId(v.youtubeUrl) ? `https://i.ytimg.com/vi/${youtubeId(v.youtubeUrl)}/hqdefault.jpg` : "/logo.png");
// 只知道年份時顯示年份，不補造月日。
export const dateOf = (v) => v.originalDate || (/^\d{4}$/.test(v.originalYear || "") ? `${v.originalYear} 年` : "");
export const pageUrl = (slug) => `/shorts/${encodeURIComponent(slug)}/`;
export function cardHtml(v, categoryName = "") {
  return `<a class="sv-card" href="${pageUrl(v.slug)}" data-slug="${esc(v.slug)}">
  <span class="sv-cover"><img src="${esc(coverOf(v))}" alt="" loading="lazy" width="450" height="800" style="object-position:50% ${Number(v.coverPosition ?? 50)}%"><span class="sv-play" aria-hidden="true"></span>${v.duration ? `<span class="sv-time">${esc(v.duration)}</span>` : ""}</span>
  <span class="sv-title">${esc(v.title)}</span>
  <span class="sv-meta">${esc([categoryName, dateOf(v)].filter(Boolean).join("｜"))}</span></a>`;
}
export const newestFirst = (a, b) => String(b.originalDate || b.publishDate || b.originalYear || "").localeCompare(String(a.originalDate || a.publishDate || a.originalYear || ""));
export const bySort = (a, b) => (Number(a.sortOrder) || 999) - (Number(b.sortOrder) || 999) || newestFirst(a, b);
export const HOME_LIMIT = 4;
export function createImpressionObserver(send, Observer = globalThis.IntersectionObserver) {
  const sent = new Set();
  let observer = null;
  return (root, from) => {
    if (!Observer) return;
    observer ||= new Observer((entries) => {
      for (const { isIntersecting, intersectionRatio, target } of entries) {
        if (!isIntersecting || intersectionRatio < 0.5) continue;
        observer.unobserve(target);
        const slug = target.dataset.slug;
        if (sent.has(slug)) continue;
        sent.add(slug);
        send("short_video_impression", { video_slug: slug, from });
      }
    }, { threshold: 0.5 });
    root.querySelectorAll(".sv-card").forEach((card) => { if (!sent.has(card.dataset.slug)) observer.observe(card); });
  };
}
