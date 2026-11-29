// SEO P0-4：sitemap／robots 驗證工具的負面測試，確保違規內容會被擋下。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tool = path.join(repo, "scripts", "seo", "sitemap.mjs");
const page = (canon, extra = "") => `<!doctype html><html><head><title>t</title>${extra}<link rel="canonical" href="${canon}"></head><body><h1>t</h1></body></html>`;

function fixture({ pages, files, robots }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seo-sitemap-"));
  for (const [name, html] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), html);
  }
  fs.writeFileSync(path.join(dir, "robots.txt"), robots ?? fs.readFileSync(path.join(repo, "robots.txt"), "utf8"));
  const pagesFile = path.join(dir, "pages.json");
  fs.writeFileSync(pagesFile, JSON.stringify({ base: "https://lyyuan.tw", pages }));
  return { dir, pagesFile };
}
function run(dir, pagesFile, mode) {
  return spawnSync(process.execPath, [tool, mode, "--root", dir, "--pages", pagesFile], { encoding: "utf8" });
}
function writeThenCheck(f) {
  const w = run(f.dir, f.pagesFile, "--write");
  if (w.status !== 0) return w;
  return run(f.dir, f.pagesFile, "--check");
}

test("repo sitemap.xml and robots.txt pass", () => {
  const r = spawnSync(process.execPath, [tool, "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("valid fixture passes", () => {
  const f = fixture({ pages: ["/", "/a/"], files: { "index.html": page("https://lyyuan.tw/"), "a/index.html": page("https://lyyuan.tw/a/") } });
  const r = writeThenCheck(f);
  assert.equal(r.status, 0, r.stderr);
});

const bad = {
  "noindex page": { pages: ["/x.html"], files: { "x.html": page("https://lyyuan.tw/x.html", '<meta name="robots" content="noindex, follow">') }, expect: /noindex/ },
  "canonical to other page": { pages: ["/x.html"], files: { "x.html": page("https://lyyuan.tw/articles.html") }, expect: /canonical 不是自己/ },
  "missing file": { pages: ["/gone.html"], files: {}, expect: /找不到/ },
  "redirect stub": { pages: ["/r.html"], files: { "r.html": page("https://lyyuan.tw/r.html", '<meta http-equiv="refresh" content="0;url=/">') }, expect: /轉址/ },
  "preview path": { pages: ["/previews/a.html"], files: { "previews/a.html": page("https://lyyuan.tw/previews/a.html") }, expect: /預覽/ },
  "admin page": { pages: ["/admin.html"], files: { "admin.html": page("https://lyyuan.tw/admin.html") }, expect: /後台/ },
  "legacy version page": { pages: ["/article/a-v3.html"], files: { "article/a-v3.html": page("https://lyyuan.tw/article/a-v3.html") }, expect: /舊版本/ },
  "query url": { pages: ["/articles.html?id=a"], files: {}, expect: /參數/ },
  "paid marker": { pages: ["/p.html"], files: { "p.html": page("https://lyyuan.tw/p.html").replace("</body>", "<!-- paid-only --></body>") }, expect: /付費/ }
};
for (const [name, c] of Object.entries(bad)) {
  test(`rejects ${name}`, () => {
    const r = writeThenCheck(fixture(c));
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, c.expect);
  });
}

const robotsCases = {
  "wildcard disallow": [/User-agent: \*\nAllow: \//, "User-agent: *\nDisallow: /admin.html", /不得 Disallow/],
  "training bot not blocked": [/User-agent: GPTBot\n/, "", /gptbot/],
  "search bot blocked": [/User-agent: Meta-WebIndexer\nAllow: \//, "User-agent: Meta-WebIndexer\nDisallow: /", /OAI-SearchBot|oai-searchbot|搜尋/i],
  "missing sitemap line": [/Sitemap: .*/, "", /Sitemap/],
  "Google-Extended broad allow": [/Allow: \/books\.html\$/, "Allow: /", /Google-Extended/],
  "Google-Extended missing brand page": [/Allow: \/books\.html\$\n/, "", /Google-Extended/],
  "Google-Extended exposing article": [/Allow: \/books\.html\$/, "Allow: /articles.html$", /Google-Extended/],
  "Google-Extended no default deny": [/User-agent: Google-Extended\nDisallow: \/\n/, "User-agent: Google-Extended\n", /Google-Extended/]
};
for (const [name, [from, to, expect]] of Object.entries(robotsCases)) {
  test(`robots rejects ${name}`, () => {
    const robots = fs.readFileSync(path.join(repo, "robots.txt"), "utf8").replace(from, to);
    const r = writeThenCheck(fixture({ pages: ["/"], files: { "index.html": page("https://lyyuan.tw/") }, robots }));
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, expect);
  });
}
