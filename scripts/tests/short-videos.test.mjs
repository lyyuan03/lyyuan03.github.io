import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { youtubeId, dateOf, cardHtml, httpsUrl, createImpressionObserver } from "../../shorts/util.mjs";
import { toCsv, parseCsv } from "../../shorts/csv.mjs";
import { planImport, rate, sortBy, normalize } from "../../shorts/import.mjs";
import { renderPage, sitemap, decode } from "../build-shorts.mjs";

const v = { slug: "test-video", title: '<img onerror=x> "標題"', summary: "</script><b>", youtubeUrl: "https://www.youtube.com/shorts/abcdefghijk", originalDate: "2026-01-02" };
test("網址判讀", () => {
  assert.equal(youtubeId(v.youtubeUrl), "abcdefghijk");
  assert.equal(youtubeId("https://evil.example/shorts/abcdefghijk"), "");
  assert.equal(httpsUrl("javascript:alert(1)"), "");
});
test("輸出已跳脫", () => {
  const html = renderPage(readFileSync("shorts/video.html", "utf8"), v);
  assert.ok(!html.includes("<img onerror") && !html.includes("</script><b>"));
  assert.ok(html.includes('data-slug="test-video"') && html.includes("VideoObject") && html.includes("og:image"));
  assert.ok(!cardHtml(v).includes("<img onerror"));
  assert.ok(sitemap([v]).includes("https://lyyuan.tw/shorts/test-video/"));
});
test("CSV 往返與公式注入", () => {
  const [row] = parseCsv(toCsv([{ slug: "a-b-c", title: '引號"與,逗號', summary: "兩\n行", transcript: "=1+1" }]));
  assert.equal(row.title, '引號"與,逗號'); assert.equal(row.summary, "兩\n行"); assert.equal(row.transcript, "=1+1"); // 匯出時加的防公式前綴，匯回時去除
});
test("Firestore 值解碼", () => assert.deepEqual(decode({ mapValue: { fields: { a: { arrayValue: {} }, n: { integerValue: "3" } } } }), { a: [], n: 3 }));
test("曝光事件：同一支只送一次，且需進入畫面一半", () => {
  let fire; const events = [];
  class FakeObserver { constructor(cb) { fire = cb; } observe() {} unobserve() {} }
  const observe = createImpressionObserver((name, params) => events.push([name, params.video_slug]), FakeObserver);
  const card = (slug) => ({ dataset: { slug } });
  observe({ querySelectorAll: () => [card("a"), card("b")] }, "list");
  fire([{ isIntersecting: true, intersectionRatio: 0.2, target: card("a") }]);
  assert.equal(events.length, 0);
  fire([{ isIntersecting: true, intersectionRatio: 1, target: card("a") }, { isIntersecting: true, intersectionRatio: 1, target: card("a") }]);
  observe({ querySelectorAll: () => [card("a")] }, "list");
  fire([{ isIntersecting: true, intersectionRatio: 1, target: card("a") }]);
  assert.deepEqual(events, [["short_video_impression", "a"]]);
});
test("列表頁有 Open Graph；靜態頁本文不含摘要", () => {
  const index = readFileSync("shorts/index.html", "utf8");
  for (const p of ["og:title", "og:description", "og:url", "og:image"]) assert.ok(index.includes(`property="${p}"`));
  const html = renderPage(readFileSync("shorts/video.html", "utf8"), { ...v, summary: "只在中繼資料" });
  assert.ok(!html.slice(html.indexOf("<main")).split("</main>")[0].includes("只在中繼資料"));
});
test("匯入：以影片 ID 去重、既有內容不覆蓋、原始貼文逐字保存", () => {
  const post = "  第一行標題 #靈修\n\n第二段　#元神  ";
  const existing = [{ slug: "old-video", facebookUrl: "https://www.facebook.com/reel/1111111111", title: "已審核" }];
  const plan = planImport(existing, [
    { fbVideoId: '="1111111111"', title: "新標題", views: "4,025" },
    { facebookUrl: "https://www.facebook.com/reel/2222222222", originalPost: post, shares: "0" },
    { fbVideoId: "2222222222", title: "重複" },
    { title: "沒有 ID" },
    { fbVideoId: "3333333333", title: "壞網址", facebookUrl: "javascript:alert(1)" }
  ]);
  assert.deepEqual(plan.existing, [{ line: 1, slug: "old-video", metrics: { views: 4025 } }]);
  assert.equal(plan.add.length, 1);
  assert.equal(plan.add[0].slug, "fb-2222222222");
  assert.equal(plan.add[0].content.originalPost, post);
  assert.equal(plan.add[0].content.title, "第一行標題 #靈修");
  assert.deepEqual(plan.add[0].content.hashtags, ["#靈修", "#元神"]);
  assert.deepEqual(plan.add[0].metrics, { shares: 0 });
  assert.deepEqual(plan.errors.map((e) => e.line), [3, 4, 5]);
  assert.ok(!("views" in normalize({ views: "12" }).content), "成效數據不得寫入公開文件");
});
test("成效比率：缺分子或分母不計算，排序時排在最後", () => {
  assert.equal(rate(5, 100), 5);
  assert.equal(rate(null, 100), null);
  assert.equal(rate(5, 0), null);
  assert.equal(rate("", ""), null);
  const videos = [{ slug: "a" }, { slug: "b" }, { slug: "c" }];
  assert.deepEqual(sortBy(videos, { b: { views: 100, shares: 1 }, c: { views: 10, shares: 1 } }, "shareRate").map((v) => v.slug), ["c", "b", "a"]);
});
test("自有影片檔：匯入、年份、結構化資料與網址檢查", () => {
  const plan = planImport([], [
    { slug: "own-file", title: "範例", originalYear: "2026", bookLinks: ["範例書|/books.html"], videoFileName: "a.mp4", coverData: "data:image/webp;base64,AAAA" },
    { slug: "bad-file", title: "壞網址", videoFile: "javascript:alert(1)" }
  ]);
  assert.deepEqual(plan.add[0].content, { title: "範例", originalYear: "2026", bookLinks: ["範例書|/books.html"] }, "檔名與封面資料不得寫入公開文件");
  assert.equal(plan.errors.length, 1);
  assert.equal(dateOf({ originalYear: "2026" }), "2026 年");
  assert.equal(dateOf({ originalDate: "2026-01-02", originalYear: "2026" }), "2026-01-02");
  const own = { slug: "own-file", title: "範例", videoFile: "https://example.com/a.mp4?alt=media&token=x" };
  assert.ok(renderPage(readFileSync("shorts/video.html", "utf8"), own).includes('"contentUrl":"https://example.com/a.mp4'));
  assert.ok(sitemap([own]).includes("<video:content_loc>https://example.com/a.mp4?alt=media&amp;token=x"));
});
