(() => {
  "use strict";

  window.dataLayer = window.dataLayer || [];

  // 個資防線：GA4 不得收到 Email、電話、姓名、會員識別碼或私人內容。
  const PII_KEYS = /^(email|gmail|mail|phone|tel|mobile|name|full_name|uid|user_id|member_id|address)$/i;
  const EMAIL = /[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}/gi;
  // 手機（09xx…，可含 +886 與分隔符號）與「有分隔符號」的市話；不比對無分隔的長數字，避免誤遮商品或文章編號。
  const PHONE = /(?:\+?886[-\s]?|\b0)9\d{2}[-\s]?\d{3}[-\s]?\d{3}\b|\(?\b0\d{1,2}\)?[-\s]\d{3,4}[-\s]?\d{4}\b/g;
  const URL_KEY = /(_url|^url|^page_path|^page_location|^page_referrer)$/i;
  const KEEP_QUERY = ["id", "category", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  const cleanUrl = (value) => {
    try {
      const url = new URL(value, location.href);
      if (url.protocol === "mailto:") return "mailto";
      if (url.protocol === "tel:") return "tel";
      const kept = new URLSearchParams();
      for (const key of KEEP_QUERY) if (url.searchParams.has(key)) kept.set(key, url.searchParams.get(key));
      const query = kept.toString();
      return url.origin + url.pathname + (query ? `?${query}` : "");
    } catch { return ""; }
  };
  const cleanValue = (key, value) => {
    if (typeof value !== "string") return value;
    if (URL_KEY.test(key)) return cleanUrl(value).replace(EMAIL, "[redacted]").slice(0, 100);
    return value.replace(EMAIL, "[redacted]").replace(PHONE, "[redacted]").slice(0, 100);
  };
  const sanitize = (parameters) => Object.fromEntries(Object.entries(parameters || {})
    .filter(([key, value]) => !PII_KEYS.test(key) && value !== undefined && value !== null && value !== "")
    .map(([key, value]) => [key, cleanValue(key, value)]));
  const usesGtm = () => /^GTM-[A-Z0-9]+$/i.test(String((window.LYY_ANALYTICS_CONFIG || {}).gtmId || "").trim());

  // 直接安裝 GA4（gtag.js）時，gtag.js 只處理 gtag() 指令，不會送出推入 dataLayer 的一般物件，
  // 因此必須改用 gtag("event")。只有使用 GTM 容器時才推入 dataLayer，由 GTM 觸發條件轉送。
  const push = (event, parameters = {}) => {
    const params = sanitize(parameters);
    if (!usesGtm() && typeof window.gtag === "function") {
      window.gtag("event", event, params);
      return;
    }
    window.dataLayer.push({
      event,
      page_path: cleanUrl(location.href).replace(location.origin, ""),
      page_title: document.title,
      ...params
    });
  };

  window.lyyuanTrack = push;

  const loadScript = (src, id, type = "") => {
    if (id && document.getElementById(id)) return;
    const script = document.createElement("script");
    script.async = true;
    script.src = src;
    if (type) script.type = type;
    if (id) script.id = id;
    document.head.appendChild(script);
  };

  // article/*.html 轉址頁會先記下原始來源再跳到 articles.html；在這裡還原，避免搜尋與社群來源被記成站內轉址。
  const restoredEntryReferrer = () => {
    try {
      const raw = sessionStorage.getItem("lyyuan-entry-ref");
      if (!raw) return null;
      sessionStorage.removeItem("lyyuan-entry-ref");
      const entry = JSON.parse(raw);
      if (!entry || Date.now() - Number(entry.t) > 15000) return null;
      const referrer = new URL(document.referrer || "about:blank", location.href);
      if (referrer.origin !== location.origin || referrer.pathname !== entry.from) return null;
      return typeof entry.ref === "string" ? entry.ref : null;
    } catch { return null; }
  };

  const loadGoogleAnalytics = () => {
    const config = window.LYY_ANALYTICS_CONFIG || {};
    const gtmId = String(config.gtmId || "").trim();
    const measurementId = String(config.measurementId || "").trim();

    if (/^GTM-[A-Z0-9]+$/i.test(gtmId)) {
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      loadScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`, "lyyuan-gtm");
      return;
    }

    if (/^G-[A-Z0-9]+$/i.test(measurementId)) {
      window.gtag = function gtag() { window.dataLayer.push(arguments); };
      window.gtag("js", new Date());
      const pageConfig = { send_page_view: true, transport_type: "beacon" };
      const entry = restoredEntryReferrer();
      if (entry !== null) pageConfig.page_referrer = entry;
      if (/admin/i.test(location.pathname)) pageConfig.traffic_type = "internal";
      window.gtag("config", measurementId, pageConfig);
      loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`, "lyyuan-gtag");
    }
  };

  const normalizeText = (value) => String(value || "").replace(/\s+/g, " ").trim().slice(0, 120);

  const SOCIAL_PLATFORMS = [
    [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, "facebook"],
    [/(^|\.)instagram\.com$/, "instagram"],
    [/(^|\.)youtube\.com$|^youtu\.be$/, "youtube"],
    [/^t\.me$|^telegram\.me$/, "telegram"],
    [/^open\.spotify\.com$/, "spotify"],
    [/^podcasts\.apple\.com$/, "apple_podcasts"],
    [/(^|\.)line\.me$/, "line"],
    [/(^|\.)threads\.net$|(^|\.)threads\.com$/, "threads"],
    [/^x\.com$|(^|\.)twitter\.com$/, "x"]
  ];
  const socialPlatform = (host) => SOCIAL_PLATFORMS.find(([pattern]) => pattern.test(host))?.[1] || "";
  const COLLAB_CATEGORIES = new Set([
    "media_interview", "podcast_video", "publishing", "brand_collab",
    "aesthetics_goods", "wellness_brand", "lecture_education", "culture_arts", "general"
  ]);

  const classifyLink = (anchor) => {
    const rawHref = anchor.getAttribute("href") || "";
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:")) return null;

    let url;
    try { url = new URL(anchor.href, location.href); } catch { return null; }

    const text = normalizeText(anchor.dataset.analyticsLabel || anchor.getAttribute("aria-label") || anchor.textContent);
    const context = normalizeText(anchor.closest("article, section, .card, .book-rec")?.querySelector("h1,h2,h3,h4,h5")?.textContent) || text;
    const host = url.hostname.replace(/^www\./, "");
    const path = url.pathname.toLowerCase();
    const isExternal = url.origin !== location.origin;
    const protocol = url.protocol;

    // 合作洽詢意圖（實際送出洽詢前的點擊）。每次點擊只送這一個事件。
    // 觸發：data-analytics-intent="collaboration"、連到 /collaboration/，或主旨含「合作」的 email。
    // data-collab-category 須為八個審核類別之一，未標示或不明值為 general。
    const intentHost = anchor.closest("[data-analytics-intent]");
    const isCollaborationPath = !isExternal && /^\/collaboration(\/|\.html|$)/.test(path);
    let mailSubject = "";
    if (protocol === "mailto:") {
      try { mailSubject = decodeURIComponent(url.searchParams.get("subject") || ""); }
      catch { mailSubject = String(url.searchParams.get("subject") || ""); }
    }
    if (intentHost?.dataset.analyticsIntent === "collaboration" || isCollaborationPath || /合作/.test(mailSubject)) {
      const rawCategory = String(anchor.closest("[data-collab-category]")?.dataset.collabCategory || "general");
      const category = COLLAB_CATEGORIES.has(rawCategory) ? rawCategory : "general";
      const method = protocol === "mailto:" ? "email" : isCollaborationPath ? "collaboration_page" : isExternal ? "external" : "internal";
      return { event: "collaboration_inquiry_intent", parameters: { collab_category: category, contact_method: method, link_text: text, link_url: url.href, button_location: location.pathname } };
    }

    if (protocol === "mailto:" || protocol === "tel:") {
      return { event: "contact_click", parameters: { contact_method: protocol === "mailto:" ? "email" : "phone", link_text: text, button_location: location.pathname } };
    }

    if (host === "books.com.tw" || host.endsWith(".books.com.tw")) {
      return { event: "click_books_com_tw", parameters: { book_name: context, link_text: text, link_url: url.href, destination_platform: "books.com.tw", button_location: location.pathname } };
    }

    if (location.pathname.endsWith("/books.html") && (/購書|購買|簽名書|預購/.test(text) || isExternal)) {
      return { event: "click_books_buy", parameters: { book_name: context, link_text: text, link_url: url.href, destination_platform: host, button_location: location.pathname } };
    }

    if (path.endsWith("/books.html") && !location.pathname.endsWith("/books.html")) {
      return { event: "books_page_click", parameters: { link_text: text, link_url: url.href, button_location: location.pathname } };
    }

    // 十二生肖頁之間的導覽由 zodiac-picker.js 送出 zodiac_* 事件，這裡不重複
    const zodiacPage = /\/2027-zodiac(-[a-z]+)?\.html$/;
    if (!isExternal && zodiacPage.test(path) && zodiacPage.test(location.pathname)) return null;

    const pageType = pageTypeOf(location.pathname);
    const zodiac = (location.pathname.match(/\/2027-zodiac-([a-z]+)\.html$/) || [])[1] || "";

    if (!isExternal && /^\/(preview-vokdayja\/|niandian\.html|lamp-116\/)/.test(path)) {
      return { event: "lamp_cta_click", parameters: { link_text: text, link_url: url.href, link_location: anchor.closest("nav") ? "nav" : pageType, zodiac } };
    }

    const memberVideo = anchor.closest("#member-video-grid");
    if (memberVideo && /youtube\.com|youtu\.be/.test(host)) {
      const videoId = url.searchParams.get("v") || (host === "youtu.be" ? url.pathname.slice(1) : "");
      return { event: "member_video_open", parameters: { video_id: videoId.slice(0, 20), content_type: "member_video" } };
    }

    const articleId = !isExternal && (path.endsWith("/articles.html") ? url.searchParams.get("id") : (path.match(/^\/article\/([\w-]+)\.html$/) || [])[1]);
    const currentArticle = new URLSearchParams(location.search).get("id");
    if (articleId && articleId !== currentArticle) {
      return { event: "article_select", parameters: { article_id: articleId.slice(0, 100), link_location: pageType } };
    }

    if (/課程/.test(text)) return { event: "click_course", parameters: { link_text: text, link_url: url.href } };
    if (/會員|登入/.test(text)) return { event: "click_membership", parameters: { link_text: text, link_url: url.href } };
    if (/報名|法會|活動/.test(text) || host === "beclass.com") return { event: "click_event_registration", parameters: { link_text: text, link_url: url.href, destination_platform: host } };
    const social = socialPlatform(host);
    if (social) return { event: "social_click", parameters: { social_platform: social, link_text: text, link_url: url.href, button_location: location.pathname } };
    if (isExternal) return { event: "click_external_link", parameters: { link_text: text, link_url: url.href, destination_domain: host } };
    if (pageType === "home") {
      const section = normalizeText(anchor.closest("section,header,nav,footer")?.querySelector("h1,h2,h3")?.textContent || anchor.closest("section,header,nav,footer")?.id || "").slice(0, 40);
      return { event: "home_click", parameters: { link_text: text, link_url: url.href, link_location: anchor.closest(".global-site-nav") ? "nav" : (section || "main") } };
    }
    return null;
  };

  function pageTypeOf(pathname) {
    if (pathname === "/" || pathname.endsWith("/index.html")) return "home";
    if (pathname.endsWith("/articles.html")) return new URLSearchParams(location.search).get("id") ? "article" : "articles_list";
    if (/\/2027-zodiac\.html$/.test(pathname)) return "zodiac_overview";
    if (/\/2027-zodiac-[a-z]+\.html$/.test(pathname)) return "zodiac";
    if (pathname.endsWith("/niandian.html") || pathname.startsWith("/preview-vokdayja/")) return "lamp";
    if (pathname.startsWith("/courses/")) return "course";
    if (pathname.endsWith("/books.html")) return "books";
    return "other";
  }

  const installLatestBookFeature = () => {
    if (!location.pathname.endsWith("/books.html")) return;
    if (document.getElementById("latest-book-2026")) return;

    const target = document.querySelector("section.sec#books");
    if (!target) return;

    const style = document.createElement("style");
    style.id = "latest-book-2026-style";
    style.textContent = `
      #latest-book-2026{position:relative;padding:58px 0 54px;background:linear-gradient(180deg,#0b100c,#070a07);border-top:1px solid rgba(197,162,111,.22);border-bottom:1px solid rgba(197,162,111,.24);color:#f5f0e8;overflow:hidden}
      #latest-book-2026:before{content:'';position:absolute;inset:0;background:radial-gradient(circle at 50% 0,rgba(197,162,111,.09),transparent 46%);pointer-events:none}
      #latest-book-2026 .latest-book-wrap{position:relative;z-index:1;max-width:1120px;margin:auto;padding:0 24px}
      #latest-book-2026 .latest-book-head{text-align:center;max-width:820px;margin:0 auto 28px}
      #latest-book-2026 .latest-book-kicker{font-family:var(--en);font-size:12px;letter-spacing:.42em;color:#c5a26f;margin-bottom:8px}
      #latest-book-2026 h2{font-family:var(--serif);font-size:34px;font-weight:400;letter-spacing:.12em;color:#efd29d;line-height:1.5;margin:0 0 8px}
      #latest-book-2026 .latest-book-sub{font-family:var(--serif);font-size:16px;letter-spacing:.08em;color:rgba(245,240,232,.66);line-height:1.9}
      #latest-book-2026 .latest-book-media{max-width:1040px;margin:0 auto;border:1px solid rgba(197,162,111,.34);background:#030503;box-shadow:0 26px 64px rgba(0,0,0,.44);overflow:hidden;display:flex;flex-direction:column;align-items:stretch}
      #latest-book-2026 .latest-book-youtube{order:2;display:block;width:100%;height:auto;aspect-ratio:16/9;background:#000;border:0;border-top:1px solid rgba(197,162,111,.26)}
      #latest-book-2026 .latest-book-fallback{order:1;display:block!important;position:relative;width:100%;background:#050605;overflow:hidden}
      #latest-book-2026 .latest-book-fallback img{display:block;width:100%;height:auto;aspect-ratio:1920/755;object-fit:cover}
      #latest-book-2026 .latest-book-fallback-badge{position:absolute;left:18px;bottom:16px;padding:7px 11px;border:1px solid rgba(217,183,119,.44);background:rgba(5,7,5,.78);backdrop-filter:blur(10px);font-size:11px;letter-spacing:.14em;color:rgba(245,240,232,.78)}
      #latest-book-2026 .latest-book-actions{display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-top:24px}
      #latest-book-2026 .latest-book-button{display:inline-flex;align-items:center;justify-content:center;min-width:250px;padding:14px 34px;border:1px solid rgba(217,183,119,.72);background:linear-gradient(135deg,#a58254,#c5a26f,#a58254);color:#171109;font-family:var(--serif);font-size:15px;letter-spacing:.16em;box-shadow:0 12px 28px rgba(0,0,0,.28);transition:transform .25s ease,box-shadow .25s ease,filter .25s ease}
      #latest-book-2026 .latest-book-button:hover{transform:translateY(-3px);box-shadow:0 16px 34px rgba(0,0,0,.38);filter:brightness(1.05)}
      .works .era.latest-era .era-year{color:#9b7242}
      .works .era.latest-era .era-book img{width:62px;height:93px;border-color:rgba(165,130,84,.52);box-shadow:0 10px 24px rgba(73,48,24,.22),0 0 0 1px rgba(197,162,111,.08)}
      .works .era.latest-era .era-book span{color:#4d3823;font-weight:500}
      @media(max-width:960px){
        .works .era.latest-era .era-book img{width:84px;height:120px;box-shadow:0 10px 22px rgba(73,48,24,.18),0 0 0 1px rgba(197,162,111,.10)}
      }
      @media(max-width:820px){
        #latest-book-2026{padding:44px 0 46px}
        #latest-book-2026 .latest-book-wrap{padding:0 16px}
        #latest-book-2026 .latest-book-head{margin-bottom:22px}
        #latest-book-2026 h2{font-size:29px;letter-spacing:.08em}
        #latest-book-2026 .latest-book-sub{font-size:15px}
        #latest-book-2026 .latest-book-media{max-width:430px;border-radius:8px}
        #latest-book-2026 .latest-book-youtube{aspect-ratio:16/9;max-height:none}
        #latest-book-2026 .latest-book-fallback img{display:block;width:100%;max-width:100%;height:auto;min-height:0;aspect-ratio:auto;object-fit:contain;margin:0}
        #latest-book-2026 .latest-book-fallback-badge{left:12px;bottom:10px;font-size:10px}
        #latest-book-2026 .latest-book-button{width:100%;max-width:360px;min-width:0;padding:14px 20px}
      }
    `;
    document.head.appendChild(style);

    const section = document.createElement("section");
    section.id = "latest-book-2026";
    section.setAttribute("aria-label", "2026 新書《我在人間的元神覺醒》");
    section.innerHTML = `
      <div class="latest-book-wrap">
        <div class="latest-book-head">
          <div class="latest-book-kicker">2026 NEW RELEASE</div>
          <h2>《我在人間的元神覺醒》</h2>
          <p class="latest-book-sub">宇色最新靈修著作｜新書形象影片</p>
        </div>
        <div class="latest-book-media">
          <iframe class="latest-book-youtube" src="https://www.youtube-nocookie.com/embed/TFdGqhJZKOw?rel=0&modestbranding=1" title="《我在人間的元神覺醒》新書宣傳影片" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
          <a class="latest-book-fallback" href="https://www.books.com.tw/products/0011060075?sloc=main" target="_blank" rel="noopener noreferrer" aria-label="前往博客來預購《我在人間的元神覺醒》">
            <img id="latest-book-2026-banner-image" alt="《我在人間的元神覺醒》2026 新書 Banner" loading="eager">
            <span class="latest-book-fallback-badge">NEW BOOK · 2026</span>
          </a>
        </div>
        <div class="latest-book-actions">
          <a class="latest-book-button" href="https://www.books.com.tw/products/0011060075?sloc=main" target="_blank" rel="noopener noreferrer">前往博客來立即預購</a>
        </div>
      </div>`;

    target.insertAdjacentElement("afterend", section);

    const bannerImage = section.querySelector("#latest-book-2026-banner-image");
    const bannerParts = [
      "/assets/latest-book-2026-banner-avif-01.txt?v=20260807-0950",
      "/assets/latest-book-2026-banner-avif-02.txt?v=20260807-0950",
      "/assets/latest-book-2026-banner-avif-03.txt?v=20260807-0950",
      "/assets/latest-book-2026-banner-avif-04.txt?v=20260807-0950",
      "/assets/latest-book-2026-banner-avif-05.txt?v=20260807-0950",
      "/assets/latest-book-2026-banner-avif-06.txt?v=20260807-0950"
    ];

    Promise.all(bannerParts.map((url) => fetch(url, { cache: "no-store" }).then((response) => {
      if (!response.ok) throw new Error(`Banner load failed: ${response.status}`);
      return response.text();
    })))
      .then((parts) => {
        const cleanBase64 = parts.join("").replace(/\s+/g, "").trim();
        bannerImage.src = `data:image/avif;base64,${cleanBase64}`;
      })
      .catch(() => {
        bannerImage.alt = "《我在人間的元神覺醒》2026 新書 Banner 載入失敗";
      });

  };

  const upgradeLatestBookTimeline = () => {
    if (!location.pathname.endsWith("/books.html")) return;
    const timeline = document.getElementById("worksGrid");
    if (!timeline) return;
    const era2026 = Array.from(timeline.querySelectorAll(".era")).find((era) => era.querySelector(".era-year")?.textContent.trim() === "2026");
    if (!era2026) return;

    era2026.classList.add("latest-era");
    const books = era2026.querySelector(".era-books");
    if (!books) return;
    books.innerHTML = `
      <a class="era-book" href="https://www.books.com.tw/products/0011060075?sloc=main" target="_blank" rel="noopener noreferrer" aria-label="查看《我在人間的元神覺醒》">
        <img src="https://www.books.com.tw/img/001/106/00/0011060075.jpg" alt="《我在人間的元神覺醒》書封">
        <span>我在人間的元神覺醒</span>
      </a>`;
  };

  const fixBookCovers = () => {
    if (!location.pathname.endsWith("/books.html")) return;

    const repair = (root = document) => {
      root.querySelectorAll?.('img[src^="https://www.books.com.tw/img/"]').forEach((image) => {
        if (image.dataset.coverProxyApplied === "1") return;
        const original = image.getAttribute("src");
        if (!original) return;
        image.dataset.coverProxyApplied = "1";
        image.referrerPolicy = "no-referrer";
        image.loading = "lazy";
        image.src = `https://wsrv.nl/?url=${encodeURIComponent(original)}&w=480&output=webp&q=88`;
        image.addEventListener("error", () => {
          if (image.dataset.coverFallbackApplied === "1") return;
          image.dataset.coverFallbackApplied = "1";
          image.src = `https://images.weserv.nl/?url=${encodeURIComponent(original)}&w=480&output=jpg&q=88`;
        }, { once: true });
      });
    };

    repair();
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => mutation.addedNodes.forEach((node) => {
        if (node.nodeType === 1) repair(node);
      }));
    });
    observer.observe(document.body, { childList: true, subtree: true });
  };

  // 已停用：books 頁的 page_view 已涵蓋 view_books_page；文章頁改由 article-insights.js 送出
  // article_view 與 article_read_progress（含 90%），避免修好送出方式後與既有事件重複計算。
  const trackPageType = () => {};
  const trackReading = () => {};
  const loadSponsorCheckout = () => {
    if (!location.pathname.endsWith("/articles.html")) return;
    if (!new URLSearchParams(location.search).has("id")) return;
    loadScript("/sponsor-checkout.js?v=20261122-grace-1", "lyyuan-sponsor-checkout", "module");
  };

  document.addEventListener("click", (event) => {
    const loginButton = event.target.closest("#member-login-button,[data-member-login]");
    if (loginButton) push("member_login", { button_text: normalizeText(loginButton.textContent), button_location: location.pathname });
    const anchor = event.target.closest("a[href]");
    if (!anchor) return;
    const tracking = classifyLink(anchor);
    if (tracking) push(tracking.event, tracking.parameters);
  }, true);

  loadGoogleAnalytics();

  // 其他程式在本檔載入前送出的事件（例如登入成功）
  const pending = Array.isArray(window.lyyuanPending) ? window.lyyuanPending.splice(0) : [];
  for (const [event, parameters] of pending) push(event, parameters);
  window.lyyuanPending = { push: ([event, parameters]) => push(event, parameters) };

  const init = () => {
    installLatestBookFeature();
    upgradeLatestBookTimeline();
    fixBookCovers();
    trackPageType();
    trackReading();
    loadSponsorCheckout();
    loadScript("/analytics-events.js?v=20261202-1", "lyyuan-analytics-events");
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
