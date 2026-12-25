import { cardHtml, newestFirst, bySort, esc } from "./util.mjs";
import { publishedVideos, categories, viewCounts, track, impressionObserver } from "./data.js";

const $ = (id) => document.getElementById(id);
const PAGE = 12;
let videos = [], cats = [], views = {}, shown = PAGE, category = "";
const name = (id) => cats.find((c) => c.id === id)?.name || "";
const fill = (id, list) => { $(id).hidden = !list.length; $(id).querySelector(".sv-grid").innerHTML = list.map((v) => cardHtml(v, name(v.category))).join(""); };

function render() {
  const q = $("sv-q").value.trim().toLowerCase(), sort = $("sv-sort").value;
  const filtering = Boolean(q || category);
  let list = videos.filter((v) => (!category || v.category === category)
    && (!q || [v.title, v.summary, v.originalPost, ...(v.keywords || []), ...(v.hashtags || [])].join(" ").toLowerCase().includes(q)));
  list.sort(sort === "views" ? (a, b) => (views[b.slug] || 0) - (views[a.slug] || 0)
    : sort === "featured" ? (a, b) => Number(!!b.featured) - Number(!!a.featured) || bySort(a, b) : newestFirst);
  // 影片夠多時才顯示推薦區塊，且同一支不重複出現在相鄰區塊。
  const used = new Set();
  const take = (items) => items.filter((v) => !used.has(v.slug)).slice(0, 4).map((v) => (used.add(v.slug), v));
  const big = !filtering && videos.length >= 8;
  fill("sv-featured", big ? take(videos.filter((v) => v.featured).sort(bySort)) : []);
  fill("sv-latest", big ? take([...videos].sort(newestFirst)) : []);
  fill("sv-popular", big ? take(videos.filter((v) => views[v.slug]).sort((a, b) => views[b.slug] - views[a.slug])) : []);
  $("sv-all").querySelector(".sv-grid").innerHTML = list.slice(0, shown).map((v) => cardHtml(v, name(v.category))).join("");
  $("sv-more").hidden = list.length <= shown;
  $("sv-empty").hidden = list.length > 0;
  $("sv-empty").textContent = videos.length ? "沒有符合條件的短影音。" : "短影音整理中。";
  impressionObserver(document.querySelector("main"), "list");
}

async function init() {
  try {
    [videos, cats] = await Promise.all([publishedVideos(), categories()]);
    views = await viewCounts().catch(() => ({}));
  } catch (e) {
    console.error(e); $("sv-empty").hidden = false; $("sv-empty").textContent = "短影音暫時無法載入，請稍後再試。"; return;
  }
  const used = cats.filter((c) => videos.some((v) => v.category === c.id));
  $("sv-cats").innerHTML = used.length ? [{ id: "", name: "全部影音" }, ...used].map((c) => `<button type="button" class="sv-chip" data-cat="${esc(c.id)}" aria-pressed="${c.id === ""}">${esc(c.name)}</button>`).join("") : "";
  render();
}
$("sv-cats").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cat]"); if (!b) return;
  category = b.dataset.cat; shown = PAGE;
  document.querySelectorAll("[data-cat]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  track("short_video_category_click", { category_id: category || "all" }); render();
});
let timer;
$("sv-q").addEventListener("input", () => { shown = PAGE; render(); clearTimeout(timer); timer = setTimeout(() => $("sv-q").value.trim() && track("short_video_search", { query_length: $("sv-q").value.trim().length }), 800); });
$("sv-sort").addEventListener("change", render);
$("sv-more").addEventListener("click", () => { shown += PAGE; render(); });
document.addEventListener("click", (e) => { const c = e.target.closest(".sv-card"); if (c) track("short_video_click", { video_slug: c.dataset.slug }); });
init();
