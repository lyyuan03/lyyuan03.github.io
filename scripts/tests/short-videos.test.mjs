import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { youtubeId, cardHtml, httpsUrl } from "../../shorts/util.mjs";
import { toCsv, parseCsv } from "../../shorts/csv.mjs";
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
  assert.equal(row.title, '引號"與,逗號'); assert.equal(row.summary, "兩\n行"); assert.equal(row.transcript, "'=1+1");
});
test("Firestore 值解碼", () => assert.deepEqual(decode({ mapValue: { fields: { a: { arrayValue: {} }, n: { integerValue: "3" } } } }), { a: [], n: 3 }));
