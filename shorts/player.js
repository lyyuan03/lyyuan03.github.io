import { esc, coverOf, youtubeId, httpsUrl, cardHtml, newestFirst, pageUrl, dateOf } from "./util.mjs";
import { publishedVideos, getVideo, categories, recordView, track } from "./data.js";

const root = document.getElementById("sv-video");
const params = new URLSearchParams(location.search);
const slug = root.dataset.slug || params.get("v") || "";

function embed(v) {
  const yt = youtubeId(v.youtubeUrl), fb = httpsUrl(v.facebookUrl), ig = httpsUrl(v.instagramUrl);
  const list = {
    youtube: yt && `https://www.youtube.com/embed/${yt}?autoplay=1&playsinline=1&rel=0&enablejsapi=1`,
    facebook: fb && `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(fb)}&show_text=false`,
    instagram: ig && /instagram\.com\/(reel|p)\/[^/?]+/.test(ig) && `${ig.split("?")[0].replace(/\/$/, "")}/embed`,
    file: httpsUrl(v.videoFile)
  };
  const kind = list[v.primarySource] ? v.primarySource : ["youtube", "facebook", "instagram", "file"].find((k) => list[k]);
  return kind ? { kind, src: list[kind] } : null;
}

// 只有 YouTube 能取得播放進度，其他平台不記錄百分比與完成觀看。
function watchProgress(iframe) {
  const start = () => {
    const done = new Set();
    const player = new window.YT.Player(iframe, { events: { onStateChange: ({ data }) => {
      if (data === 0) track("short_video_complete", { video_slug: slug });
      if (data !== 1 || player.timer) return;
      track("short_video_start", { video_slug: slug });
      player.timer = setInterval(() => {
        const pct = player.getCurrentTime() / (player.getDuration() || Infinity) * 100;
        for (const mark of [25, 50, 75]) if (pct >= mark && !done.has(mark)) { done.add(mark); track(`short_video_${mark}`, { video_slug: slug }); }
      }, 1000);
    } } });
  };
  if (window.YT?.Player) return start();
  window.onYouTubeIframeAPIReady = start;
  const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.append(s);
}

// 自有影片檔可取得實際播放進度。
function watchFile(video) {
  const done = new Set();
  video.addEventListener("play", () => track("short_video_start", { video_slug: slug }), { once: true });
  video.addEventListener("ended", () => track("short_video_complete", { video_slug: slug }), { once: true });
  video.addEventListener("timeupdate", () => {
    const pct = video.currentTime / (video.duration || Infinity) * 100;
    for (const mark of [25, 50, 75]) if (pct >= mark && !done.has(mark)) { done.add(mark); track(`short_video_${mark}`, { video_slug: slug }); }
  });
}

const links = (items) => items.map((x) => `<a href="${esc(x.href)}" data-event="${x.event}">${esc(x.label)}</a>`).join("");
const block = (title, html) => (html ? `<h2>${title}</h2><div class="sv-links">${html}</div>` : "");
const pairs = (list) => (list || []).map((t) => String(t).split("|")).filter(([label, href]) => label && /^(\/|https:\/\/)/.test(href || "")).map(([label, href]) => ({ label: label.trim(), href: href.trim() }));

// 靜態分享頁要到下次部署才移除，先清掉頁面上的舊標題、摘要與結構化資料，並要求搜尋引擎不收錄。
function withdraw() {
  document.title = "短影音｜靈元院";
  document.querySelectorAll('meta[name="description"], meta[property^="og:"], script[type="application/ld+json"]').forEach((el) => el.remove());
  const robots = document.createElement("meta"); robots.name = "robots"; robots.content = "noindex"; document.head.append(robots);
  root.innerHTML = '<p>找不到這支短影音，或尚未發布。</p><p><a href="/shorts/">返回全部短影音</a></p>';
}

async function init() {
  if (params.has("preview")) { // 草稿預覽需要管理員登入，等登入狀態回復後再讀取。
    const { auth } = await import("/firebase-config.js");
    await auth.authStateReady();
  }
  let v = null;
  try { v = slug ? await getVideo(slug) : null; } catch (e) {
    console.warn(e);
    // 未發布或已刪除的影片會被規則拒絕；其他錯誤視為暫時性，不移除頁面資訊。
    if (e.code !== "permission-denied") { root.innerHTML = '<p>短影音暫時無法載入，請稍後再試。</p><p><a href="/shorts/">返回全部短影音</a></p>'; return; }
  }
  if (!v) { withdraw(); return; }
  const cats = await categories().catch(() => []);
  const cat = cats.find((c) => c.id === v.category)?.name || "";
  const media = embed(v);
  const originals = [["youtubeUrl", "YouTube"], ["facebookUrl", "Facebook"], ["instagramUrl", "Instagram"]].filter(([k]) => httpsUrl(v[k]));
  const url = `https://lyyuan.tw${pageUrl(slug)}`;
  document.title = `${v.seoTitle || v.title}｜宇色談靈修｜靈元院`;
  root.innerHTML = `
  <nav aria-label="麵包屑" class="sv-meta"><a href="/">首頁</a> › <a href="/shorts/">短影音</a> › ${esc(v.title)}</nav>
  <h1>${esc(v.title)}</h1><p class="sv-meta">${esc([cat, dateOf(v)].filter(Boolean).join("｜"))}${v.status !== "published" ? "｜草稿預覽" : ""}</p>
  <div class="sv-detail"><div>
    <div class="sv-player"><img src="${esc(coverOf(v))}" alt="${esc(v.title)}" width="450" height="800">${media ? '<button type="button" aria-label="播放影片"><span class="sv-play"></span></button>' : ""}</div>
    <p class="sv-meta" id="sv-fallback">${originals.length || media?.kind !== "file" ? `無法播放時，請到原始平台觀看：${originals.map(([k, n]) => `<a href="${esc(v[k])}" target="_blank" rel="noopener"><u>${n}</u></a>`).join("　") || "尚未提供連結"}` : ""}</p>
  </div><div>
    ${v.summary ? `<p class="sv-pre">${esc(v.summary)}</p>` : ""}
    <div class="sv-share"><a class="sv-btn" data-share="facebook" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}">分享到 Facebook</a>
      <a class="sv-btn" data-share="line" target="_blank" rel="noopener" href="https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(url)}">分享到 LINE</a>
      <button type="button" class="sv-btn" data-share="copy">複製網址</button></div>
    ${v.originalPost ? `<h2>原始貼文</h2><p class="sv-pre">${esc(v.originalPost)}</p>` : ""}
    ${v.transcript ? `<h2>影片逐字稿${v.transcriptAuto ? "（自動辨識）" : ""}</h2><p class="sv-pre">${esc(v.transcript)}</p>` : ""}
    ${block("延伸閱讀", links((v.relatedArticles || []).map((a) => ({ label: a.paid ? `${a.title}（贊助會員專屬）` : a.title, href: `/articles.html?id=${encodeURIComponent(a.id)}`, event: a.paid ? "short_video_paid_article_click" : "short_video_article_click" }))))}
    ${block("相關課程", links(pairs(v.courseLinks).map((x) => ({ ...x, event: "short_video_course_click" }))))}
    ${block("相關著作", links(pairs(v.bookLinks).map((x) => ({ ...x, event: "short_video_book_click" }))))}
  </div></div>
  <div id="sv-related" hidden><h2>相關短影音</h2><div class="sv-grid"></div></div>
  <p><a class="sv-btn" href="/shorts/">返回全部短影音</a></p>`;
  root.querySelector(".sv-player button")?.addEventListener("click", () => {
    if (v.status === "published") recordView(slug);
    if (media.kind === "file") {
      const box = root.querySelector(".sv-player"), before = [...box.childNodes];
      const video = Object.assign(document.createElement("video"), { src: media.src, poster: coverOf(v), controls: true, playsInline: true, preload: "metadata" });
      video.setAttribute("aria-label", v.title);
      video.addEventListener("error", () => { box.replaceChildren(...before); root.querySelector("#sv-fallback").textContent = "影片暫時無法播放，請稍後再試。"; }, { once: true });
      watchFile(video); box.replaceChildren(video); video.play().catch(() => {});
      return;
    }
    const frame = document.createElement("iframe");
    frame.src = media.src; frame.title = v.title; frame.allow = "autoplay; encrypted-media; picture-in-picture; web-share"; frame.allowFullscreen = true;
    root.querySelector(".sv-player").replaceChildren(frame);
    if (media.kind === "youtube") watchProgress(frame);
  });
  root.addEventListener("click", async (e) => {
    const share = e.target.closest("[data-share]"), link = e.target.closest("[data-event]");
    if (link) track(link.dataset.event, { video_slug: slug });
    if (!share) return;
    track("short_video_share", { video_slug: slug, method: share.dataset.share });
    if (share.dataset.share === "copy") { try { await navigator.clipboard.writeText(url); share.textContent = "已複製"; } catch { prompt("請複製網址", url); } }
  });
  track("short_video_impression", { video_slug: slug, from: "detail" });
  const related = (await publishedVideos().catch(() => [])).filter((x) => x.slug !== slug && x.category === v.category).sort(newestFirst).slice(0, 4);
  const box = document.getElementById("sv-related");
  box.hidden = !related.length; box.querySelector(".sv-grid").innerHTML = related.map((x) => cardHtml(x, cat)).join("");
}
init();
