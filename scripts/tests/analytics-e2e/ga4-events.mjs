// 全站 GA4 事件瀏覽器測試（不連正式資料、不送正式 GA）。
// 用法：node ga4-events.mjs <網站根網址> <Chrome 路徑> [--network] [--auth-emulator]
//   預設：記錄頁面發出的 gtag("event") 指令（gtag.js 無法載入的環境也能執行）。
//   --network：另外攔截送往 Google Analytics 的 collect 請求並解析，記錄後一律中止。
//   --auth-emulator：用 Firebase Auth 模擬器（demo 專案）測「登入成功」事件。
// 報名頁送往 script.google.com 的所有請求一律攔截並回傳假資料，絕不寫入正式報名表。
import puppeteer from "puppeteer-core";

const [base, chrome] = process.argv.slice(2);
const network = process.argv.includes("--network");
const authEmu = process.argv.includes("--auth-emulator");
const results = [];
const ok = (name, pass, detail = "") => results.push([pass ? "PASS" : "FAIL", name, typeof detail === "string" ? detail : JSON.stringify(detail)]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TEST_PII = { name: "測試王小明", email: "qa.tester.pii@gmail.com", phone: "0912345678" };

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844 });
page.on("pageerror", (e) => console.log("頁面錯誤：", e.message.slice(0, 200)));

// ---- 第 1 層：gtag 指令 ----
const commands = [];
await page.exposeFunction("__recGtag", (json) => commands.push(JSON.parse(json)));
await page.evaluateOnNewDocument(() => {
  const dl = window.dataLayer = window.dataLayer || [];
  const push = dl.push.bind(dl);
  dl.push = function (...items) {
    for (const item of items) {
      try {
        if (item && typeof item === "object" && item.length !== undefined && (item[0] === "event" || item[0] === "config")) {
          window.__recGtag(JSON.stringify({ cmd: item[0], name: item[1], params: item[2] || {}, page: location.pathname }));
        } else if (item && typeof item === "object" && item.event && !String(item.event).startsWith("gtm.")) {
          window.__recGtag(JSON.stringify({ cmd: "dataLayerObject", name: item.event, params: item, page: location.pathname }));
        }
      } catch { /* 記錄失敗不影響頁面 */ }
    }
    return push(...items);
  };
});

// ---- 第 2 層：網路請求（collect） ----
const hits = [];
const rawCollect = [];
await page.setRequestInterception(true);
page.on("request", async (req) => {
  const url = new URL(req.url());
  if (/(^|\.)google-analytics\.com$|analytics\.google\.com$/.test(url.hostname) && url.pathname.endsWith("/collect")) {
    if (network) {
      const body = String(req.postData() || "");
      rawCollect.push(url.search + "\n" + body);
      const lines = body.trim() ? body.split("\n") : [""];
      for (const line of lines) {
        const merged = new URLSearchParams(url.search);
        for (const [k, v] of new URLSearchParams(line)) merged.set(k, v);
        const params = {};
        for (const [k, v] of merged) if (k.startsWith("ep.") || k.startsWith("epn.")) params[k.replace(/^epn?\./, "")] = v;
        hits.push({ name: merged.get("en"), params, dl: merged.get("dl") || "", dr: merged.get("dr") || "" });
      }
    }
    return req.abort(); // 不送進正式 GA
  }
  if (url.hostname === "script.google.com" || url.hostname.endsWith(".googleusercontent.com")) {
    // 報名後端一律以假資料回應
    if (req.method() === "POST") return req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ ok: true, id: "QA-TEST-0001", totals: { computable: 1200, pending: false } }) });
    return req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: "{}" });
  }
  if (authEmu && url.pathname === "/firebase-config.js") {
    let src = await (await fetch(`${base}/firebase-config.js`)).text();
    src = src.replace(/projectId:\s*"[^"]+"/, 'projectId: "demo-zodiac"');
    src += `\nimport { connectAuthEmulator as __cae } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";\nimport { connectFirestoreEmulator as __cfe } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";\nif (!globalThis.__emu) { globalThis.__emu = true; try { __cae(auth, "http://127.0.0.1:9099", { disableWarnings: true }); } catch {} try { __cfe(db, "127.0.0.1", 8080); } catch {} }\n`;
    return req.respond({ status: 200, contentType: "text/javascript; charset=utf-8", body: src });
  }
  if (!authEmu && /firebaseio|googleapis\.com|identitytoolkit|securetoken/.test(url.hostname)) return req.abort(); // 不連正式 Firebase
  req.continue();
});

const events = (name, since = 0) => commands.slice(since).filter((c) => c.cmd === "event" && c.name === name);
const netHits = (name) => hits.filter((h) => h.name === name);
const goto = async (path, opts = {}) => { await page.goto(`${base}${path}`, { waitUntil: "load", ...opts }); await wait(network ? 2500 : 600); };
// 點擊後不離開頁面：在連結本身加上阻止跳頁（追蹤在 document 擷取階段，會先執行）
const clickNoNav = (selector) => page.evaluate((sel) => {
  const a = document.querySelector(sel);
  if (!a) return false;
  a.addEventListener("click", (e) => e.preventDefault(), { once: true });
  a.click();
  return true;
}, selector);
const inject = (html) => page.evaluate((h) => { const d = document.createElement("div"); d.id = "qa-inject"; d.innerHTML = h; document.querySelector("main")?.append(d) || document.body.append(d); }, html);

// 1 送出方式：lyyuanTrack 在 gtag 模式下改用 gtag("event")
await goto("/2027-zodiac.html");
let mark = commands.length;
await page.evaluate(() => window.lyyuanTrack("qa_probe_track", { probe: "1" }));
ok("送出方式：lyyuanTrack 產生 gtag('event') 指令", events("qa_probe_track", mark).length === 1, "");
ok("送出方式：不再推入 dataLayer 一般物件", !commands.slice(mark).some((c) => c.cmd === "dataLayerObject" && c.name === "qa_probe_track"), "");

// 2 個資過濾
mark = commands.length;
await page.evaluate((pii) => window.lyyuanTrack("qa_probe_pii", {
  email: pii.email, user_id: "abc123", name: pii.name, phone: pii.phone,
  note: `聯絡 ${pii.email} 或 ${pii.phone}`, link_url: `https://lyyuan.tw/articles.html?id=a1&email=${pii.email}&token=xyz`
}), TEST_PII);
const pii = events("qa_probe_pii", mark)[0]?.params || {};
ok("個資：email、user_id、name、phone 欄位不送出", !("email" in pii) && !("user_id" in pii) && !("name" in pii) && !("phone" in pii), pii);
ok("個資：文字中的 Email 與手機號碼被遮蔽", pii.note === "聯絡 [redacted] 或 [redacted]", pii.note);
const pv2 = await page.evaluate(() => { const before = []; const saved = window.gtag; window.gtag = (...a) => before.push(a); window.lyyuanTrack("qa_probe_ids", { note: "市話 02-2345-6789、手機 0912 345 678、商品 0011060075、文章 20261006", link_url: "https://www.books.com.tw/products/0011060075?sloc=main" }); window.gtag = saved; return before[0]?.[2]; });
ok("個資：電話遮蔽不誤傷商品與文章編號", pv2?.note === "市話 [redacted]、手機 [redacted]、商品 0011060075、文章 20261006" && pv2?.link_url === "https://www.books.com.tw/products/0011060075", pv2);
ok("個資：網址只保留 id 與 utm 參數", pii.link_url === "https://lyyuan.tw/articles.html?id=a1", pii.link_url);

// 3 生肖頁：點燈 CTA、生肖間導覽不重複、閱讀深度、專屬全文
await goto("/2027-zodiac-dog.html");
mark = commands.length;
await clickNoNav(".zp-gated-link");
const lamp = events("lamp_cta_click", mark);
ok("點燈活動點擊：lamp_cta_click（生肖頁）", lamp.length === 1 && lamp[0].params.link_location === "zodiac" && lamp[0].params.zodiac === "dog", lamp);
mark = commands.length;
await clickNoNav('a[href="/2027-zodiac.html"]');
ok("生肖頁回總覽：analytics.js 不另送事件（由 zodiac-picker.js 負責）", commands.slice(mark).filter((c) => c.cmd === "event").length === 0, commands.slice(mark));
mark = commands.length;
await page.evaluate(() => { document.dispatchEvent(new CustomEvent("zodiac:content", { detail: { state: "signedOut" } })); document.dispatchEvent(new CustomEvent("zodiac:content", { detail: { state: "granted" } })); document.dispatchEvent(new CustomEvent("zodiac:content", { detail: { state: "granted" } })); });
const mcv = events("member_content_view", mark);
ok("會員限定內容開啟：member_content_view 只在可閱讀時送一次", mcv.length === 1 && mcv[0].params.content_type === "lamp_zodiac" && mcv[0].params.zodiac === "dog", mcv);
mark = commands.length;
await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
await wait(16500);
await page.evaluate(() => { scrollTo(0, document.body.scrollHeight - 10); dispatchEvent(new Event("scroll")); });
await wait(300);
const prog = events("zodiac_read_progress", mark).map((c) => c.params.read_threshold);
ok("生肖頁閱讀深度：25／50／75／90 各一次（90 需停留 15 秒）", JSON.stringify(prog) === "[25,50,75,90]", prog);

// 4 首頁點擊、文章點擊（以測試連結觸發分類，不依賴資料庫）
await goto("/index.html");
await inject('<a id="qa-article" href="/articles.html?id=qa-article-id">測試文章</a><a id="qa-static" href="/article/jitong-leader-discernment.html">靜態文章</a><a id="qa-courses" href="/courses/">課程總覽</a>');
mark = commands.length;
await clickNoNav("#qa-article");
await clickNoNav("#qa-static");
const sel = events("article_select", mark);
ok("文章點擊：article_select（首頁，兩種網址）", sel.length === 2 && sel[0].params.article_id === "qa-article-id" && sel[1].params.article_id === "jitong-leader-discernment" && sel.every((e) => e.params.link_location === "home"), sel);
mark = commands.length;
await clickNoNav("#qa-courses");
const course = commands.slice(mark).filter((c) => c.cmd === "event");
ok("首頁點擊：課程連結送 click_course 一次，不重複送 home_click", course.length === 1 && course[0].name === "click_course", course);
mark = commands.length;
await clickNoNav('.global-site-nav a[href="/niandian.html"]');
const navLamp = events("lamp_cta_click", mark);
ok("點燈活動點擊：導覽列年度點燈 → lamp_cta_click（nav）", navLamp.length === 1 && navLamp[0].params.link_location === "nav", navLamp);
mark = commands.length;
await inject('<a id="qa-about" href="/membership.html">關於會員制度</a><a id="qa-misc" href="/dizhi.html">奠基法會說明</a>');
await clickNoNav("#qa-about");
await clickNoNav("#qa-misc");
const homeEv = commands.slice(mark).filter((c) => c.cmd === "event").map((c) => c.name);
ok("首頁點擊：會員連結 click_membership、其他站內連結 home_click", JSON.stringify(homeEv) === '["click_membership","click_event_registration"]' || JSON.stringify(homeEv) === '["click_membership","home_click"]', homeEv);

mark = commands.length;
await inject('<section id="qa-sec"><h2>測試區塊</h2><a id="qa-plain" href="/spiritual-aesthetics.html">靈性美學館</a></section>');
await clickNoNav("#qa-plain");
const hc = commands.slice(mark).filter((c) => c.cmd === "event");
ok("首頁點擊：一般站內連結送 home_click 一次（含區塊標題）", hc.length === 1 && hc[0].name === "home_click" && hc[0].params.link_location === "測試區塊", hc);

// 5 書籍連結
await goto("/books.html");
mark = commands.length;
const bookClicked = await clickNoNav('a[href*="books.com.tw"]');
const bk = commands.slice(mark).filter((c) => c.cmd === "event");
ok("書籍連結：books.com.tw 送 click_books_com_tw 一次", bookClicked && bk.length === 1 && bk[0].name === "click_books_com_tw", bk);
ok("書籍頁：不再於載入時送 view_books_page（page_view 已涵蓋）", !commands.some((c) => c.page === "/books.html" && c.name === "view_books_page"), "");

// 6 HTML5 影片（有 controls 才算）
await goto("/dizhi.html");
mark = commands.length;
await page.evaluate(() => {
  const v = document.createElement("video"); v.controls = true; v.dataset.title = "測試影片"; document.body.append(v);
  const bg = document.createElement("video"); bg.muted = true; bg.loop = true; document.body.append(bg);
  for (const x of [v, bg]) { x.dispatchEvent(new Event("play")); x.dispatchEvent(new Event("ended")); }
  v.dispatchEvent(new Event("play")); v.dispatchEvent(new Event("ended"));
});
const vids = commands.slice(mark).filter((c) => c.cmd === "event").map((c) => `${c.name}:${c.params.video_title}`);
ok("影片：有 controls 的影片送 video_start、video_complete 各一次；背景短片不送", JSON.stringify(vids) === '["video_start:測試影片","video_complete:測試影片"]', vids);

// 7 點燈報名：開始、送出、成功（後端為假資料）
await goto("/preview-vokdayja/");
mark = commands.length;
const filled = await page.evaluate((pii) => {
  const form = document.getElementById("form");
  if (!form) return "no form";
  const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  setVal(document.getElementById("name"), pii.name);
  const first = form.querySelector(".lamp-check");
  if (!first) return "no lamp";
  first.checked = true; first.dispatchEvent(new Event("change", { bubbles: true }));
  return "ok";
}, TEST_PII);
await wait(500);
await page.evaluate((pii) => {
  const form = document.getElementById("form");
  for (const el of form.querySelectorAll("input,select,textarea")) {
    if (el.closest("[hidden]") && !el.required) continue;
    if (el.type === "checkbox") { if (el.required || /^agree/.test(el.id)) el.checked = true; continue; }
    if (el.type === "radio") { if (!form.querySelector(`input[name="${el.name}"]:checked`)) el.checked = true; continue; }
    if (el.id === "website" || el.type === "hidden") continue;
    if (el.value) continue;
    if (el.tagName === "SELECT") { const opt = [...el.options].find((o) => o.value); if (opt) el.value = opt.value; }
    else if (el.type === "email" || el.id === "email") el.value = pii.email;
    else if (el.id === "phone") el.value = pii.phone;
    else if (el.id === "last5") el.value = "12345";
    else if (el.type === "number") { const lo = Number(el.min || 1), hi = Number(el.max || 9999); el.value = String(Math.max(lo, Math.min(hi, 1980))); }
    else if (el.inputMode === "numeric") el.value = "1980";
    else el.value = "測試資料";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
}, TEST_PII);
ok("報名：表單可填寫（測試準備）", filled === "ok", filled);
const startEv = events("lamp_signup_start", mark);
ok("報名表單進入：lamp_signup_start 第一次填寫時送一次", startEv.length === 1, startEv);
await page.evaluate(() => document.getElementById("form").requestSubmit());
await wait(3000);
const resultTitle = await page.evaluate(() => document.querySelector("#result h2")?.textContent || "");
const submitEv = events("lamp_signup_submit", mark), successEv = events("lamp_signup_success", mark);
ok("報名送出：lamp_signup_submit 一次", submitEv.length === 1 && submitEv[0].params.signup_mode === "new", submitEv);
ok("報名成功：lamp_signup_success 一次（假後端回應成功）", successEv.length === 1 && /送出|更新/.test(resultTitle), { successEv, resultTitle });
const leak = JSON.stringify(commands.filter((c) => c.cmd === "event")).match(/測試王小明|qa\.tester\.pii|0912345678|QA-TEST-0001/g);
ok("報名：事件參數中沒有姓名、Email、電話或報名編號", !leak, leak || "");

// 8 轉址頁：保留 UTM 與原始來源
mark = commands.length;
await page.goto(`${base}/article/jitong-leader-discernment.html?utm_source=facebook&utm_medium=social`, { waitUntil: "load", referer: "http://www.facebook.com/" });
await wait(network ? 3000 : 800);
const landed = new URL(page.url());
ok("轉址頁：跳到 articles.html 並保留 UTM", landed.pathname === "/articles.html" && landed.searchParams.get("id") === "jitong-leader-discernment" && landed.searchParams.get("utm_source") === "facebook", landed.pathname + landed.search);
const cfg = commands.slice(mark).find((c) => c.cmd === "config");
ok("轉址頁：GA 設定還原原始來源 page_referrer", cfg?.params?.page_referrer === "http://www.facebook.com/", cfg?.params);

// 9 登入成功（Auth 模擬器）
if (authEmu) {
  await goto("/2027-zodiac.html");
  mark = commands.length;
  await page.evaluate(async () => {
    sessionStorage.setItem("site-auth-flow", "member");
    const { auth } = await import("/firebase-config.js");
    const { GoogleAuthProvider, signInWithCredential } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js");
    await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: "qa-login", email: "qa.login@gmail.com", email_verified: true })));
  });
  await wait(1500);
  const lg = events("login", mark);
  await page.reload({ waitUntil: "load" }); await wait(1200);
  const mlMark = commands.length;
  const clicked = await page.evaluate(async () => {
    await import("/firebase-config.js").then(({ auth }) => auth.signOut());
    await new Promise((r) => setTimeout(r, 800));
    const btn = document.querySelector("#member-login-button");
    if (!btn) return false;
    // 在按鈕本身擋下實際登入（document 擷取階段的追蹤已先執行）
    btn.addEventListener("click", (e) => e.stopImmediatePropagation(), { capture: false, once: true });
    btn.click();
    return true;
  });
  const ml = events("member_login", mlMark);
  ok("會員登入按鈕：member_login 一次（不帶帳號資訊）", clicked && ml.length === 1 && !/@/.test(JSON.stringify(ml[0].params)), ml);
  ok("登入成功：login 一次（method=google，不帶帳號資訊）", lg.length === 1 && lg[0].params.method === "google" && Object.keys(lg[0].params).length === 1, lg);
  ok("登入成功：重新整理（已登入）不重複送 login", events("login", mark).length === 1, "");
}


// 9b 合作洽詢、社群與聯絡點擊（移植自 #588，沿用 #593 的送出與個資規則）
await goto("/dizhi.html");
const collabCats = ["media_interview", "podcast_video", "publishing", "brand_collab", "aesthetics_goods", "wellness_brand", "lecture_education", "culture_arts"];
await inject([
  ...collabCats.map((c) => `<a id="qa-collab-${c}" href="/contact.html" data-analytics-intent="collaboration" data-collab-category="${c}">洽詢${c}</a>`),
  '<a id="qa-collab-path" href="/collaboration/">前往合作頁</a>',
  '<a id="qa-collab-html" href="/collaboration.html">合作頁html</a>',
  `<a id="qa-collab-mail" href="mailto:qa.tester.pii@gmail.com?subject=${encodeURIComponent("合作洽詢")}">來信合作</a>`,
  '<a id="qa-collab-unknown" href="/services/" data-analytics-intent="collaboration" data-collab-category="not-a-real-category">未知類別</a>',
  '<a id="qa-collab-token" href="https://example-partners.example/apply?token=SECRET123&email=qa.tester.pii@gmail.com" data-analytics-intent="collaboration" data-collab-category="brand_collab">外部合作</a>',
  '<a id="qa-mail" href="mailto:qa.tester.pii@gmail.com">寫信給我們</a>',
  '<a id="qa-tel" href="tel:+886-912-345-678">打電話</a>',
  '<a id="qa-yt" href="https://www.youtube.com/watch?v=abc123&token=SECRET123">YouTube</a>',
  '<a id="qa-ig" href="https://www.instagram.com/lyyuan/">Instagram</a>',
  '<a id="qa-fb" href="https://www.facebook.com/lyyuan">Facebook</a>',
  '<a id="qa-x" href="https://x.com/lyyuan">X</a>',
  '<a id="qa-line" href="https://line.me/ti/p/abc">LINE</a>',
  '<a id="qa-tg" href="https://t.me/lyyuan">Telegram</a>',
  '<a id="qa-spotify" href="https://open.spotify.com/show/abc">Spotify</a>',
  '<a id="qa-apple" href="https://podcasts.apple.com/tw/podcast/abc">Apple Podcasts</a>',
  '<a id="qa-threads" href="https://www.threads.net/@lyyuan">Threads</a>',
  '<a id="qa-ext" href="https://example.com/page?token=SECRET123">外部網站</a>',
  '<div id="member-video-grid"><a id="qa-member-yt" href="https://www.youtube.com/watch?v=membvid123">會員影片</a></div>'
].join(""));

const oneEvent = async (selector, name) => {
  const mark0 = commands.length;
  const clicked = await clickNoNav(selector);
  if (network) await wait(250);
  const ev = commands.slice(mark0).filter((c) => c.cmd === "event");
  return { clicked, ev, name: ev[0]?.name, params: ev[0]?.params || {}, count: ev.length };
};

const collabResults = [];
for (const c of collabCats) {
  const r = await oneEvent(`#qa-collab-${c}`, "collaboration_inquiry_intent");
  collabResults.push(r);
}
ok("合作洽詢：八個審核類別各送 collaboration_inquiry_intent 一次", collabResults.every((r) => r.clicked && r.count === 1 && r.name === "collaboration_inquiry_intent" && r.params.contact_method === "internal") && JSON.stringify(collabResults.map((r) => r.params.collab_category)) === JSON.stringify(collabCats), collabResults.map((r) => r.params.collab_category));

const pathEv = await oneEvent("#qa-collab-path", "collaboration_inquiry_intent");
ok("合作洽詢：/collaboration/ 送出，類別 general、方式 collaboration_page", pathEv.clicked && pathEv.count === 1 && pathEv.name === "collaboration_inquiry_intent" && pathEv.params.collab_category === "general" && pathEv.params.contact_method === "collaboration_page", pathEv);

const htmlEv = await oneEvent("#qa-collab-html", "collaboration_inquiry_intent");
ok("合作洽詢：/collaboration.html 同樣視為合作頁", htmlEv.clicked && htmlEv.count === 1 && htmlEv.name === "collaboration_inquiry_intent" && htmlEv.params.contact_method === "collaboration_page", htmlEv);

const mailCollab = await oneEvent("#qa-collab-mail", "collaboration_inquiry_intent");
ok("合作洽詢：主旨含「合作」的 email 送 collaboration_inquiry_intent（不帶地址）", mailCollab.clicked && mailCollab.count === 1 && mailCollab.name === "collaboration_inquiry_intent" && mailCollab.params.contact_method === "email" && mailCollab.params.collab_category === "general" && (!mailCollab.params.link_url || mailCollab.params.link_url === "mailto") && !/@/.test(JSON.stringify(mailCollab.params)), mailCollab);

const unknownEv = await oneEvent("#qa-collab-unknown", "collaboration_inquiry_intent");
ok("合作洽詢：不明類別代碼改為 general", unknownEv.clicked && unknownEv.count === 1 && unknownEv.params.collab_category === "general", unknownEv);

const tokenEv = await oneEvent("#qa-collab-token", "collaboration_inquiry_intent");
ok("合作洽詢：站外連結方式為 external，網址去掉 token 與 email", tokenEv.clicked && tokenEv.count === 1 && tokenEv.name === "collaboration_inquiry_intent" && tokenEv.params.contact_method === "external" && tokenEv.params.collab_category === "brand_collab" && tokenEv.params.link_url === "https://example-partners.example/apply" && !/SECRET123|qa\\.tester\\.pii/i.test(JSON.stringify(tokenEv.params)), tokenEv);

const mailEv = await oneEvent("#qa-mail", "contact_click");
ok("聯絡點擊：一般 mailto 送 contact_click（email，不帶地址）", mailEv.clicked && mailEv.count === 1 && mailEv.name === "contact_click" && mailEv.params.contact_method === "email" && !("link_url" in mailEv.params) && !/@/.test(JSON.stringify(mailEv.params)), mailEv);

const telEv = await oneEvent("#qa-tel", "contact_click");
ok("聯絡點擊：tel 送 contact_click（phone，不帶號碼）", telEv.clicked && telEv.count === 1 && telEv.name === "contact_click" && telEv.params.contact_method === "phone" && !("link_url" in telEv.params) && !/0912|886/.test(JSON.stringify(telEv.params)), telEv);

const socialIds = [["#qa-yt", "youtube"], ["#qa-ig", "instagram"], ["#qa-fb", "facebook"], ["#qa-x", "x"], ["#qa-line", "line"], ["#qa-tg", "telegram"], ["#qa-spotify", "spotify"], ["#qa-apple", "apple_podcasts"], ["#qa-threads", "threads"]];
const socialResults = [];
for (const [sel, platform] of socialIds) socialResults.push({ ...(await oneEvent(sel, "social_click")), platform });
ok("社群點擊：九個平台各送 social_click 一次，且每次只有一個事件", socialResults.every((r) => r.clicked && r.count === 1 && r.name === "social_click" && r.params.social_platform === r.platform), socialResults.map((r) => [r.name, r.params.social_platform, r.count]));
ok("社群點擊：YouTube 網址的 token 已去除（沿用 #593 白名單，只保留 id／utm，不含 v）", socialResults[0].params.link_url === "https://www.youtube.com/watch" && !/SECRET123/.test(socialResults[0].params.link_url || ""), socialResults[0].params.link_url);

const extEv = await oneEvent("#qa-ext", "click_external_link");
ok("一般外連：非社群網域仍送 click_external_link，token 已去除", extEv.clicked && extEv.count === 1 && extEv.name === "click_external_link" && extEv.params.link_url === "https://example.com/page" && !/SECRET123/.test(JSON.stringify(extEv.params)), extEv);

const memberYt = await oneEvent("#qa-member-yt", "member_video_open");
ok("會員影片：#member-video-grid 的 YouTube 仍送 member_video_open，不改送 social_click", memberYt.clicked && memberYt.count === 1 && memberYt.name === "member_video_open" && memberYt.params.video_id === "membvid123", memberYt);

const newEvLeak = JSON.stringify(commands.filter((c) => ["collaboration_inquiry_intent", "contact_click", "social_click"].includes(c.name))).match(/SECRET123|qa\.tester\.pii|0912345678|\+886/g);
ok("合作／社群／聯絡：事件參數沒有 token、Email 或電話", !newEvLeak, newEvLeak || "");
await wait(network ? 3000 : 300);

// 10 網路層
if (network) {
  await page.goto("about:blank");
  await wait(2500);
  const count = (n) => netHits(n).length;
  ok("網路請求：lyyuanTrack 事件實際送出 collect", count("qa_probe_track") === 1, count("qa_probe_track"));
  const p = netHits("qa_probe_pii")[0]?.params || {};
  ok("網路請求：個資欄位未出現在 collect", !("email" in p) && !("user_id" in p) && !("phone" in p) && !("name" in p), p);
  const allRaw = decodeURIComponent(rawCollect.join("\n"));
  const rawLeak = allRaw.match(/測試王小明|qa\.tester\.pii|0912345678|QA-TEST-0001|qa\.login@gmail|SECRET123/g);
  ok("網路請求：所有 collect 內容都沒有測試用的姓名、Email、電話、報名編號或 token", !rawLeak, rawLeak || "");
  for (const [n, expected] of [["lamp_cta_click", 2], ["member_content_view", 1], ["zodiac_read_progress", 4], ["article_select", 2], ["click_course", 1], ["click_books_com_tw", 1], ["video_start", 1], ["video_complete", 1], ["lamp_signup_start", 1], ["lamp_signup_submit", 1], ["lamp_signup_success", 1], ["collaboration_inquiry_intent", 13], ["contact_click", 2], ["social_click", 9], ["click_external_link", 1], ["member_video_open", 1]]) {
    ok(`網路請求：${n} 送出 ${expected} 筆（沒有漏送或重複）`, count(n) === expected, count(n));
  }
  const pv = hits.filter((h) => h.name === "page_view" && h.dl.includes("jitong-leader-discernment"));
  ok("網路請求：轉址後 page_view 的來源為 facebook，網址含 utm_source", pv.length >= 1 && pv[0].dr === "http://www.facebook.com/" && pv[0].dl.includes("utm_source=facebook"), pv.map((h) => ({ dl: h.dl, dr: h.dr })));
  if (authEmu) { ok("網路請求：login 送出 1 筆", count("login") === 1, count("login")); ok("網路請求：member_login 送出 1 筆", count("member_login") === 1, count("member_login")); }
  ok("網路請求：home_click 送出 1 筆", count("home_click") === 1, count("home_click"));
}

await browser.close();
for (const x of results) console.log(x.filter(Boolean).join("  "));
const failed = results.filter((x) => x[0] === "FAIL").length;
console.log(`\n${results.length - failed}/${results.length} 通過`);
process.exit(failed ? 1 : 0);
