// 2027 生肖頁點燈區：三種閱讀身分的瀏覽器測試（Firebase Auth＋Firestore 模擬器，demo 專案）。
// 正式的 zodiac-lamp-reader.js、firestore.rules 與 Firebase SDK 原樣使用；只在測試瀏覽器內把
// firebase-config.js 的專案換成 demo-zodiac 並接上模擬器，不連正式資料、不使用任何憑證。
// 用法（需在 firebase emulators:exec --only auth,firestore --project demo-zodiac 內執行）：
//   node lamp-states.mjs <網站根網址> <Chrome 路徑>
import puppeteer from "puppeteer-core";

const [base, chrome] = process.argv.slice(2);
const PROJECT = "demo-zodiac";
const FS = "http://127.0.0.1:8080";
const results = [];
const ok = (name, pass, detail = "") => results.push([pass ? "PASS" : "FAIL", name, detail]);

// ---------- 模擬器資料（REST，以 owner 身分略過規則） ----------
const val = (v) => Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : typeof v === "boolean" ? { booleanValue: v } : { stringValue: String(v) };
async function put(path, data) {
  const res = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, val(v)])) })
  });
  if (!res.ok) throw new Error(`寫入 ${path} 失敗：${res.status} ${await res.text()}`);
}
const BODY = "## 測試章節一\n\n這是模擬器中的測試正文，第一段。\n\n## 測試章節二\n\n第二段測試正文。";
for (const z of ["dog", "rat"]) {
  await put(`articles/dingwei-2027-${z}`, { status: "published", hidden: true, systemRecord: true, systemType: "lampLayer", accessType: "event", requiredPermission: `dingwei-2027-${z}`, content: "" });
  await put(`eventArticleBodies/dingwei-2027-${z}`, { status: "published", active: true, requiredPermission: `dingwei-2027-${z}`, content: `${BODY}\n\n生肖：${z}` });
}
await put("memberEntitlements/granted@gmail.com", { email: "granted@gmail.com", permissions: ["dingwei-2027-dog"], status: "active" });
await put("memberEntitlements/other@gmail.com", { email: "other@gmail.com", permissions: ["dingwei-2027-rat"], status: "active" });
await put("memberEntitlements/disabled@gmail.com", { email: "disabled@gmail.com", permissions: ["dingwei-2027-dog"], status: "active", disabled: true });
// none@gmail.com：沒有權限文件

// ---------- 瀏覽器 ----------
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844 });
page.on("pageerror", (e) => console.log("頁面錯誤：", e.message));
await page.setRequestInterception(true);
page.on("request", async (req) => {
  const url = new URL(req.url());
  if (url.pathname === "/firebase-config.js") {
    let src = await (await fetch(`${base}/firebase-config.js`)).text();
    src = src.replace(/projectId:\s*"[^"]+"/, `projectId: "${PROJECT}"`);
    src += `
import { connectAuthEmulator as __cae } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { connectFirestoreEmulator as __cfe } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
if (!globalThis.__zodiacEmu) { globalThis.__zodiacEmu = true;
  try { __cae(auth, "http://127.0.0.1:9099", { disableWarnings: true }); } catch (e) { console.warn(e.message); }
  try { __cfe(db, "127.0.0.1", 8080); } catch (e) { console.warn(e.message); } }
`;
    return req.respond({ status: 200, contentType: "text/javascript; charset=utf-8", body: src });
  }
  if (/google-analytics\.com|googletagmanager\.com/.test(url.hostname)) return req.abort();
  req.continue();
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () => page.evaluate(() => document.querySelector("[data-lamp-reader]")?.dataset.lampState || "");
async function waitState(expected, label) {
  try {
    await page.waitForFunction((s) => document.querySelector("[data-lamp-reader]")?.dataset.lampState === s, { timeout: 15000 }, expected);
    return true;
  } catch { ok(`${label}：等待狀態 ${expected}`, false, `實際為「${await state()}」`); return false; }
}
const snapshot = () => page.evaluate(() => {
  const root = document.querySelector("[data-lamp-reader]");
  const shown = (el) => !!el && getComputedStyle(el).display !== "none" && !el.hidden;
  return {
    state: root.dataset.lampState,
    title: root.querySelector(".zp-lock")?.textContent.trim() || "",
    text: root.innerText.replace(/\s+/g, " ").slice(0, 160),
    buttons: [...root.querySelectorAll("button")].map((b) => b.textContent.trim()),
    hasBody: !!root.querySelector(".zr-exclusive"),
    bodyText: root.querySelector(".zr-exclusive")?.innerText.replace(/\s+/g, " ").slice(0, 80) || "",
    promoShown: shown(document.querySelector(".zp-gated-preview")),
    dividerShown: shown(document.querySelector(".zr-divide")),
    registerLink: document.querySelector(".zp-gated-link")?.getAttribute("href") || ""
  };
});
async function signIn(email) {
  await page.evaluate(async (email) => {
    const { auth } = await import("/firebase-config.js");
    const { GoogleAuthProvider, signInWithCredential } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js");
    await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })));
  }, email);
}
async function signOut() {
  await page.evaluate(async () => {
    const { auth } = await import("/firebase-config.js");
    await auth.signOut();
  });
}
const report = (label, s) => console.log(`\n[${label}]\n  狀態：${s.state}\n  標題：${s.title}\n  文字：${s.text}\n  按鈕：${s.buttons.join("、") || "（無）"}\n  登記推廣框：${s.promoShown ? "顯示" : "隱藏"}；分隔線：${s.dividerShown ? "顯示" : "隱藏"}；全文：${s.hasBody ? s.bodyText : "（無）"}`);

// 1 未登入
await page.goto(`${base}/2027-zodiac-dog.html`, { waitUntil: "load" });
if (await waitState("signedOut", "未登入")) {
  const s = await snapshot(); report("未登入", s);
  ok("未登入：顯示登入說明，不載入全文", !s.hasBody && s.title.includes("登入"), s.title);
  ok("未登入：有登入按鈕", s.buttons.length >= 1, s.buttons.join("、"));
  ok("未登入：登記推廣框顯示，分隔線隱藏", s.promoShown && !s.dividerShown, "");
  const clicks = await page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    const btn = document.querySelector("#member-login-button");
    if (!btn) return resolve(-1);
    btn.addEventListener("click", (e) => { n++; e.stopImmediatePropagation(); e.preventDefault(); }, { capture: true, once: true });
    document.querySelector(".zp-lamp-login").click();
    setTimeout(() => resolve(n), 300);
  }));
  ok("未登入：點登入按鈕會開啟全站的會員登入", clicks === 1, `會員登入按鈕被觸發 ${clicks} 次`);
}

// 2 已登入、沒有任何權限
await signIn("none@gmail.com");
if (await waitState("noAccess", "已登入無資格")) {
  const s = await snapshot(); report("已登入、沒有閱讀資格（none@gmail.com）", s);
  ok("無資格：不載入全文", !s.hasBody, "");
  ok("無資格：顯示目前登入的 Gmail", s.text.includes("none@gmail.com"), "");
  ok("無資格：登記推廣框顯示，分隔線隱藏", s.promoShown && !s.dividerShown, "");
}

// 3 切換帳號：登出 → 有其他生肖資格者
await signOut();
if (await waitState("signedOut", "登出")) ok("登出後回到未登入狀態，畫面沒有殘留", !(await snapshot()).hasBody, "");
await signIn("other@gmail.com");
if (await waitState("otherZodiac", "其他生肖資格")) {
  const s = await snapshot(); report("已登入、只有其他生肖資格（other@gmail.com，有屬鼠）", s);
  ok("其他生肖資格：在屬狗頁不載入全文，說明未開通本生肖", !s.hasBody && s.title.includes("尚未開放"), s.title);
}

// 4 切換到有資格的帳號
await signOut();
await waitState("signedOut", "登出");
await signIn("granted@gmail.com");
if (await waitState("granted", "有資格")) {
  await wait(500);
  const s = await snapshot(); report("已登入、具有閱讀資格（granted@gmail.com，有屬狗）", s);
  ok("有資格：載入並顯示全文", s.hasBody && s.bodyText.includes("測試章節一") && (await page.evaluate(() => document.querySelector(".zr-exclusive").innerText.includes("生肖：dog"))), s.bodyText);
  ok("有資格：登記推廣框隱藏，分隔線顯示", !s.promoShown && s.dividerShown, "");
  const toc = await page.evaluate(() => [...document.querySelectorAll(".zm-toc a")].map((a) => a.textContent.trim()));
  ok("有資格：全文有章節時產生章節目錄", toc.length === 2, toc.join("、"));
}

// 5 重新整理：維持登入與資格
await page.reload({ waitUntil: "load" });
if (await waitState("granted", "重新整理後")) ok("重新整理後：仍為有資格並顯示全文", (await snapshot()).hasBody, "");

// 6 從有資格切換到無資格帳號：全文必須清除
await signOut();
if (await waitState("signedOut", "有資格者登出")) ok("有資格者登出：全文立即清除", !(await snapshot()).hasBody, "");
await signIn("none@gmail.com");
if (await waitState("noAccess", "換成無資格帳號")) ok("換成無資格帳號：不殘留前一位的全文", !(await snapshot()).hasBody, "");
await page.reload({ waitUntil: "load" });
if (await waitState("noAccess", "無資格帳號重新整理")) ok("無資格帳號重新整理：仍為無資格", !(await snapshot()).hasBody, "");

// 7 跨頁：other@gmail.com 在屬鼠頁可讀
await signOut();
await waitState("signedOut", "登出");
await signIn("other@gmail.com");
await page.goto(`${base}/2027-zodiac-rat.html`, { waitUntil: "load" });
if (await waitState("granted", "屬鼠頁")) ok("屬鼠資格者在屬鼠頁：可讀全文", (await page.evaluate(() => document.querySelector(".zr-exclusive")?.innerText || "")).includes("生肖：rat"), "");

// 8 暫停開放：有資格者看到「尚未開放」，不顯示全文
await put("eventArticleBodies/dingwei-2027-rat", { status: "published", active: false, requiredPermission: "dingwei-2027-rat", content: BODY });
await page.reload({ waitUntil: "load" });
if (await waitState("paused", "暫停開放")) {
  const s = await snapshot(); report("已具備資格，但內容暫停開放（屬鼠資格者在屬鼠頁）", s);
  ok("暫停開放：有資格者看到「暫停開放」，不顯示全文", !s.hasBody && s.title.includes("暫停開放"), s.title);
  ok("暫停開放：說明已具備資格、不需重新登記", s.text.includes("已具備本生肖的閱讀資格") && s.text.includes("不需要重新登記"), s.text);
}
// 恢復開放後再重新整理：回到可閱讀
await put("eventArticleBodies/dingwei-2027-rat", { status: "published", active: true, requiredPermission: "dingwei-2027-rat", content: `${BODY}\n\n生肖：rat` });
await page.reload({ waitUntil: "load" });
if (await waitState("granted", "恢復開放")) ok("恢復開放：同一位信眾重新整理後可閱讀", (await snapshot()).hasBody, "");

// 9 帳號被停用但權限清單仍有本生肖：不得判成「暫停開放」
await signOut();
await waitState("signedOut", "登出");
await page.goto(`${base}/2027-zodiac-dog.html`, { waitUntil: "load" });
await signIn("disabled@gmail.com");
if (await waitState("noAccess", "停用帳號")) {
  const s = await snapshot(); report("帳號停用（權限清單有屬狗）", s);
  ok("停用帳號：顯示尚未取得閱讀資格，不顯示暫停開放或全文", !s.hasBody && !s.title.includes("暫停"), s.title);
}

await browser.close();
console.log("");
for (const x of results) console.log(x.filter(Boolean).join("  "));
const failed = results.filter((x) => x[0] === "FAIL").length;
console.log(`\n${results.length - failed}/${results.length} 通過`);
process.exit(failed ? 1 : 0);
