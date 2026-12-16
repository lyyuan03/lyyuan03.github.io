import "./article-admin-core.js?v=20261210-paid-marker-1";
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
  // Gmail redirects the account-qualified path to the current session's account
  // index. Use the compose parameter observed on that redirect as well as view.
  return `https://mail.google.com/mail/u/${address}/?authuser=${address}&view=cm&fs=1&tf=cm&to=${address}&bcc=${encodeURIComponent(bcc)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function renderNotificationPreview(previewWindow, recipients, mail) {
  const doc = previewWindow.document;
  doc.open();
  doc.write(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>文章通知信預覽</title><style>body{margin:0;background:#f3eee5;color:#2c261f;font-family:-apple-system,BlinkMacSystemFont,'Noto Sans TC','Microsoft JhengHei',sans-serif}main{max-width:760px;margin:24px auto;padding:0 18px}header{background:#17130d;color:#f5f0e8;padding:18px 20px;line-height:1.8}header span{font-size:13px;color:#d8c7a7}section{background:white;padding:20px;border:1px solid #d8c7a7}label{display:block;margin-top:14px;font-size:14px;color:#594f47}input,textarea{box-sizing:border-box;width:100%;padding:10px;border:1px solid #d8c7a7;border-radius:4px;font:inherit;line-height:1.6;color:inherit}textarea{font:16px/1.8 -apple-system,BlinkMacSystemFont,'Noto Sans TC',sans-serif;resize:vertical}button,a.action{display:inline-block;box-sizing:border-box;margin:8px 8px 4px 0;padding:10px 14px;border:1px solid #606330;border-radius:4px;font:inherit;color:#606330;background:white;text-decoration:none;cursor:pointer}a.action{background:#606330;color:white}p{font-size:14px;line-height:1.6}details{margin-top:16px}</style></head><body><main><header><strong>文章通知信預覽</strong><br><span>寄件帳號：${OFFICIAL_SENDER_EMAIL}<br>收件方式：密件副本 BCC<br>預計通知：${recipients.length.toLocaleString("zh-TW")} 位</span></header><section><label for="notice-subject">主旨</label><input id="notice-subject"><button id="copy-subject" type="button">複製主旨</button><label for="notice-body">內文</label><textarea id="notice-body" rows="14"></textarea><button id="copy-body" type="button">複製內文</button><details><summary>密件副本名單（僅供行政使用）</summary><label for="notice-bcc">BCC</label><textarea id="notice-bcc" rows="4" readonly></textarea><button id="copy-bcc" type="button">複製密件副本</button></details><p><a class="action" id="open-compose" target="_blank" rel="noopener noreferrer">開啟靈元院 Gmail 通知信</a><a id="open-inbox" target="_blank" rel="noopener noreferrer">開啟官方 Gmail</a></p><p>請在 Gmail 確認寄件者為 ${OFFICIAL_SENDER_EMAIL}，且主旨、內文及密件副本均正確，再手動寄送。若只進入收件匣，請在 Gmail 切換「電腦版網站」後重試；也可保留本頁，複製主旨、內文與 BCC 至官方帳號的新郵件。</p><p id="copy-status" role="status"></p></section></main></body></html>`);
  doc.close();

  const subject = doc.getElementById("notice-subject");
  const body = doc.getElementById("notice-body");
  const bcc = doc.getElementById("notice-bcc");
  const compose = doc.getElementById("open-compose");
  const status = doc.getElementById("copy-status");
  subject.value = mail.subject;
  body.value = mail.body;
  bcc.value = recipients.join(",");
  doc.getElementById("open-inbox").href = `https://mail.google.com/mail/u/${encodeURIComponent(OFFICIAL_SENDER_EMAIL)}/?authuser=${encodeURIComponent(OFFICIAL_SENDER_EMAIL)}`;
  const updateLink = () => {
    if (recipients.length) compose.href = officialGmailComposeUrl(recipients, subject.value, body.value);
    else {
      compose.removeAttribute("href");
      compose.setAttribute("aria-disabled", "true");
      status.textContent = "目前沒有符合閱讀資格的會員。";
    }
  };
  updateLink();
  subject.addEventListener("input", updateLink);
  body.addEventListener("input", updateLink);
  for (const [id, field] of [["copy-subject", subject], ["copy-body", body], ["copy-bcc", bcc]]) {
    doc.getElementById(id).addEventListener("click", async () => {
      try {
        await previewWindow.navigator.clipboard.writeText(field.value);
        status.textContent = "已複製。請貼到官方 Gmail 的對應欄位。";
      } catch {
        field.focus();
        field.select();
        field.setSelectionRange(0, field.value.length);
        status.textContent = "已選取文字。請使用裝置的複製功能。";
      }
    });
  }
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
  draftWindow.location.href = url;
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
    renderNotificationPreview(previewWindow, recipients, mail);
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

    setNotificationStatus(`已送出 Gmail 開信請求｜預計 BCC ${recipients.length.toLocaleString("zh-TW")} 位｜若未帶入內容，請開啟「預覽通知信」`, "");
    showToast("請在 Gmail 確認寄件者、主旨、內文與 BCC；若只進入收件匣，請回後台開啟預覽通知信。", "info");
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
  notifyButton.addEventListener("click", handleNotify);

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
form?.elements?.status?.addEventListener("change", updateButtonState);
listEl?.addEventListener("click", () => queueMicrotask(updateButtonState));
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

