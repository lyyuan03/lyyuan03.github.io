import "./article-admin-core.js?v=20261230-paid-save-logout-1";
import "./article-admin-paid-security.js?v=20261210-paid-marker-1";
import "./article-admin-secure-import.js?v=20260918-need-teacher-refresh-1";
import { db } from "./firebase-config.js?v=20260901-manual-only-1";
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const OFFICIAL_SENDER_EMAIL = "lyyuan03@gmail.com";
const SITE_URL = "https://lyyuan.tw";

const form = document.getElementById("article-form");
const listEl = document.getElementById("article-list");
const newButton = document.getElementById("new-article");
const saveActions = document.querySelector(".save-actions");
const adminToast = document.getElementById("admin-toast");

let previewButton = null;
let notifyButton = null;
let notifyStatus = null;
let toastTimer = null;

function currentArticleId() {
  return listEl?.querySelector(".article-item.is-active")?.dataset?.id || "";
}

function isPublished() {
  return form?.elements?.status?.value === "published";
}

function setNotificationStatus(message, state = "") {
  if (!notifyStatus) return;
  notifyStatus.textContent = message || "";
  if (state) notifyStatus.dataset.state = state;
  else delete notifyStatus.dataset.state;
}

function showToast(message, state = "success") {
  if (!adminToast) return;
  window.clearTimeout(toastTimer);
  adminToast.textContent = message;
  adminToast.className = `admin-toast is-visible is-${state}`;
  toastTimer = window.setTimeout(() => adminToast.classList.remove("is-visible"), state === "error" ? 6000 : 3600);
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function dateValue(value) {
  if (!value) return null;
  if (typeof value?.toDate === "function") return value.toDate();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function notExpired(value) {
  const expiry = dateValue(value);
  return !expiry || expiry > new Date();
}

function hasDirectSponsorAccess(member = {}) {
  return member.memberType === "sponsor-member"
    && member.status === "active"
    && member.paymentStatus === "paid"
    && member.articleAccess === true
    && member.accessScope === "sponsor-paid-articles"
    && member.disabled !== true
    && member.suspended !== true
    && !member.revokedAt
    && notExpired(member.expiresAt);
}

function hasWellnessArticleAccess(member = {}) {
  const benefit = member.wellnessBenefit || {};
  return benefit.status === "active"
    && benefit.articleAccess === true
    && notExpired(benefit.expiresAt);
}

async function collectArticleNotificationRecipients() {
  const snapshot = await getDocs(collection(db, "sponsorMemberAccess"));
  const emails = new Set();
  snapshot.docs.forEach((item) => {
    const member = item.data() || {};
    if (!hasDirectSponsorAccess(member) && !hasWellnessArticleAccess(member)) return;
    const email = normalizeEmail(member.email || item.id);
    if (email && email.includes("@") && email !== OFFICIAL_SENDER_EMAIL) emails.add(email);
  });
  return [...emails].sort((a, b) => a.localeCompare(b, "zh-TW"));
}

function currentArticleInfo() {
  const articleId = currentArticleId();
  const title = String(form?.elements?.title?.value || "靈元院最新文章").trim() || "靈元院最新文章";
  const excerpt = String(form?.elements?.excerpt?.value || "").trim();
  const slug = String(form?.elements?.slug?.value || "").trim();
  const routeId = slug || articleId;
  const url = `${SITE_URL}/articles.html?id=${encodeURIComponent(routeId)}`;
  return { articleId, title, excerpt, url };
}

function notificationEmailContent() {
  const article = currentArticleInfo();
  const subject = `靈元院文選｜${article.title}`;
  const body = `師兄／師姐您好：\n\n靈元院文選已有最新文章上架：\n\n《${article.title}》\n\n${article.excerpt ? `${article.excerpt}\n\n` : ""}閱讀完整文章：\n${article.url}\n\n請使用目前具有贊助文章閱讀資格的 Gmail 登入靈元院官網，即可閱讀完整內容。\n\n祝福吉祥　母娘護佑\n靈元院行政團隊`;
  return { ...article, subject, body };
}

function officialGmailComposeUrl(recipients, subject, body) {
  const address = encodeURIComponent(OFFICIAL_SENDER_EMAIL);
  const bcc = recipients.join(",");
  // 以官方信箱指定帳號（/u/<email>/ 與 authuser=<email>），避免開到瀏覽器中其他已登入的 Google 帳號。
  // 同時帶 view=cm 與 tf=cm，沿用 Gmail 目前的撰寫視窗參數。
  return `https://mail.google.com/mail/u/${address}/?authuser=${address}&view=cm&fs=1&tf=cm&to=${address}&bcc=${encodeURIComponent(bcc)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// iOS／iPadOS：Gmail 網頁版（mail.google.com）的撰寫參數在行動版常被忽略，只會停在收件匣；
// 改用 Gmail App 的撰寫連結 googlegmail:///co。iPadOS 的 Safari／Chrome 可能回報 Macintosh，需搭配觸控點數判斷。
function isIosOrIpados(nav = navigator) {
  const ua = String(nav?.userAgent || "");
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  const macLike = nav?.platform === "MacIntel" || /Macintosh/.test(ua);
  return macLike && Number(nav?.maxTouchPoints || 0) > 1;
}

// 只用 encodeURIComponent：空格是 %20（不會變成 +），換行是 %0A。會員一律放 BCC，to 留空。
function gmailAppComposeUrl(recipients, subject, body) {
  const bcc = recipients.join(",");
  return `googlegmail:///co?to=&bcc=${encodeURIComponent(bcc)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// iOS 點擊時不能等待非同步讀取（會失去使用者手勢而被擋下），因此事先載好會員名單。
let iosRecipientsCache = null;
let iosRecipientsLoading = null;
let iosRecipientsLoadedAt = 0;
const IOS_RECIPIENTS_MAX_AGE_MS = 5 * 60 * 1000;
let iosCopyPanel = null;
let iosCopyData = null;

function preloadIosNotificationRecipients(force = false) {
  if (!isIosOrIpados()) return;
  if (iosRecipientsLoading) return;
  if (!force && iosRecipientsCache && Date.now() - iosRecipientsLoadedAt < IOS_RECIPIENTS_MAX_AGE_MS) return;
  iosRecipientsLoading = collectArticleNotificationRecipients()
    .then((recipients) => {
      iosRecipientsCache = recipients;
      iosRecipientsLoadedAt = Date.now();
    })
    .catch(() => {
      // 不輸出錯誤內容，避免任何 Email 出現在 console。
    })
    .finally(() => {
      iosRecipientsLoading = null;
    });
}

function ensureIosCopyPanel() {
  if (iosCopyPanel || !saveActions) return iosCopyPanel;
  iosCopyPanel = document.createElement("div");
  iosCopyPanel.id = "ios-gmail-copy-panel";
  iosCopyPanel.hidden = true;
  iosCopyPanel.style.cssText = "flex-basis:100%;width:100%;margin-top:8px;padding:10px 12px;border:1px solid rgba(165,130,84,.45);border-radius:4px;font-size:14px;line-height:1.7";
  const buttonStyle = "margin:4px 8px 4px 0;padding:7px 11px;border:1px solid #a58254;border-radius:4px;background:transparent;color:inherit;font:inherit;cursor:pointer";
  iosCopyPanel.innerHTML = `<p id="ios-gmail-copy-hint" style="margin:0 0 6px">若 Gmail App 沒有開啟或沒有帶入內容，請用下方按鈕複製後，貼到 lyyuan03@gmail.com 的 Gmail 新郵件。會員請貼在「密件副本 BCC」。</p><button type="button" class="btn" data-ios-copy="bcc" style="${buttonStyle}">複製 BCC</button><button type="button" class="btn" data-ios-copy="subject" style="${buttonStyle}">複製主旨</button><button type="button" class="btn" data-ios-copy="body" style="${buttonStyle}">複製內文</button><span id="ios-gmail-copy-status" role="status" style="margin-left:4px"></span><textarea id="ios-gmail-copy-fallback" readonly aria-hidden="true" tabindex="-1" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0"></textarea>`;
  saveActions.appendChild(iosCopyPanel);
  iosCopyPanel.querySelectorAll("button[data-ios-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!iosCopyData) return;
      const text = iosCopyData[button.dataset.iosCopy] || "";
      const status = iosCopyPanel.querySelector("#ios-gmail-copy-status");
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = "已複製。";
      } catch {
        const fallback = iosCopyPanel.querySelector("#ios-gmail-copy-fallback");
        fallback.value = text;
        fallback.focus();
        fallback.select();
        let copied = false;
        try { copied = document.execCommand("copy"); } catch {}
        status.textContent = copied ? "已複製。" : "無法自動複製，請長按選取後手動複製。";
      }
    });
  });
  return iosCopyPanel;
}

function showIosCopyPanel(recipients, subject, body, hint) {
  const panel = ensureIosCopyPanel();
  if (!panel) return;
  iosCopyData = { bcc: recipients.join(","), subject, body };
  panel.querySelector("#ios-gmail-copy-hint").textContent = hint;
  panel.querySelector("#ios-gmail-copy-status").textContent = "";
  panel.hidden = false;
}

// 全程同步：不開新視窗、不 await，直接以使用者點擊手勢開啟 Gmail App。
function handleIosNotify() {
  const articleId = currentArticleId();
  if (!articleId || !isPublished()) return;
  if (!iosRecipientsCache) {
    preloadIosNotificationRecipients(true);
    setNotificationStatus("會員通知名單尚未載入完成，請稍候一兩秒再按一次。", "saving");
    showToast("會員通知名單尚未載入完成，請稍候再按一次。", "error");
    return;
  }
  const recipients = iosRecipientsCache;
  if (!recipients.length) {
    setNotificationStatus("目前沒有符合贊助文章閱讀資格的會員。", "error");
    showToast("目前沒有符合閱讀資格的會員，因此未建立通知信。", "error");
    return;
  }
  // 與「預覽通知信」共用 notificationEmailContent()。
  const mail = notificationEmailContent();
  const url = gmailAppComposeUrl(recipients, mail.subject, mail.body);
  showIosCopyPanel(
    recipients,
    mail.subject,
    mail.body,
    `已嘗試開啟 Gmail App（BCC ${recipients.length.toLocaleString("zh-TW")} 位）。若 Gmail App 沒有開啟或沒有帶入內容，請用下方按鈕複製後，貼到 ${OFFICIAL_SENDER_EMAIL} 的 Gmail 新郵件；會員請貼在「密件副本 BCC」。請確認寄件帳號為 ${OFFICIAL_SENDER_EMAIL}，確認內容後再手動按「傳送」。`
  );
  setNotificationStatus(`已開啟 Gmail App 通知信｜${OFFICIAL_SENDER_EMAIL}｜BCC ${recipients.length.toLocaleString("zh-TW")} 位｜若沒有帶入內容，請用下方複製按鈕`, "success");
  preloadIosNotificationRecipients(true);
  window.location.href = url;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// iPad／iPhone 的行動版 Gmail 網頁不一定會帶入撰寫參數，因此新視窗先顯示與「預覽通知信」
// 相同的內容、BCC 名單與逐欄複製按鈕，再由使用者點擊連結開啟 Gmail（保留使用者手勢）。
function renderGmailHandoff(targetWindow, recipients, subject, body) {
  const url = officialGmailComposeUrl(recipients, subject, body);
  const bcc = recipients.join(",");
  const doc = targetWindow.document;
  const buttonStyle = "display:inline-block;box-sizing:border-box;margin:6px 8px 4px 0;padding:9px 13px;border:1px solid #606330;border-radius:4px;font:inherit;font-size:14px;color:#606330;background:white;cursor:pointer";
  doc.open();
  doc.write(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>靈元院文章通知信</title></head><body style="margin:0;background:#f3eee5;color:#2c261f;font-family:-apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif"><div style="max-width:760px;margin:24px auto;padding:0 18px"><div style="background:#17130d;color:#f5f0e8;padding:18px 20px;line-height:1.8"><strong>文章通知信預覽</strong><br><span style="font-size:13px;color:#d8c7a7">寄件帳號：${OFFICIAL_SENDER_EMAIL}<br>收件方式：密件副本 BCC<br>預計通知：${recipients.length.toLocaleString("zh-TW")} 位</span></div><div style="background:white;padding:22px 24px;border:1px solid #d8c7a7"><p style="margin:0 0 14px"><a id="open-gmail-compose" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="${buttonStyle};background:#606330;color:white;text-decoration:none;font-size:16px">在靈元院 Gmail 開啟撰寫視窗</a></p><p style="font-size:14px;line-height:1.7;color:#594f47;margin:0 0 14px">開啟後請確認寄件者為 ${OFFICIAL_SENDER_EMAIL}，且主旨、內文與密件副本都與下方相同，再手動按「傳送」。此頁不會寄出任何信件。<br>若 Gmail 沒有帶入內容（例如 iPad 行動版 Gmail 只顯示收件匣或空白新郵件），請保留本頁，用下方按鈕逐欄複製後貼到 ${OFFICIAL_SENDER_EMAIL} 的新郵件。若 Safari 登入了多個 Google 帳號而開到其他帳號，請先在 Gmail 切換到 ${OFFICIAL_SENDER_EMAIL}。</p><div style="font-size:13px;color:#8a7354;margin-bottom:6px">主旨：<span id="handoff-subject">${escapeHtml(subject)}</span></div><button type="button" data-copy="handoff-subject" style="${buttonStyle}">複製主旨</button><pre id="handoff-body" style="white-space:pre-wrap;font:16px/1.9 -apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif">${escapeHtml(body)}</pre><button type="button" data-copy="handoff-body" style="${buttonStyle}">複製內文</button><details style="margin-top:14px"><summary style="cursor:pointer;font-size:14px;color:#594f47">密件副本名單（${recipients.length.toLocaleString("zh-TW")} 位，僅供行政使用）</summary><textarea id="handoff-bcc" readonly rows="4" style="box-sizing:border-box;width:100%;margin-top:8px;padding:8px;font:14px/1.6 inherit">${escapeHtml(bcc)}</textarea><br><button type="button" data-copy="handoff-bcc" style="${buttonStyle}">複製密件副本</button></details><p id="handoff-copy-status" role="status" style="font-size:14px;color:#606330"></p></div></div></body></html>`);
  doc.close();
  const status = doc.getElementById("handoff-copy-status");
  doc.querySelectorAll("button[data-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      const field = doc.getElementById(button.dataset.copy);
      const text = field.value ?? field.textContent;
      try {
        await targetWindow.navigator.clipboard.writeText(text);
        status.textContent = "已複製。請貼到官方 Gmail 的對應欄位。";
      } catch {
        if (typeof field.select === "function") {
          field.focus();
          field.select();
        } else {
          const range = doc.createRange();
          range.selectNodeContents(field);
          const selection = targetWindow.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        }
        status.textContent = "已選取文字。請使用裝置的複製功能。";
      }
    });
  });
  return url;
}

function prepareGmailWindow() {
  const emailWindow = window.open("about:blank", "_blank");
  if (!emailWindow) return null;
  emailWindow.document.title = "準備靈元院文章通知信";
  emailWindow.document.body.innerHTML = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif;padding:32px;color:#594F47;line-height:1.8">正在以靈元院官方信箱 <strong>${OFFICIAL_SENDER_EMAIL}</strong> 建立文章通知信，請稍候…</div>`;
  return emailWindow;
}

function openOfficialGmailDraft(recipients, subject, body, emailWindow = null) {
  const url = officialGmailComposeUrl(recipients, subject, body);
  const draftWindow = emailWindow && !emailWindow.closed ? emailWindow : prepareGmailWindow();
  if (!draftWindow) {
    alert("瀏覽器阻擋了 Gmail 新視窗。請允許 lyyuan.tw 開啟彈出式視窗後再試一次；目前後台頁面會保留不變。");
    return false;
  }
  renderGmailHandoff(draftWindow, recipients, subject, body);
  try { draftWindow.opener = null; } catch {}
  return true;
}

function updateButtonState() {
  const enabled = Boolean(currentArticleId()) && isPublished();
  [previewButton, notifyButton].forEach((button) => {
    if (!button) return;
    button.disabled = !enabled;
    button.title = enabled ? "" : "文章發布後才能建立通知信";
  });
  if (enabled) preloadIosNotificationRecipients();
  if (!enabled) setNotificationStatus("文章發布後，即可預覽並以靈元院 Gmail 建立上架通知信。", "");
  else if (notifyStatus?.textContent?.includes("文章發布後")) setNotificationStatus("");
}

async function handlePreview() {
  const articleId = currentArticleId();
  if (!articleId || !isPublished()) return;
  const previewWindow = window.open("", "_blank");
  if (!previewWindow) {
    showToast("瀏覽器封鎖了新分頁，請允許彈出式視窗後再試。", "error");
    return;
  }
  previewButton.disabled = true;
  setNotificationStatus("正在整理通知名單與內容…", "saving");
  try {
    const [recipients, mail] = await Promise.all([
      collectArticleNotificationRecipients(),
      Promise.resolve(notificationEmailContent())
    ]);
    previewWindow.document.open();
    previewWindow.document.write(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>文章通知信預覽</title></head><body style="margin:0;background:#f3eee5;color:#2c261f;font-family:-apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif"><div style="max-width:760px;margin:24px auto;padding:0 18px"><div style="background:#17130d;color:#f5f0e8;padding:18px 20px;line-height:1.8"><strong>文章通知信預覽</strong><br><span style="font-size:13px;color:#d8c7a7">寄件帳號：${OFFICIAL_SENDER_EMAIL}<br>收件方式：密件副本 BCC<br>預計通知：${recipients.length.toLocaleString("zh-TW")} 位</span></div><div style="background:white;padding:30px;border:1px solid #d8c7a7"><div style="font-size:13px;color:#8a7354;margin-bottom:10px">主旨：${mail.subject}</div><pre style="white-space:pre-wrap;font:16px/1.9 -apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif">${mail.body.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</pre></div></div></body></html>`);
    previewWindow.document.close();
    setNotificationStatus(`預覽完成｜靈元院 Gmail｜預計通知 ${recipients.length.toLocaleString("zh-TW")} 位`, "success");
  } catch (error) {
    previewWindow.close();
    console.error(error);
    setNotificationStatus("無法取得會員通知名單，請確認管理員權限後再試。", "error");
    showToast("無法取得會員通知名單。", "error");
  } finally {
    updateButtonState();
  }
}

async function handleNotify() {
  const articleId = currentArticleId();
  if (!articleId || !isPublished()) return;

  const emailWindow = prepareGmailWindow();
  if (!emailWindow) {
    showToast("瀏覽器阻擋了 Gmail 新視窗。請允許 lyyuan.tw 開啟彈出式視窗後再試。", "error");
    return;
  }

  notifyButton.disabled = true;
  previewButton.disabled = true;
  setNotificationStatus("正在建立靈元院 Gmail 通知草稿…", "saving");

  try {
    const recipients = await collectArticleNotificationRecipients();
    if (!recipients.length) {
      emailWindow.document.body.innerHTML = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif;padding:32px;color:#594F47;line-height:1.8"><strong>目前沒有符合贊助文章閱讀資格的會員。</strong><br><br>此視窗不會寄出任何信件，可以直接關閉。</div>`;
      setNotificationStatus("目前沒有符合贊助文章閱讀資格的會員。", "error");
      showToast("目前沒有符合閱讀資格的會員，因此未建立通知信。", "error");
      return;
    }

    const mail = notificationEmailContent();
    const opened = openOfficialGmailDraft(recipients, mail.subject, mail.body, emailWindow);
    if (!opened) return;

    setNotificationStatus(`已整理通知信｜${OFFICIAL_SENDER_EMAIL}｜BCC ${recipients.length.toLocaleString("zh-TW")} 位｜請在新視窗按「在靈元院 Gmail 開啟撰寫視窗」`, "success");
    showToast("已整理通知信內容，請在新視窗開啟靈元院 Gmail，確認內容與收件名單後再按傳送。", "success");
  } catch (error) {
    console.error(error);
    if (!emailWindow.closed) {
      emailWindow.document.body.innerHTML = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif;padding:32px;color:#8b3f35;line-height:1.8"><strong>通知草稿建立失敗。</strong><br><br>無法取得會員名單，請回到文章後台再試一次。</div>`;
    }
    setNotificationStatus("通知信尚未建立｜無法取得會員名單。", "error");
    showToast("無法取得會員通知名單，請確認管理員權限後再試。", "error");
  } finally {
    updateButtonState();
  }
}

function installNotificationControls() {
  if (!saveActions || document.getElementById("preview-article-notification")) return;

  previewButton = document.createElement("button");
  previewButton.id = "preview-article-notification";
  previewButton.className = "btn";
  previewButton.type = "button";
  previewButton.textContent = "預覽通知信";
  previewButton.addEventListener("click", handlePreview);

  notifyButton = document.createElement("button");
  notifyButton.id = "notify-article-subscribers";
  notifyButton.className = "btn primary";
  notifyButton.type = "button";
  notifyButton.textContent = "開啟靈元院 Gmail 通知信";
  notifyButton.addEventListener("click", (event) => {
    if (isIosOrIpados()) {
      handleIosNotify();
      return;
    }
    handleNotify(event);
  });

  notifyStatus = document.createElement("span");
  notifyStatus.id = "article-notification-status";
  notifyStatus.className = "save-status-inline";
  notifyStatus.setAttribute("role", "status");
  notifyStatus.setAttribute("aria-live", "polite");

  const deleteButton = document.getElementById("delete-article");
  saveActions.insertBefore(previewButton, deleteButton || null);
  saveActions.insertBefore(notifyButton, deleteButton || null);
  saveActions.insertBefore(notifyStatus, deleteButton || null);
  updateButtonState();
}

installNotificationControls();
preloadIosNotificationRecipients(true);
form?.elements?.status?.addEventListener("change", updateButtonState);
listEl?.addEventListener("click", () => queueMicrotask(() => {
  updateButtonState();
  preloadIosNotificationRecipients();
}));
newButton?.addEventListener("click", () => queueMicrotask(updateButtonState));
form?.addEventListener("submit", () => window.setTimeout(updateButtonState, 700));

const observer = new MutationObserver(updateButtonState);
if (listEl) observer.observe(listEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

const ADMIN_WELLNESS_OLD_LABEL = "養生療癒";
const ADMIN_WELLNESS_NEW_LABEL = "養生療遇";

function replaceAdminWellnessWording(root = document) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach((node) => {
    if (node.nodeValue?.includes(ADMIN_WELLNESS_OLD_LABEL)) {
      node.nodeValue = node.nodeValue.replaceAll(ADMIN_WELLNESS_OLD_LABEL, ADMIN_WELLNESS_NEW_LABEL);
    }
  });

  document.querySelectorAll('[placeholder*="養生療癒"],[title*="養生療癒"],[aria-label*="養生療癒"]').forEach((element) => {
    ["placeholder", "title", "aria-label"].forEach((attribute) => {
      const value = element.getAttribute(attribute);
      if (value?.includes(ADMIN_WELLNESS_OLD_LABEL)) {
        element.setAttribute(attribute, value.replaceAll(ADMIN_WELLNESS_OLD_LABEL, ADMIN_WELLNESS_NEW_LABEL));
      }
    });
  });
}

replaceAdminWellnessWording();
new MutationObserver(() => replaceAdminWellnessWording()).observe(document.body, { childList: true, subtree: true });
