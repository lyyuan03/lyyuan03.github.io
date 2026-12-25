// 文章頁「延伸觀看」：沒有關聯影片時不改動頁面。
import { cardHtml, bySort } from "./util.mjs";
import { publishedVideos } from "./data.js";
import { where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const id = new URLSearchParams(location.search).get("id");
try {
  const list = id ? (await publishedVideos(where("articleIds", "array-contains", id))).sort(bySort).slice(0, 4) : [];
  const main = document.getElementById("article-root");
  if (list.length && main) {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/shorts/shorts.css"; document.head.append(css);
    const section = document.createElement("section");
    section.className = "home-shorts";
    section.innerHTML = `<div><h2>延伸觀看｜相關短影音</h2><div class="sv-grid">${list.map((v) => cardHtml(v)).join("")}</div></div>`;
    main.after(section);
  }
} catch (e) { console.warn("相關短影音暫時無法顯示", e); }
