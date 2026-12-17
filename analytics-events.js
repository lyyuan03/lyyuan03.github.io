/* 靈元院網站：analytics.js 以外的瀏覽行為事件。由 analytics.js 載入，全部經 window.lyyuanTrack 送出
   （lyyuanTrack 會過濾個資，並依安裝方式改用 gtag 或 GTM）。不讀寫 Firebase、不改變頁面行為。

   zodiac_read_progress   生肖內頁閱讀深度 25／50／75／90（90% 需在頁面停留 15 秒）  zodiac, read_threshold
   member_content_view    點燈專屬全文載入並可閱讀（每頁一次）                     content_type, zodiac
   video_start／video_progress／video_complete  站內有播放控制的 HTML5 影片（不含背景循環短片）
                                                                                 video_provider, video_title, video_percent
   lamp_signup_start      點燈報名表第一次填寫                                    form_id
   文章頁（articles.html?id=）的閱讀深度由 article-insights.js 送出，這裡不重複。 */
(() => {
  "use strict";
  const track = (name, params) => { try { window.lyyuanTrack?.(name, params); } catch { /* 追蹤失敗不影響頁面 */ } };
  const path = location.pathname;
  const zodiac = (path.match(/\/2027-zodiac-([a-z]+)\.html$/) || [])[1] || "";

  // ---------- 生肖內頁閱讀深度 ----------
  if (zodiac) {
    const marks = [25, 50, 75, 90];
    const sent = new Set();
    let visible = 0;
    let since = performance.now();
    const elapsed = () => visible + (document.hidden ? 0 : performance.now() - since);
    const check = () => {
      if (document.hidden) return;
      const main = document.querySelector(".zp-main") || document.body;
      const rect = main.getBoundingClientRect();
      const length = rect.height;
      if (length <= 0) return;
      const pct = Math.max(0, Math.min(100, Math.round(100 * (innerHeight - rect.top) / length)));
      for (const mark of marks) {
        if (pct < mark || sent.has(mark)) continue;
        if (mark === 90 && elapsed() < 15000) continue;
        sent.add(mark);
        track("zodiac_read_progress", { zodiac, read_threshold: mark });
      }
    };
    addEventListener("scroll", check, { passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) visible += performance.now() - since; else since = performance.now();
    });
    setTimeout(check, 15050);
  }

  // ---------- 點燈專屬全文：zodiac-lamp-reader.js 在每次狀態改變時發出 zodiac:content ----------
  let lampViewSent = false;
  document.addEventListener("zodiac:content", (event) => {
    if (lampViewSent || event.detail?.state !== "granted" || !zodiac) return;
    lampViewSent = true;
    track("member_content_view", { content_type: "lamp_zodiac", zodiac });
  });

  // ---------- 站內 HTML5 影片（有 controls 的才算；背景循環短片不追蹤） ----------
  const videoTitle = (video) => (video.dataset.title || video.getAttribute("aria-label") || video.title
    || (video.currentSrc || video.src || "").split("/").pop().split("?")[0] || "video").slice(0, 80);
  const watched = new WeakMap();
  document.addEventListener("play", (event) => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || !video.controls) return;
    if (!watched.has(video)) {
      watched.set(video, new Set());
      track("video_start", { video_provider: "html5", video_title: videoTitle(video) });
    }
  }, true);
  document.addEventListener("timeupdate", (event) => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || !video.controls || !watched.has(video) || !video.duration) return;
    const pct = Math.floor(100 * video.currentTime / video.duration);
    const sent = watched.get(video);
    for (const mark of [25, 50, 75]) {
      if (pct >= mark && !sent.has(mark)) {
        sent.add(mark);
        track("video_progress", { video_provider: "html5", video_title: videoTitle(video), video_percent: mark });
      }
    }
  }, true);
  document.addEventListener("ended", (event) => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || !video.controls || !watched.has(video)) return;
    const sent = watched.get(video);
    if (sent.has(100)) return;
    sent.add(100);
    track("video_complete", { video_provider: "html5", video_title: videoTitle(video), video_percent: 100 });
  }, true);

  // ---------- 點燈報名表：第一次填寫（送出與成功由 preview-vokdayja/app.js 送出） ----------
  if (path.startsWith("/preview-vokdayja/")) {
    const form = document.getElementById("form");
    if (form) {
      const start = () => track("lamp_signup_start", { form_id: "lamp-116-dingwei" });
      form.addEventListener("input", start, { once: true });
    }
  }
})();
