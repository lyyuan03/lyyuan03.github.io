// 2027 生肖系列：實際鍵盤操作與 GA4 事件測試（瀏覽器自動化，不連正式資料）。
// 用法：node keyboard-ga.mjs <網站根網址> <Chrome 路徑> [--network]
//   預設：記錄頁面發出的 gtag 事件指令（gtag.js 無法載入的環境也可執行）。
//   --network：另外攔截送往 Google Analytics 的 collect 請求，記錄後一律中止，不送進正式 GA 資源。
import puppeteer from "puppeteer-core";

const [base, chrome] = process.argv.slice(2);
const network = process.argv.includes("--network");
const results = [];
const ok = (name, pass, detail = "") => { results.push([pass ? "PASS" : "FAIL", name, detail]); };

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: false });

// gtag 指令：在每個頁面載入前包住 dataLayer.push，只記錄 ["event", 名稱, 參數]
const commands = [];
await page.exposeFunction("__recGtag", (json) => commands.push(JSON.parse(json)));
await page.evaluateOnNewDocument(() => {
  const dl = window.dataLayer = window.dataLayer || [];
  const push = dl.push.bind(dl);
  dl.push = function (...items) {
    for (const item of items) {
      try {
        if (item && typeof item === "object" && item.length !== undefined && item[0] === "event" && String(item[1]).startsWith("zodiac_")) {
          window.__recGtag(JSON.stringify({ name: item[1], params: item[2], page: location.pathname }));
        }
      } catch { /* 記錄失敗不影響頁面 */ }
    }
    return push(...items);
  };
});

// 網路層：GA4 collect 請求（可能一次帶多個事件，事件在網址或 POST 內容的每一行）
const hits = [];
if (network) {
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = req.url();
    if (/google-analytics\.com\/g\/collect|analytics\.google\.com\/g\/collect/.test(url)) {
      const u = new URL(url);
      const lines = [u.search.slice(1), ...String(req.postData() || "").split("\n")].filter((l) => l.includes("en="));
      for (const line of lines) {
        const q = new URLSearchParams(line.includes("en=") && !line.startsWith("v=") ? line : line);
        const merged = new URLSearchParams(u.search);
        for (const [k, v] of q) merged.set(k, v);
        const en = q.get("en") || merged.get("en");
        if (en && en.startsWith("zodiac_")) {
          const params = {};
          for (const [k, v] of q) if (k.startsWith("ep.")) params[k.slice(3)] = v;
          hits.push({ name: en, params, type: req.resourceType() });
        }
      }
      return req.abort(); // 不送進正式 GA
    }
    req.continue();
  });
}

const active = () => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { tag: "BODY" };
  const cs = getComputedStyle(el);
  const visibleFocus = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none";
  return {
    tag: el.tagName, text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 24),
    href: el.getAttribute("href"), cls: el.className, zodiac: el.dataset?.zodiac || "",
    visibleFocus, inViewport: (() => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })()
  };
});
async function tabUntil(pred, max = 120, label = "") {
  const seen = [];
  for (let i = 1; i <= max; i++) {
    await page.keyboard.press("Tab");
    const a = await active();
    seen.push(a);
    if (pred(a)) return { a, count: i, seen };
  }
  throw new Error(`按 Tab ${max} 次仍未找到：${label}`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function enterAndNavigate() {
  await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.keyboard.press("Enter")]);
  await wait(network ? 2500 : 300);
}
const path = () => new URL(page.url()).pathname + new URL(page.url()).hash;
const since = (n) => commands.slice(n);

// 1 總覽：用 Tab 找到「屬狗」，Enter 進入
await page.goto(`${base}/2027-zodiac.html`, { waitUntil: "load" });
await wait(network ? 2000 : 200);
let mark = commands.length;
let r = await tabUntil((a) => a.zodiac === "dog", 120, "總覽的屬狗");
const pickerFocus = r.seen.filter((a) => String(a.cls).includes("zm-item"));
ok("總覽：Tab 可依序走到 12 個生肖之前的索引項目", pickerFocus.length === 11, `經過 ${pickerFocus.map((a) => a.zodiac).join("→")}`);
ok("總覽：每個生肖項目聚焦時有可見外框", pickerFocus.every((a) => a.visibleFocus), "");
ok("總覽：從頁首開始到屬狗需要的 Tab 次數", true, `${r.count} 次（含全站導覽列）`);
const firstPicker = r.seen.findIndex((a) => String(a.cls).includes("zm-item"));
ok("總覽：生肖索引是主內容的第一組連結", firstPicker >= 0 && r.seen.slice(0, firstPicker).every((a) => !a.href || !a.href.startsWith("/2027-zodiac-")), `第 ${firstPicker + 1} 次 Tab 到達屬鼠`);
await enterAndNavigate();
ok("總覽 → Enter 進入屬狗頁", path() === "/2027-zodiac-dog.html", path());
const e1 = since(mark).filter((c) => c.name === "zodiac_overview_select");
ok("事件指令：zodiac_overview_select 送出一次", e1.length === 1 && e1[0].params.zodiac_to === "dog" && e1[0].params.link_location === "picker", JSON.stringify(e1));

// 2 屬狗：頁首「十二生肖總覽」「看其他生肖」
r = await tabUntil((a) => a.href === "/2027-zodiac.html" && String(a.text).includes("十二生肖總覽"), 120, "頁首十二生肖總覽");
ok("屬狗：Tab 走到頁首「十二生肖總覽」", true, `${r.count} 次，外框可見=${r.a.visibleFocus}`);
await page.keyboard.press("Tab");
let a = await active();
ok("屬狗：下一個焦點是「看其他生肖」", a.href === "#zodiac-picker" && a.visibleFocus, JSON.stringify(a));
mark = commands.length;
await page.keyboard.press("Enter");
await wait(600);
const pickerTop = await page.evaluate(() => document.getElementById("zodiac-picker").getBoundingClientRect().top);
ok("屬狗：Enter 跳到頁底索引，索引出現在畫面中", path() === "/2027-zodiac-dog.html#zodiac-picker" && pickerTop >= 0 && pickerTop < 844, `網址 ${path()}，索引距視窗頂 ${Math.round(pickerTop)}px`);
ok("屬狗：同頁跳轉不送導覽事件", since(mark).length === 0, JSON.stringify(since(mark)));
await page.keyboard.press("Tab");
a = await active();
ok("屬狗：跳到索引後再按 Tab，焦點落在索引第一個生肖", a.zodiac === "rat", JSON.stringify(a));
let cur = await page.evaluate(() => document.querySelector('.zm-item[aria-current="page"]')?.dataset.zodiac);
ok("屬狗：索引標示目前生肖", cur === "dog", cur);
r = await tabUntil((x) => x.zodiac === "pig", 20, "索引的屬豬");
ok("屬狗：在索引中用 Tab 到屬豬", r.a.visibleFocus && r.a.inViewport, `${r.count} 次`);
mark = commands.length;
await enterAndNavigate();
ok("屬狗 → Enter 進入屬豬頁", path() === "/2027-zodiac-pig.html", path());
const e2 = since(mark).filter((c) => c.name === "zodiac_switch");
ok("事件指令：zodiac_switch（索引）送出一次", e2.length === 1 && e2[0].params.zodiac_from === "dog" && e2[0].params.zodiac_to === "pig" && e2[0].params.link_location === "picker", JSON.stringify(e2));

// 3 屬豬：底部「上一生肖」（鍵盤）→ 屬狗
await page.evaluate(() => document.querySelector(".zr-switch-prev").scrollIntoView({ block: "center" }));
await page.focus(".zp-crumb a");
r = await tabUntil((x) => String(x.cls).includes("zr-switch-prev"), 120, "上一生肖");
ok("屬豬：Tab 走到底部「上一生肖」", r.a.visibleFocus, `外框可見=${r.a.visibleFocus}`);
mark = commands.length;
await enterAndNavigate();
ok("屬豬 → Enter「上一生肖」回到屬狗", path() === "/2027-zodiac-dog.html", path());
const e3 = since(mark).filter((c) => c.name === "zodiac_switch");
ok("事件指令：zodiac_switch（上一生肖）送出一次", e3.length === 1 && e3[0].params.link_location === "prev" && e3[0].params.zodiac_to === "dog", JSON.stringify(e3));

// 4 屬狗：底部「十二生肖總覽」按鈕（鍵盤）→ 總覽
await page.focus(".zp-crumb a");
r = await tabUntil((x) => String(x.cls).includes("zr-switch-home"), 120, "底部十二生肖總覽");
ok("屬狗：Tab 走到底部「十二生肖總覽」按鈕", r.a.visibleFocus, "");
mark = commands.length;
await enterAndNavigate();
ok("屬狗 → Enter 底部按鈕回到總覽", path() === "/2027-zodiac.html", path());
const e4 = since(mark).filter((c) => c.name === "zodiac_back_to_overview");
ok("事件指令：zodiac_back_to_overview（底部按鈕）送出一次", e4.length === 1 && e4[0].params.link_location === "switch_home" && e4[0].params.zodiac_from === "dog", JSON.stringify(e4));

// 5 再進屬兔，用頁首連結返回總覽
r = await tabUntil((x) => x.zodiac === "rabbit", 120, "總覽的屬兔");
await enterAndNavigate();
r = await tabUntil((x) => x.href === "/2027-zodiac.html" && String(x.text).includes("十二生肖總覽"), 120, "頁首十二生肖總覽");
mark = commands.length;
await enterAndNavigate();
ok("屬兔 → Enter 頁首連結回到總覽", path() === "/2027-zodiac.html", path());
const e5 = since(mark).filter((c) => c.name === "zodiac_back_to_overview");
ok("事件指令：zodiac_back_to_overview（頁首）送出一次", e5.length === 1 && e5[0].params.link_location === "top_nav" && e5[0].params.zodiac_from === "rabbit", JSON.stringify(e5));

// 總計：每次跳轉恰好一筆，沒有重複
const counts = commands.reduce((m, c) => (m[c.name] = (m[c.name] || 0) + 1, m), {});
ok("事件指令總數（預期 overview_select 2、switch 2、back_to_overview 2）", counts.zodiac_overview_select === 2 && counts.zodiac_switch === 2 && counts.zodiac_back_to_overview === 2, JSON.stringify(counts));

if (network) {
  // 探測（只記錄，不判定成敗）：既有 window.lyyuanTrack 推入 dataLayer 的一般物件，gtag.js 是否會送出
  await page.evaluate(() => window.lyyuanTrack && window.lyyuanTrack("zodiac_probe_lyyuantrack", { probe: "1" }));
  await page.evaluate(() => window.gtag && window.gtag("event", "zodiac_probe_gtag", { probe: "1" }));
  await page.goto(`${base}/2027-zodiac-dog.html`, { waitUntil: "load" });
  await wait(3000);
  const probe = (n) => hits.filter((h) => h.name === n).length;
  console.log(`INFO  探測 lyyuanTrack（dataLayer 一般物件）產生的 collect 事件數：${probe("zodiac_probe_lyyuantrack")}；同時以 gtag 送出的對照事件數：${probe("zodiac_probe_gtag")}`);
  for (let i = hits.length - 1; i >= 0; i--) if (hits[i].name.startsWith("zodiac_probe_")) hits.splice(i, 1);
  const hc = hits.reduce((m, h) => (m[h.name] = (m[h.name] || 0) + 1, m), {});
  ok("網路請求：GA4 collect 收到的 zodiac 事件數與指令一致（各 2 筆）", hc.zodiac_overview_select === 2 && hc.zodiac_switch === 2 && hc.zodiac_back_to_overview === 2, JSON.stringify(hc));
  ok("網路請求：參數完整", hits.every((h) => h.params.link_location && (h.params.zodiac_to || h.params.zodiac_from)), JSON.stringify(hits));
}

await browser.close();
for (const x of results) console.log(x.filter(Boolean).join("  "));
const failed = results.filter((x) => x[0] === "FAIL").length;
console.log(`\n${results.length - failed}/${results.length} 通過`);
process.exit(failed ? 1 : 0);
