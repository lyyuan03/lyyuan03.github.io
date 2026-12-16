import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, devices } from "playwright";

// Entirely synthetic site and Gmail endpoints; no network requests or sending.
const source = await readFile(new URL("../article-admin.js", import.meta.url), "utf8");
const emails = Array.from({ length: 20 }, (_, i) => `test-${i}@example.invalid`);
const sender = "lyyuan03@gmail.com";
const title = "通知測試 <中文> & 2027";
const excerpt = "內文第一行\n第二行 & 測試";
const fixture = `<!doctype html><meta name="viewport" content="width=device-width"><form id="article-form"><input name="title"><input name="slug" value="sample"><textarea name="excerpt"></textarea><select name="status"><option value="published">發布</option><option value="draft">草稿</option></select><div class="save-actions"></div></form><div id="article-list"><div class="article-item is-active" data-id="sample"></div></div><script type="module" src="/article-admin.js"></script>`;
const mockFirestore = `export const collection = () => null; export const getDocs = async () => ({docs: ${JSON.stringify(emails)}.map(email => ({id:email,data:()=>({email,memberType:"sponsor-member",status:"active",paymentStatus:"paid",articleAccess:true,accessScope:"sponsor-paid-articles"})}))});`;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}) });
try {
  for (const [name, settings] of [["desktop", {viewport:{width:1280,height:800}}], ["iPad", devices["iPad Pro 11"]]]) {
    const context = await browser.newContext(settings);
    let requests = [];
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.hostname === "admin.example.invalid") {
        if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:fixture});
        if (url.pathname === "/article-admin.js") return route.fulfill({contentType:"text/javascript",body:source});
        if (url.pathname === "/firebase-config.js") return route.fulfill({contentType:"text/javascript",body:"export const db = {};"});
        return route.fulfill({contentType:"text/javascript",body:""});
      }
      if (url.hostname === "www.gstatic.com") return route.fulfill({contentType:"text/javascript",headers:{"Access-Control-Allow-Origin":"*"},body:mockFirestore});
      if (url.hostname === "mail.google.com") {
        requests.push(url);
        // Deliberately simulate Gmail dropping the compose parameters.
        return route.fulfill({contentType:"text/html",body:"<h1>Inbox (simulated)</h1>"});
      }
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto("https://admin.example.invalid/");
    await page.locator("[name=title]").fill(title);
    await page.locator("[name=excerpt]").fill(excerpt);
    const previewButton = page.getByRole("button", {name:"預覽通知信"});
    const notify = page.getByRole("button", {name:"開啟靈元院 Gmail 通知信"});
    const [preview] = await Promise.all([page.waitForEvent("popup"), previewButton.click()]);
    await preview.locator("#notice-subject").waitFor();
    assert.equal(await preview.locator("#notice-subject").inputValue(), `靈元院文選｜${title}`);
    assert.ok((await preview.locator("#notice-body").inputValue()).includes(excerpt));
    assert.ok((await preview.locator("#notice-body").inputValue()).includes("https://lyyuan.tw/articles.html?id=sample"));
    assert.deepEqual((await preview.locator("#notice-bcc").inputValue()).split(",").sort(), [...emails].sort());
    await preview.locator("#notice-subject").fill("人工修改主旨");
    await preview.locator("#notice-body").fill("人工修改內文\n第二行");
    const [gmail] = await Promise.all([context.waitForEvent("page"), preview.locator("#open-compose").click()]);
    await gmail.getByText("Inbox (simulated)").waitFor();
    const check = (url, subject, body) => {
      assert.equal(decodeURIComponent(url.pathname), `/mail/u/${sender}/`);
      assert.equal(url.searchParams.get("authuser"), sender);
      assert.equal(url.searchParams.get("tf"), "cm");
      assert.equal(url.searchParams.get("to"), sender);
      assert.equal(url.searchParams.has("cc"), false);
      assert.deepEqual(url.searchParams.get("bcc").split(",").sort(), [...emails].sort());
      assert.equal(url.searchParams.get("su"), subject);
      assert.equal(url.searchParams.get("body"), body);
    };
    check(requests.at(-1), "人工修改主旨", "人工修改內文\n第二行");
    // The preview remains usable even when Gmail opens an inbox.
    assert.equal(await preview.locator("#notice-body").inputValue(), "人工修改內文\n第二行");
    assert.equal(await preview.locator("#notice-bcc").count(), 1);
    await preview.locator("details summary").click();
    await preview.locator("#copy-bcc").click();
    await preview.waitForFunction(() => /已複製|已選取文字/.test(document.getElementById("copy-status").textContent));
    const [gmailDirect] = await Promise.all([page.waitForEvent("popup"), notify.click()]);
    await gmailDirect.getByText("Inbox (simulated)").waitFor();
    check(requests.at(-1), `靈元院文選｜${title}`, `師兄／師姐您好：\n\n靈元院文選已有最新文章上架：\n\n《${title}》\n\n${excerpt}\n\n閱讀完整文章：\nhttps://lyyuan.tw/articles.html?id=sample\n\n請使用目前具有贊助文章閱讀資格的 Gmail 登入靈元院官網，即可閱讀完整內容。\n\n祝福吉祥　母娘護佑\n靈元院行政團隊`);
    await page.waitForFunction(() => /已送出 Gmail 開信請求/.test(document.getElementById("article-notification-status").textContent));
    await page.locator("[name=status]").selectOption("draft");
    assert.equal(await notify.isDisabled(), true);
    assert.equal(await previewButton.isDisabled(), true);
    assert.equal(requests.length, 2);
    await context.close();
    console.log(`PASS: ${name} notification preview, edit, account URL, BCC, simulated inbox fallback, draft guard`);
  }
} finally {
  await browser.close();
}
