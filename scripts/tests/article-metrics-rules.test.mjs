// 僅在本機 Firestore 模擬器執行：文章統計的建立與累加限制。
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-article-metrics",
  firestore: { rules: readFileSync(process.argv[2], "utf8"), host: "127.0.0.1", port: 8080 }
});
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), "articles", "live"), { status: "published" });
  await setDoc(doc(ctx.firestore(), "articles", "draft"), { status: "draft" });
  await setDoc(doc(ctx.firestore(), "articleMetrics", "legacy-static"), { articleId: "legacy-static", views: 5, shares: 0, copies: 0 });
});
const guest = env.unauthenticatedContext().firestore();
const write = (id, views) => setDoc(doc(guest, "articleMetrics", id), { articleId: id, views, shares: 0, copies: 0, updatedAt: serverTimestamp() });
let failed = 0;
for (const [name, run] of [
  ["已發布文章可建立第一筆", () => assertSucceeds(write("live", 1))],
  ["已發布文章可累加", () => assertSucceeds(write("live", 2))],
  ["一次不可加超過 1", () => assertFails(write("live", 50))],
  ["草稿不可建立", () => assertFails(write("draft", 1))],
  ["不存在的文章不可建立", () => assertFails(write("made-up", 1))],
  ["既有統計（含只存在於靜態檔的舊文章）仍可累加", () => assertSucceeds(write("legacy-static", 6))]
]) {
  try { await run(); console.log("PASS", name); } catch (error) { failed++; console.log("FAIL", name, error.message); }
}
await env.cleanup();
process.exit(failed ? 1 : 0);
