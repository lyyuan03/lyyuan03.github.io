/* 十二生肖選擇區：共用觸控按下回饋，以及三個導覽事件的 GA4 追蹤。
   只由 2027-zodiac.html 與十二個生肖頁載入。不讀寫 Firebase、不影響連結的預設行為。

   GA4 事件（經 analytics.js 建立的 gtag 送出；沒有 gtag 時改推入 dataLayer）：
   - zodiac_overview_select   總覽頁點選生肖          zodiac_to, link_location
   - zodiac_back_to_overview  生肖頁回到總覽          zodiac_from, link_location
   - zodiac_switch            生肖頁換看其他生肖      zodiac_from, zodiac_to, link_location
   link_location：picker（生肖索引）、prev、next、switch_home（底部總覽按鈕）、top_nav（頁首導覽）、other */
(() => {
  document.addEventListener("pointerdown", (e) => {
    const el = e.target.closest?.(".zm-item");
    if (!el || e.pointerType === "mouse") return;
    el.classList.add("zm-pressed");
    const clear = () => el.classList.remove("zm-pressed");
    el.addEventListener("pointerup", clear, { once: true });
    el.addEventListener("pointercancel", clear, { once: true });
    el.addEventListener("pointerleave", clear, { once: true });
  }, { passive: true });

  const SLUGS = ["rat", "ox", "tiger", "rabbit", "dragon", "snake", "horse", "goat", "monkey", "rooster", "dog", "pig"];
  const slugOf = (path) => {
    const m = /\/2027-zodiac-([a-z]+)\.html$/.exec(path);
    return m && SLUGS.includes(m[1]) ? m[1] : null;
  };
  const isOverview = (path) => /\/2027-zodiac\.html$/.test(path);
  const here = location.pathname;
  const fromZodiac = slugOf(here);
  if (!fromZodiac && !isOverview(here)) return;

  const send = (name, params) => {
    try {
      if (typeof window.gtag === "function") window.gtag("event", name, params);
      else (window.dataLayer = window.dataLayer || []).push({ event: name, ...params });
    } catch { /* 追蹤失敗不影響導覽 */ }
  };
  const locationOf = (a) => {
    if (a.closest(".zm-picker")) return "picker";
    if (a.closest(".zp-crumb")) return "top_nav";
    if (a.classList.contains("zr-switch-prev")) return "prev";
    if (a.classList.contains("zr-switch-next")) return "next";
    if (a.closest(".zr-switch")) return "switch_home";
    return "other";
  };

  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a) return;
    let url;
    try { url = new URL(a.href, location.href); } catch { return; }
    if (url.origin !== location.origin) return;
    const to = slugOf(url.pathname);
    const link_location = locationOf(a);
    if (isOverview(here) && to) send("zodiac_overview_select", { zodiac_to: to, link_location });
    else if (fromZodiac && isOverview(url.pathname)) send("zodiac_back_to_overview", { zodiac_from: fromZodiac, link_location });
    else if (fromZodiac && to && to !== fromZodiac) send("zodiac_switch", { zodiac_from: fromZodiac, zodiac_to: to, link_location });
  }, true);
})();
