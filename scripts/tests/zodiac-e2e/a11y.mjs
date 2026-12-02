// 2027 生肖系列：axe-core 無障礙自動檢查（WCAG 2.1 A／AA）。
// 用法：node a11y.mjs <網站根網址> <Chrome 路徑> <axe.min.js 路徑>
// 只報告 serious／critical 為失敗；moderate／minor 列出供參考。第三方或全站共用元件（導覽列、頁尾）分開標示。
import puppeteer from "puppeteer-core";
import { readFileSync } from "node:fs";

const [base, chrome, axePath] = process.argv.slice(2);
const axeSource = readFileSync(axePath, "utf8");
const pages = ["/2027-zodiac.html", "/2027-zodiac-dog.html", "/2027-zodiac-rabbit.html"];
const viewports = [{ name: "手機 390", width: 390, height: 844 }, { name: "桌面 1280", width: 1280, height: 900 }];
const results = [];
const shared = (target) => /global-site-nav|site-canonical-footer|site-auth-bar|site-footer/.test(target);

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage();
await page.setRequestInterception(true);
page.on("request", (r) => /google-analytics|googletagmanager|googleapis|gstatic|firebase/.test(new URL(r.url()).hostname) ? r.abort() : r.continue());

for (const vp of viewports) {
  await page.setViewport({ width: vp.width, height: vp.height });
  for (const p of pages) {
    await page.goto(base + p, { waitUntil: "load" });
    await new Promise((r) => setTimeout(r, 800));
    await page.evaluate(axeSource);
    const res = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, resultTypes: ["violations"] });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => n.target.join(" ")).slice(0, 6), count: v.nodes.length }));
    });
    for (const v of res) {
      const own = v.targets.filter((t) => !shared(t));
      results.push({ page: p, vp: vp.name, ...v, scope: own.length ? "生肖系列" : "全站共用元件" });
    }
    if (!res.length) results.push({ page: p, vp: vp.name, id: "none", impact: "none", help: "沒有違規", targets: [], count: 0, scope: "-" });
  }
}
await browser.close();

let failed = 0;
for (const r of results) {
  const severe = ["serious", "critical"].includes(r.impact) && r.scope === "生肖系列";
  if (severe) failed++;
  console.log(`${severe ? "FAIL" : r.id === "none" ? "PASS" : "INFO"}  ${r.vp} ${r.page}  ${r.id}（${r.impact}，${r.scope}）${r.help}${r.count ? `  ×${r.count}：${r.targets.join(" | ")}` : ""}`);
}
console.log(`\n生肖系列的 serious／critical 違規：${failed} 項`);
process.exit(failed ? 1 : 0);
