// 首頁「宇色談靈修」區塊：沒有指定且已發布的影片時不插入任何內容。
import { cardHtml, bySort } from "./util.mjs";
import { publishedVideos, categories, track } from "./data.js";

try {
  const list = (await publishedVideos()).filter((v) => v.homeFeatured).sort(bySort).slice(0, 4);
  const anchor = document.getElementById("reader-reading");
  if (list.length && anchor) {
    const cats = await categories().catch(() => []);
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/shorts/shorts.css";
    await new Promise((ok) => { css.onload = css.onerror = ok; document.head.append(css); });
    const section = document.createElement("section");
    section.className = "home-shorts";
    section.innerHTML = `<div><span class="sv-kicker">SHORT FILMS</span><h2>宇色談靈修</h2><p>關於元神、靈動、通靈與民間信仰，從一個問題開始，重新認識靈修。</p>
      <div class="sv-grid">${list.map((v) => cardHtml(v, cats.find((c) => c.id === v.category)?.name)).join("")}</div><p><a class="sv-btn" href="/shorts/">查看全部短影音 →</a></p></div>`;
    anchor.before(section);
    section.addEventListener("click", (e) => { const c = e.target.closest(".sv-card"); if (c) track("short_video_click", { video_slug: c.dataset.slug, from: "home" }); });
  }
} catch (e) { console.warn("首頁短影音暫時無法顯示", e); }
