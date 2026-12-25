#!/usr/bin/env node
// 靈元院 sitemap.xml 產生與驗證工具（SEO P0-4）
//
//   node scripts/seo/sitemap.mjs --write                     依白名單重新產生 sitemap.xml
//   node scripts/seo/sitemap.mjs --check                     驗證 repo 內 sitemap.xml 與 robots.txt（CI validate）
//   node scripts/seo/sitemap.mjs --check --root <dir> --pages <json>
//                                                            驗證最終發布內容（deploy job 排除內部檔案之後）
//   node scripts/seo/sitemap.mjs --live                      部署後以 HTTP 檢查每個網址都回 200 且未轉址（手動）
//
// 每個列入 sitemap 的網址必須：在白名單內、對應的 HTML 存在於發布內容、沒有 noindex、
// canonical 指向自己、不是 meta refresh / location.replace 轉址、不是預覽／測試／後台／會員頁、
// 不含付費文章標記。搜尋爬蟲不得對設有 noindex 的頁面下 Disallow（Google-Extended 使用政策獨立處理）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const root = path.resolve(opt("--root", path.join(here, "..", "..")));
const pagesFile = path.resolve(opt("--pages", path.join(here, "sitemap-pages.json")));
const mode = args.includes("--write") ? "write" : args.includes("--live") ? "live" : "check";

const { base, pages } = JSON.parse(fs.readFileSync(pagesFile, "utf8"));
const errors = [];
const fail = (msg) => errors.push(msg);

const BLOCKED_PATH = /(^|\/)(previews?|preview-[^/]*|admin[^/]*|member-[^/]*|secure-imports|partials|scripts|docs|tests|functions|lamp-116|ai-agent-hub)(\/|$)|preview|-admin\.html$|-v\d+\.html$|(^|\/)404\.html$/i;

function fileFor(urlPath) {
  if (urlPath === "/") return "index.html";
  const rel = urlPath.replace(/^\//, "");
  return rel.endsWith("/") ? rel + "index.html" : rel;
}
function headOf(html) { const i = html.search(/<\/head>/i); return i >= 0 ? html.slice(0, i) : html; }
function attr(tag, name) { const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i")); return m ? m[1] : null; }
function metaTags(head) { return head.match(/<meta\b[^>]*>/gi) || []; }
function robotsOf(head) {
  return metaTags(head).filter((t) => /name\s*=\s*"(robots|googlebot)"/i.test(t)).map((t) => (attr(t, "content") || "").toLowerCase());
}
function isNoindex(head) { return robotsOf(head).some((c) => /\bnoindex\b|\bnone\b/.test(c)); }
function canonicalsOf(head) { return (head.match(/<link\b[^>]*rel\s*=\s*"canonical"[^>]*>/gi) || []).map((t) => attr(t, "href")); }

function checkPage(urlPath) {
  const where = `${urlPath}`;
  if (!urlPath.startsWith("/") || /[?#]/.test(urlPath)) return fail(`${where}：網址必須是站內路徑且不得帶參數`);
  if (BLOCKED_PATH.test(urlPath)) return fail(`${where}：屬於預覽／測試／後台／會員／舊版本路徑，不得列入 sitemap`);
  const file = path.join(root, fileFor(urlPath));
  if (!fs.existsSync(file)) return fail(`${where}：發布內容中找不到 ${fileFor(urlPath)}`);
  const html = fs.readFileSync(file, "utf8");
  const head = headOf(html);
  if (isNoindex(head)) fail(`${where}：頁面設有 noindex`);
  const canon = canonicalsOf(head);
  if (canon.length !== 1) fail(`${where}：canonical 必須剛好 1 個（目前 ${canon.length} 個）`);
  else if (canon[0] !== base + urlPath) fail(`${where}：canonical 不是自己（${canon[0]}）`);
  if (/http-equiv\s*=\s*"refresh"/i.test(head) || /location\.replace\(/.test(html)) fail(`${where}：頁面是轉址頁`);
  if (html.includes("<!-- paid-only -->")) fail(`${where}：頁面含付費文章標記`);
}

function buildXml() {
  const urls = pages.map((p) => `  <url>\n    <loc>${base}${p}</loc>\n  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

// ---- robots.txt policy -------------------------------------------------
// 依各平台官方文件（2026-11 查核）：搜尋、AI 檢索與引用用的爬蟲允許；模型訓練用的封鎖。
const SEARCH_AGENTS = ["googlebot", "bingbot", "applebot", "oai-searchbot", "chatgpt-user", "claude-searchbot", "claude-user", "perplexitybot", "perplexity-user", "meta-webindexer"];
const TRAINING_AGENTS = ["gptbot", "applebot-extended", "claudebot", "anthropic-ai", "ccbot", "bytespider", "meta-externalagent", "__usage_ai-training"];
// Google-Extended 依使用者授權僅開放指定的公開品牌、服務與活動介紹頁；新增頁面須人工審查。
const GOOGLE_EXTENDED_ALLOWED_PATHS = [
  "/$",
  "/index.html$",
  "/books.html$",
  "/talks/$",
  "/membership.html$",
  "/courses/$",
  "/courses/lingji-practice.html$",
  "/courses/spiritual-awakening.html$",
  "/courses/spiritual-awakening-advanced.html$",
  "/courses/male-yoga-energy.html$",
  "/courses/male-yoga-energy-advanced.html$",
  "/courses/refined-dialogue.html$",
  "/courses/lecture-series.html$",
  "/services/$",
  "/services/naming.html$",
  "/niandian.html$",
  "/dizhi.html$",
  "/lixing.html$",
  "/fahui.html$",
  "/wuji-chanyi-2026/$",
  "/spiritual-aesthetics.html$"
];

function parseRobots(text) {
  const groups = []; let cur = null; let lastWasAgent = false; const sitemaps = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) { fail(`robots.txt 無法解析：${raw}`); continue; }
    const key = m[1].toLowerCase(); const val = m[2].trim();
    if (key === "sitemap") { sitemaps.push(val); continue; }
    if (key === "user-agent") {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase()); lastWasAgent = true; continue;
    }
    lastWasAgent = false;
    if (!cur) { fail(`robots.txt 規則出現在 User-agent 之前：${raw}`); continue; }
    cur.rules.push({ key, val });
  }
  return { groups, sitemaps };
}
function groupFor(groups, agent) { return groups.find((g) => g.agents.includes(agent)) || groups.find((g) => g.agents.includes("*")); }
function disallowsAnything(group) { return group.rules.some((r) => r.key === "disallow" && r.val !== ""); }
function blocksAll(group) { return group.rules.some((r) => r.key === "disallow" && r.val === "/") && !group.rules.some((r) => r.key === "allow" && r.val !== ""); }

function checkRobots() {
  const file = path.join(root, "robots.txt");
  if (!fs.existsSync(file)) return fail("找不到 robots.txt");
  const { groups, sitemaps } = parseRobots(fs.readFileSync(file, "utf8"));
  if (!sitemaps.includes(`${base}/sitemap.xml`)) fail(`robots.txt 缺少 Sitemap: ${base}/sitemap.xml`);
  const star = groups.find((g) => g.agents.includes("*"));
  if (!star) fail("robots.txt 缺少 User-agent: * 群組");
  else if (disallowsAnything(star)) fail("User-agent: * 不得 Disallow 任何路徑（noindex 頁面必須保持可抓取）");
  for (const a of SEARCH_AGENTS) {
    const g = groupFor(groups, a);
    if (!g) fail(`robots.txt 沒有適用 ${a} 的群組`);
    else if (disallowsAnything(g)) fail(`搜尋／檢索爬蟲 ${a} 不得被 Disallow`);
  }
  for (const a of TRAINING_AGENTS) {
    const g = groups.find((x) => x.agents.includes(a));
    if (!g || !blocksAll(g)) fail(`訓練用爬蟲 ${a} 必須有明確的 Disallow: / 群組`);
  }
  // Google-Extended 使用獨立群組，預設全擋、僅准許精確的品牌頁白名單。
  const extendedGroups = groups.filter((g) => g.agents.includes("google-extended"));
  if (extendedGroups.length !== 1 || extendedGroups[0].agents.length !== 1) {
    fail("Google-Extended 必須有且僅有一個獨立群組");
  } else {
    const g = extendedGroups[0];
    const disallow = g.rules.filter((r) => r.key === "disallow").map((r) => r.val);
    const allowed = g.rules.filter((r) => r.key === "allow").map((r) => r.val);
    const expected = GOOGLE_EXTENDED_ALLOWED_PATHS;
    if (disallow.length !== 1 || disallow[0] !== "/") fail("Google-Extended 必須預設 Disallow: /");
    if (allowed.length !== expected.length || new Set(allowed).size !== expected.length || expected.some((p) => !allowed.includes(p))) {
      fail("Google-Extended 允許路徑必須與公開品牌頁白名單完全一致，不得開放文章、後台或未核准路徑");
    }
    if (g.rules.some((r) => !["allow", "disallow"].includes(r.key))) fail("Google-Extended 含未知規則");
  }
}

// ---- main ----------------------------------------------------------------
const seen = new Set();
for (const p of pages) { if (seen.has(p)) fail(`白名單重複：${p}`); seen.add(p); }

if (mode === "write") {
  for (const p of pages) checkPage(p);
  if (errors.length) { console.error(errors.map((e) => "✗ " + e).join("\n")); process.exit(1); }
  fs.writeFileSync(path.join(root, "sitemap.xml"), buildXml());
  console.log(`已產生 sitemap.xml：${pages.length} 個網址`);
} else if (mode === "check") {
  for (const p of pages) checkPage(p);
  const smFile = path.join(root, "sitemap.xml");
  if (!fs.existsSync(smFile)) fail("找不到 sitemap.xml");
  else if (fs.readFileSync(smFile, "utf8") !== buildXml()) fail("sitemap.xml 與白名單不一致，請執行 node scripts/seo/sitemap.mjs --write");
  checkRobots();
  if (errors.length) { console.error(errors.map((e) => "✗ " + e).join("\n")); process.exit(1); }
  console.log(`sitemap／robots 驗證通過：${pages.length} 個網址皆為公開、可索引、canonical 指向自己的頁面（root=${root}）`);
} else {
  let bad = 0;
  for (const p of pages) {
    const res = await fetch(base + p, { redirect: "manual", headers: { "cache-control": "no-cache" } });
    const ok = res.status === 200;
    if (!ok) bad++;
    console.log(`${ok ? "✓" : "✗"} ${res.status} ${base}${p}`);
  }
  for (const f of ["/robots.txt", "/sitemap.xml"]) {
    const res = await fetch(base + f, { redirect: "manual" });
    if (res.status !== 200) bad++;
    console.log(`${res.status === 200 ? "✓" : "✗"} ${res.status} ${base}${f}`);
  }
  if (bad) process.exit(1);
}
