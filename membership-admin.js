import { auth, db, isAdminEmail } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const OFFICIAL_SENDER_EMAIL = "lyyuan03@gmail.com";

const settingsForm = document.getElementById("membership-settings-form");
const memberForm = document.getElementById("member-form");
const statusEl = document.getElementById("membership-status");
const listEl = document.getElementById("membership-list");
const summaryEl = document.getElementById("member-summary");
const monthsEl = document.getElementById("member-months");
const amountEl = document.getElementById("member-amount");
const activateButton = document.getElementById("member-activate");
const sendPaymentButton = document.getElementById("member-send-payment");
const resetButton = document.getElementById("member-form-reset");

let settings = {
  sponsorPromoLimit: 200,
  sponsorPromoPrice1: 150,
  sponsorPromoPrice3: 400,
  sponsorRegularPrice1: 180,
  sponsorRegularPrice3: 500,
  paymentDays: 3,
  reservationHours: 24,
  sponsorPromoPaymentUrl: "",
  sponsorRegularPaymentUrl: "",
  ecpayUrl: ""
};
let offerStatus = null;
let members = [];
let discountHistory = new Map();

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[char]));
}

function normalizeEmail(value = "") {
  return value.trim().toLowerCase();
}

function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function dateValue(value) {
  if (!value) return null;
  if (typeof value?.toDate === "function") return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = dateValue(value);
  return date ? new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium" }).format(date) : "尚未開通";
}

// 方案一律以天數顯示：1 個月方案 = 30 天、3 個月方案 = 90 天。
function planDaysLabel(months) {
  return Number(months) === 3 ? "90 天" : "30 天";
}

function activationEmailContent(member = {}) {
  const name = String(member.name || "會員").trim() || "會員";
  const email = normalizeEmail(member.email || "");
  const months = Number(member.planMonths) === 3 ? 3 : 1;
  const priceLabel = member.priceTier === "regular" ? "原價／續期價格" : "首次購買優惠";
  const subject = `靈元院贊助專屬文章會員｜開通通知`;
  const body = `${name}　師兄/師姐您好：

您的「靈元院贊助專屬文章會員」已完成開通。

登入 Gmail：${email}
會員方案：${planDaysLabel(months)}
開通日期：${formatDate(member.startsAt || member.paidAt)}
資格到期日：${formatDate(member.expiresAt)}
閱讀範圍：起算日前 30 天起發表的贊助專屬文章，資格到期後即無法閱讀（到期後 7 天內重新加入，沿用原起算日；超過 7 天則以重新加入當天重新起算）
本次方案：${priceLabel}
實收金額：新台幣 ${Number(member.amount || 0).toLocaleString("zh-TW")} 元

會員中心：
https://lyyuan.tw/member-dashboard.html

贊助專屬文章：
https://lyyuan.tw/articles.html

請使用上述 Gmail 登入靈元院官網，即可在會員中心查看資格與到期日，並閱讀贊助專屬文章。

如已完成付款但登入後仍未顯示資格，請直接回覆本信，由行政團隊協助確認。

祝福吉祥　母娘保佑
靈元院行政團隊`;
  return { email, subject, body };
}

function officialGmailComposeUrl(to, subject, body) {
  return `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(OFFICIAL_SENDER_EMAIL)}&view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function gmailComposeUrl(member = {}) {
  const { email, subject, body } = activationEmailContent(member);
  return officialGmailComposeUrl(email, subject, body);
}

function prepareNotificationWindow() {
  const draftWindow = window.open("about:blank", "_blank");
  if (!draftWindow) return null;
  draftWindow.document.title = "準備會員開通通知信";
  draftWindow.document.body.innerHTML = `<div style="font-family:sans-serif;padding:32px;color:#594F47">正在以靈元院官方信箱 ${OFFICIAL_SENDER_EMAIL} 建立會員開通通知信，請稍候…</div>`;
  return draftWindow;
}

function openActivationEmail(member = {}, draftWindow = null) {
  const url = gmailComposeUrl(member);
  const emailWindow = draftWindow && !draftWindow.closed
    ? draftWindow
    : prepareNotificationWindow();
  if (!emailWindow) {
    alert("瀏覽器阻擋了 Gmail 新視窗。請允許 lyyuan.tw 開啟彈出式視窗後再試一次；目前後台頁面會保留不變。");
    return false;
  }
  emailWindow.location.href = url;
  try { emailWindow.opener = null; } catch {}
  return true;
}

function sponsorHistoryRecord(member = {}, historicalStatus = "verified") {
  const startsAt = member.startsAt || member.firstJoinedAt || null;
  if (member.memberType !== "sponsor-member"
      || member.paymentStatus !== "paid"
      || member.articleAccess !== true
      || member.accessScope !== "sponsor-paid-articles"
      || Number(member.accessVersion || 0) < 2
      || !String(member.lastOrderNo || "").trim()
      || !startsAt
      || !member.expiresAt) return null;
  const record = {
    memberType: "sponsor-member",
    articleAccess: true,
    accessScope: "sponsor-paid-articles",
    accessVersion: 2,
    paymentStatus: "paid",
    startsAt,
    expiresAt: member.expiresAt,
    lastOrderNo: member.lastOrderNo,
    verified: true,
    historicalStatus,
    verificationSource: "payment",
    priceTier: member.priceTier || "regular",
    promotionSequence: member.promotionSequence || null,
    discountUsed: member.discountUsed === true || member.priceTier === "promo",
    discountUsedAt: member.discountUsedAt || (member.priceTier === "promo" ? member.paidAt || startsAt : null),
    discountPlan: member.discountPlan || (member.priceTier === "promo" ? `${Number(member.planMonths) === 3 ? 3 : 1}months` : null),
    discountAmount: Number(member.discountAmount || (member.priceTier === "promo" ? member.amount : 0)) || null,
    purchaseCount: Math.max(1, Number(member.purchaseCount || 1)),
    recordedAt: serverTimestamp()
  };
  if (historicalStatus === "ended") record.endedAt = serverTimestamp();
  return record;
}

async function writeSponsorHistory(email, member, historicalStatus = "verified") {
  const record = sponsorHistoryRecord(member, historicalStatus);
  if (!record) return;
  await setDoc(doc(db, "membershipHistory", email), {
    email,
    sponsor: record,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

function addMonths(date, months) {
  const result = new Date(date);
  const originalDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));
  return result;
}

// 贊助付費文章方案以天數計算：1 個月 = 30 天、3 個月 = 90 天。
const SPONSOR_PLAN_DAYS = { 1: 30, 3: 90 };
const ARTICLE_WINDOW_EFFECTIVE_AT = new Date("2026-09-30T16:00:00.000Z"); // 2026-10-01 00:00 臺北時間

function addPlanDays(date, months) {
  const days = SPONSOR_PLAN_DAYS[Number(months)] ?? Number(months) * 30;
  return new Date(new Date(date).getTime() + days * 24 * 60 * 60 * 1000);
}

// 付費文章閱讀範圍起算日（與 functions/article-window.js 同一規則）：
// 有效期間內續約，或到期後 7 天內重新付費，沿用原起算日；舊會員（沒有起算日）連續時以 1970-01-01 標記持續不受限制；
// 超過寬限期、停權或撤銷後重新加入，以今天重新起算。
const ARTICLE_WINDOW_GRACE_DAYS = 7;
function nextArticleWindowAnchor(member = {}, now = new Date()) {
  const expiresAt = dateValue(member.expiresAt);
  const continuous = member.status === "active"
    && member.disabled !== true
    && member.suspended !== true
    && !member.revokedAt
    && expiresAt
    && new Date(expiresAt.getTime() + ARTICLE_WINDOW_GRACE_DAYS * 24 * 60 * 60 * 1000) >= now;
  if (!continuous) return now;
  const explicit = dateValue(member.articleWindowStartsAt);
  if (explicit) return explicit;
  const startsAt = dateValue(member.startsAt);
  return startsAt && startsAt >= ARTICLE_WINDOW_EFFECTIVE_AT ? startsAt : new Date(0);
}

function selectedMonths() {
  const value = String(monthsEl.value || "");
  return value === "3" || value.endsWith("-3") ? 3 : 1;
}

function correctionMember() {
  if (memberForm?.dataset.mode !== "correction") return null;
  const originalEmail = normalizeEmail(document.getElementById("member-original-email")?.value || "");
  return members.find((item) => item.email === originalEmail) || null;
}

function correctedExpiry(member = {}, months = selectedMonths()) {
  const oldMonths = Number(member.planMonths) === 3 ? 3 : 1;
  const currentExpiry = dateValue(member.expiresAt);
  if (currentExpiry) {
    const diffDays = (SPONSOR_PLAN_DAYS[Number(months)] || 30) - (SPONSOR_PLAN_DAYS[oldMonths] || 30);
    return new Date(currentExpiry.getTime() + diffDays * 24 * 60 * 60 * 1000);
  }
  const start = dateValue(member.startsAt || member.paidAt || member.firstJoinedAt) || new Date();
  return addPlanDays(start, Number(months));
}

function setCorrectionMode(enabled) {
  if (!memberForm) return;
  const correctionButton = document.getElementById("member-correct-plan");
  const emailEl = document.getElementById("member-email");
  if (enabled) {
    memberForm.dataset.mode = "correction";
    if (emailEl) emailEl.readOnly = true;
    correctionButton?.classList.remove("hidden");
    sendPaymentButton?.classList.add("hidden");
    activateButton?.classList.add("hidden");
  } else {
    delete memberForm.dataset.mode;
    if (emailEl) emailEl.readOnly = false;
    correctionButton?.classList.add("hidden");
    sendPaymentButton?.classList.remove("hidden");
    activateButton?.classList.remove("hidden");
  }
}

function promotionAvailable() {
  return offerStatus ? offerStatus.promotionAvailable === true : true;
}

function discountRecordForEmail(email = "") {
  const normalized = normalizeEmail(email);
  const activeMember = members.find((item) => item.email === normalized);
  const historical = discountHistory.get(normalized)?.sponsor || {};
  const usedByActiveMember = activeMember?.discountUsed === true
    || activeMember?.priceTier === "promo"
    || Number(activeMember?.promotionSequence || 0) > 0;
  const usedByHistory = historical.discountUsed === true
    || historical.priceTier === "promo"
    || Number(historical.promotionSequence || 0) > 0
    || (historical.verified === true && !("discountUsed" in historical));
  return {
    activeMember,
    historical,
    discountUsed: usedByActiveMember || usedByHistory,
    purchaseCount: Math.max(
      Number(activeMember?.purchaseCount || 0),
      Number(historical.purchaseCount || 0),
      activeMember || historical.verified ? 1 : 0
    )
  };
}

function selectedEmail() {
  return normalizeEmail(document.getElementById("member-email")?.value || "");
}

function currentTier(email = selectedEmail()) {
  if (discountRecordForEmail(email).discountUsed) return "regular";
  return promotionAvailable() ? "promo" : "regular";
}

function planAmountForTier(months, tier = currentTier()) {
  const isThreeMonths = Number(months) === 3;
  if (tier === "regular") {
    return isThreeMonths ? settings.sponsorRegularPrice3 : settings.sponsorRegularPrice1;
  }
  return isThreeMonths ? settings.sponsorPromoPrice3 : settings.sponsorPromoPrice1;
}

function selectedPlanTier(email = selectedEmail()) {
  const correcting = correctionMember();
  if (correcting) return correcting.priceTier === "promo" ? "promo" : "regular";
  const requestedTier = String(monthsEl.value || "").startsWith("regular-") ? "regular" : "promo";
  if (requestedTier === "regular") return "regular";
  return currentTier(email);
}

function planAmount(months) {
  return planAmountForTier(months, selectedPlanTier());
}

function isCountedSponsorMember(member = {}) {
  return member.memberType === "sponsor-member"
    && member.paymentStatus === "paid";
}

function calculateOfferStatus() {
  const paidCount = members.filter(isCountedSponsorMember).length;
  const usedEmails = new Set();
  members.forEach((member) => {
    if (member.discountUsed === true || member.priceTier === "promo" || Number(member.promotionSequence || 0) > 0) {
      usedEmails.add(normalizeEmail(member.email));
    }
  });
  discountHistory.forEach((record, email) => {
    const sponsor = record?.sponsor || {};
    if (sponsor.discountUsed === true || sponsor.priceTier === "promo" || Number(sponsor.promotionSequence || 0) > 0
        || (sponsor.verified === true && !("discountUsed" in sponsor))) {
      usedEmails.add(normalizeEmail(email));
    }
  });
  const occupiedCount = usedEmails.size;
  const promoLimit = Number(settings.sponsorPromoLimit || 200);
  const remaining = Math.max(0, promoLimit - occupiedCount);
  return {
    ready: true,
    paidCount,
    pendingCount: 0,
    occupiedCount,
    promoLimit,
    remaining,
    promotionAvailable: remaining > 0,
    currentTier: remaining > 0 ? "promo" : "regular",
    promoPrice1: Number(settings.sponsorPromoPrice1 || 150),
    promoPrice3: Number(settings.sponsorPromoPrice3 || 400),
    regularPrice1: Number(settings.sponsorRegularPrice1 || 180),
    regularPrice3: Number(settings.sponsorRegularPrice3 || 500)
  };
}

async function publishOfferStatus() {
  offerStatus = calculateOfferStatus();
  const currentPaymentUrl = offerStatus.promotionAvailable
    ? settings.sponsorPromoPaymentUrl
    : settings.sponsorRegularPaymentUrl;
  await setDoc(doc(db, "articles", "sponsor-offer-status"), {
    status: "published",
    hidden: true,
    systemRecord: true,
    publicVersion: 2,
    title: "贊助閱讀方案名額狀態",
    category: "system",
    content: "",
    excerpt: "",
    ...offerStatus,
    promoPaymentUrl: String(settings.sponsorPromoPaymentUrl || "").trim(),
    regularPaymentUrl: String(settings.sponsorRegularPaymentUrl || "").trim(),
    currentPaymentUrl: String(currentPaymentUrl || "").trim(),
    publicUpdatedAt: new Date().toISOString(),
    updatedAt: serverTimestamp()
  }, { merge: true });
}

function installOfferAdminUi() {
  if (!settingsForm || document.getElementById("sponsor-offer-admin-status")) return;
  const promoPrice1 = document.getElementById("price-1");
  const promoPrice3 = document.getElementById("price-3");
  promoPrice1.readOnly = false;
  promoPrice3.readOnly = false;
  promoPrice1.closest(".field")?.querySelector("label")?.replaceChildren(document.createTextNode("首次優惠價｜30 天"));
  promoPrice3.closest(".field")?.querySelector("label")?.replaceChildren(document.createTextNode("首次優惠價｜90 天"));

  const grid = promoPrice1.closest(".grid");
  grid.insertAdjacentHTML("beforeend", `
    <div class="field"><label for="regular-price-1">原價／續期價｜30 天</label><input id="regular-price-1" type="number" min="1" step="1" value="180"></div>
    <div class="field"><label for="regular-price-3">原價／續期價｜90 天</label><input id="regular-price-3" type="number" min="1" step="1" value="500"></div>
    <div class="field"><label for="sponsor-promo-limit">首次優惠名額上限</label><input id="sponsor-promo-limit" type="number" min="1" step="1" value="200"></div>
  `);
  grid.insertAdjacentHTML("afterend", `
    <div id="sponsor-offer-admin-status" class="membership-summary" style="display:grid;gap:8px">
      <strong style="color:#CBAA77">首次購買優惠進度載入中…</strong>
    </div>
    <p class="membership-help">同一個 Email 僅享一次首次購買優惠。系統會同時檢查目前名單與永久歷史紀錄；已使用優惠者，後續購買或續期一律套用原價。</p>
    <div class="top-actions" style="margin-top:12px">
      <button id="sync-sponsor-public-offer" class="btn" type="button">立即同步前台名額與付款連結</button>
    </div>
  `);

  if (activateButton && !document.getElementById("member-correct-plan")) {
    const correctionButton = document.createElement("button");
    correctionButton.id = "member-correct-plan";
    correctionButton.className = "btn primary hidden";
    correctionButton.type = "button";
    correctionButton.textContent = "儲存方案更正";
    activateButton.insertAdjacentElement("beforebegin", correctionButton);
    correctionButton.addEventListener("click", () => saveMemberCorrection().catch(showError));
  }
}

function updatePlanOptions() {
  if (!monthsEl) return;
  const previousValue = String(monthsEl.value || "");
  const previousMonths = previousValue === "3" || previousValue.endsWith("-3") ? 3 : 1;
  const correcting = correctionMember();
  const correctionTier = correcting?.priceTier === "promo" ? "promo" : "regular";
  const promoEligible = correcting ? correctionTier === "promo" : currentTier() === "promo";
  const options = [
    { value: "promo-1", label: `30 天｜首次購買優惠 NT$${Number(settings.sponsorPromoPrice1).toLocaleString("zh-TW")}`, disabled: correcting ? correctionTier !== "promo" : !promoEligible },
    { value: "promo-3", label: `90 天｜首次購買優惠 NT$${Number(settings.sponsorPromoPrice3).toLocaleString("zh-TW")}`, disabled: correcting ? correctionTier !== "promo" : !promoEligible },
    { value: "regular-1", label: `30 天｜原價／續期價 NT$${Number(settings.sponsorRegularPrice1).toLocaleString("zh-TW")}`, disabled: correcting ? correctionTier !== "regular" : false },
    { value: "regular-3", label: `90 天｜原價／續期價 NT$${Number(settings.sponsorRegularPrice3).toLocaleString("zh-TW")}`, disabled: correcting ? correctionTier !== "regular" : false }
  ];
  monthsEl.replaceChildren(...options.map((item) => {
    const option = document.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    option.disabled = item.disabled;
    return option;
  }));
  const requested = options.find((item) => item.value === previousValue && !item.disabled);
  monthsEl.value = requested
    ? requested.value
    : `${correcting ? correctionTier : (promoEligible ? "promo" : "regular")}-${previousMonths}`;
}

function renderOfferStatus() {
  const target = document.getElementById("sponsor-offer-admin-status");
  if (!target) return;
  if (!offerStatus) {
    target.innerHTML = '<strong style="color:#D8BD91">優惠名額狀態暫時無法取得</strong>';
    return;
  }
  const used = Number(offerStatus.occupiedCount || 0);
  const limit = Number(offerStatus.promoLimit || settings.sponsorPromoLimit || 200);
  const remaining = Number(offerStatus.remaining || 0);
  const percentage = Math.min(100, Math.max(0, (used / Math.max(1, limit)) * 100));
  target.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
      <strong style="color:#CBAA77">前${limit}名首次優惠｜已使用 ${used} 人</strong>
      <span>${offerStatus.promotionAvailable ? `尚餘 ${remaining} 名` : "優惠名額已額滿"}</span>
    </div>
    <div style="height:8px;border:1px solid rgba(165,130,84,.26);background:rgba(4,8,3,.5)"><span style="display:block;width:${percentage}%;height:100%;background:#A58254"></span></div>
    <small style="color:rgba(245,240,232,.58)">目前正式會員 ${Number(offerStatus.paidCount || 0)} 人｜同一 Email 限享一次；續期固定套用原價</small>
  `;
}

function previewExpiry(existingExpiry = null) {
  const now = new Date();
  const currentExpiry = dateValue(existingExpiry);
  const base = currentExpiry && currentExpiry > now ? currentExpiry : now;
  return addPlanDays(base, selectedMonths());
}

function updatePlanPreview(forceAmount = false) {
  const email = selectedEmail();
  const originalEmail = normalizeEmail(document.getElementById("member-original-email").value);
  const existing = members.find((item) => item.email === (email || originalEmail));
  const correcting = correctionMember();
  const tier = selectedPlanTier(email || originalEmail);
  if (forceAmount || !amountEl.value) amountEl.value = String(planAmountForTier(selectedMonths(), tier) || "");

  if (correcting) {
    const oldMonths = Number(correcting.planMonths) === 3 ? 3 : 1;
    const expiry = correctedExpiry(correcting, selectedMonths());
    const priceText = tier === "promo" ? "首次購買優惠" : "原價／續期價";
    summaryEl.textContent = `方案更正模式｜原 ${planDaysLabel(oldMonths)} → ${planDaysLabel(selectedMonths())}｜${priceText} NT$${Number(amountEl.value || 0).toLocaleString("zh-TW")}｜更正後到期日 ${formatDate(expiry)}｜此操作只修正原紀錄，不會新增續期月份`;
    return;
  }

  const used = discountRecordForEmail(email || originalEmail).discountUsed;
  const tierText = tier === "promo"
    ? `首次購買優惠｜尚餘 ${offerStatus?.remaining ?? "—"} 名`
    : used ? "首次優惠：已使用｜本次套用原價／續期價" : "首次優惠名額已滿｜本次套用原價";
  summaryEl.textContent = `${tierText}｜本次 ${planDaysLabel(selectedMonths())}｜應繳 NT$${Number(amountEl.value || 0).toLocaleString("zh-TW")}｜付款確認後預計到期日 ${formatDate(previewExpiry(existing?.expiresAt))}`;
}

function resetMemberForm() {
  memberForm.reset();
  document.getElementById("member-original-email").value = "";
  setCorrectionMode(false);
  monthsEl.value = "promo-1";
  updatePlanOptions();
  updatePlanPreview(true);
}

async function loadSettings() {
  const snapshot = await getDoc(doc(db, "membershipSettings", "default"));
  const stored = snapshot.exists() ? snapshot.data() : {};
  settings = {
    ...settings,
    ...stored,
    sponsorPromoPrice1: positiveInteger(stored.sponsorPromoPrice1 ?? stored.price1, 150),
    sponsorPromoPrice3: positiveInteger(stored.sponsorPromoPrice3 ?? stored.price3, 400),
    sponsorRegularPrice1: positiveInteger(stored.sponsorRegularPrice1, 180),
    sponsorRegularPrice3: positiveInteger(stored.sponsorRegularPrice3, 500),
    sponsorPromoLimit: positiveInteger(stored.sponsorPromoLimit, 200),
    reservationHours: positiveInteger(stored.sponsorReservationHours, 24),
    sponsorPromoPaymentUrl: String(stored.sponsorPromoPaymentUrl || stored.ecpayUrl || "").trim(),
    sponsorRegularPaymentUrl: String(stored.sponsorRegularPaymentUrl || "").trim()
  };
  document.getElementById("price-1").value = String(settings.sponsorPromoPrice1);
  document.getElementById("price-3").value = String(settings.sponsorPromoPrice3);
  document.getElementById("regular-price-1").value = String(settings.sponsorRegularPrice1);
  document.getElementById("regular-price-3").value = String(settings.sponsorRegularPrice3);
  document.getElementById("sponsor-promo-limit").value = String(settings.sponsorPromoLimit);
  document.getElementById("ecpay-url").value = settings.sponsorPromoPaymentUrl || "";
  document.getElementById("regular-ecpay-url").value = settings.sponsorRegularPaymentUrl || "";
  updatePlanOptions();
  updatePlanPreview(true);
}

async function saveSettings(event) {
  event.preventDefault();
  settings = {
    ...settings,
    price1: positiveInteger(document.getElementById("price-1").value, 150),
    price3: positiveInteger(document.getElementById("price-3").value, 400),
    sponsorPromoPrice1: positiveInteger(document.getElementById("price-1").value, 150),
    sponsorPromoPrice3: positiveInteger(document.getElementById("price-3").value, 400),
    sponsorRegularPrice1: positiveInteger(document.getElementById("regular-price-1").value, 180),
    sponsorRegularPrice3: positiveInteger(document.getElementById("regular-price-3").value, 500),
    sponsorPromoLimit: positiveInteger(document.getElementById("sponsor-promo-limit").value, 200),
    sponsorPromoPaymentUrl: document.getElementById("ecpay-url").value.trim(),
    sponsorRegularPaymentUrl: document.getElementById("regular-ecpay-url").value.trim(),
    ecpayUrl: document.getElementById("ecpay-url").value.trim(),
    updatedAt: serverTimestamp()
  };
  await setDoc(doc(db, "membershipSettings", "default"), settings, { merge: true });
  statusEl.textContent = "首次優惠、原價／續期價、優惠名額與兩組付款連結已儲存";
  await loadOfferStatus();
  updatePlanPreview(true);
}

async function syncPublicOfferStatus(showMessage = false) {
  offerStatus = calculateOfferStatus();
  await publishOfferStatus();
  renderOfferStatus();
  updatePlanOptions();
  updatePlanPreview(true);
  if (showMessage) {
    statusEl.textContent = `前台已同步｜首次優惠已使用 ${offerStatus.occupiedCount} 人｜尚餘 ${offerStatus.remaining} 名`;
  }
}

async function loadOfferStatus() {
  try {
    await syncPublicOfferStatus(false);
  } catch (error) {
    console.warn("公開優惠名額狀態暫時無法更新。", error);
    renderOfferStatus();
  }
}

async function saveMemberCorrection() {
  if (!memberForm.reportValidity()) return;
  const member = correctionMember();
  if (!member) {
    statusEl.textContent = "請先從會員名單按「更正方案」再進行修改。";
    return;
  }

  const email = selectedEmail();
  if (email !== member.email) {
    statusEl.textContent = "方案更正不會變更登入 Gmail；如需更換 Email，請另行處理會員資料。";
    return;
  }

  const months = selectedMonths();
  const tier = member.priceTier === "promo" ? "promo" : "regular";
  const amount = planAmountForTier(months, tier);
  const expiresAt = correctedExpiry(member, months);
  const name = document.getElementById("member-name").value.trim();
  const note = document.getElementById("member-note").value.trim();
  const payload = {
    name,
    planMonths: months,
    amount,
    priceTier: tier,
    expiresAt: Timestamp.fromDate(expiresAt),
    note,
    correctedBy: auth.currentUser?.email || "",
    correctedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  if (tier === "promo") {
    payload.discountPlan = `${months}months`;
    payload.discountAmount = amount;
  }

  const correctionButton = document.getElementById("member-correct-plan");
  if (correctionButton) correctionButton.disabled = true;
  try {
    await setDoc(doc(db, "sponsorMemberAccess", email), payload, { merge: true });
    await writeSponsorHistory(email, { ...member, ...payload, correctedAt: new Date().toISOString() }, "verified");
    await loadMembers();
    statusEl.textContent = `會員方案已更正為 ${planDaysLabel(months)}｜金額 NT$${Number(amount).toLocaleString("zh-TW")}｜到期日 ${formatDate(expiresAt)}；未新增續期天數`;
    resetMemberForm();
  } finally {
    if (correctionButton) correctionButton.disabled = false;
  }
}

async function activateMember() {
  if (!memberForm.reportValidity()) return;
  const notificationWindow = prepareNotificationWindow();
  activateButton.disabled = true;
  const originalLabel = activateButton.textContent;
  activateButton.textContent = "正在開通…";
  try {
    const email = normalizeEmail(document.getElementById("member-email").value);
    const name = document.getElementById("member-name").value.trim();
    const months = selectedMonths();
    const existing = members.find((item) => item.email === email) || {};
    const discountRecord = discountRecordForEmail(email);
    offerStatus = calculateOfferStatus();
    const tier = selectedPlanTier(email);
    const amount = planAmountForTier(months, tier);
    const now = new Date();
    const currentExpiry = dateValue(existing.expiresAt);
    const base = currentExpiry && currentExpiry > now ? currentExpiry : now;
    const expiresAt = addPlanDays(base, months);
    const articleWindowStartsAt = nextArticleWindowAnchor(existing, now);
    const orderNo = String(existing.lastOrderNo || existing.pendingOrderNo || `MAN${Date.now().toString(36).toUpperCase()}`);
    const alreadyCounted = isCountedSponsorMember(existing);
    const sequence = tier === "promo"
      ? Number(existing.promotionSequence || (alreadyCounted ? offerStatus.occupiedCount : offerStatus.occupiedCount + 1))
      : null;
    const payload = {
      email,
      name,
      memberType: "sponsor-member",
      articleAccess: true,
      wellnessAccess: false,
      accessScope: "sponsor-paid-articles",
      accessVersion: 2,
      planMonths: months,
      amount,
      priceTier: tier,
      promotionSequence: sequence,
      discountUsed: discountRecord.discountUsed || tier === "promo",
      discountUsedAt: existing.discountUsedAt || discountRecord.historical.discountUsedAt || (tier === "promo" ? now.toISOString() : null),
      discountPlan: existing.discountPlan || discountRecord.historical.discountPlan || (tier === "promo" ? `${months}months` : null),
      discountAmount: Number(existing.discountAmount || discountRecord.historical.discountAmount || (tier === "promo" ? amount : 0)) || null,
      purchaseCount: discountRecord.purchaseCount + 1,
      paymentStatus: "paid",
      status: "active",
      disabled: false,
      suspended: false,
      revokedAt: deleteField(),
      firstJoinedAt: existing.firstJoinedAt || now.toISOString(),
      startsAt: now.toISOString(),
      articleWindowStartsAt: Timestamp.fromDate(articleWindowStartsAt),
      expiresAt: Timestamp.fromDate(expiresAt),
      paidAt: now.toISOString(),
      lastOrderNo: orderNo,
      pendingOrderNo: deleteField(),
      pendingPlanMonths: deleteField(),
      pendingAmount: deleteField(),
      pendingPriceTier: deleteField(),
      pendingPromotionSequence: deleteField(),
      pendingPaymentUrl: deleteField(),
      pendingPaymentDeadline: deleteField(),
      confirmedBy: auth.currentUser?.email || "",
      confirmedAt: serverTimestamp(),
      note: document.getElementById("member-note").value.trim(),
      updatedAt: serverTimestamp()
    };
    await setDoc(doc(db, "sponsorMemberAccess", email), payload, { merge: true });
    await writeSponsorHistory(email, payload, "verified");
    await loadMembers();
    openActivationEmail(payload, notificationWindow);
    statusEl.textContent = `付款已確認並開通｜到期日 ${formatDate(payload.expiresAt)}｜已用 ${OFFICIAL_SENDER_EMAIL} 建立通知草稿，請確認後按下寄送`;
    resetMemberForm();
  } catch (error) {
    if (notificationWindow && !notificationWindow.closed) notificationWindow.close();
    throw error;
  } finally {
    activateButton.disabled = false;
    activateButton.textContent = originalLabel;
  }
}

async function createPaymentOrder() {
  if (!memberForm.reportValidity()) return;
  offerStatus = calculateOfferStatus();
  updatePlanOptions();
  updatePlanPreview(true);
  openPaymentEmail();
}

function paymentDeadline() {
  const date = new Date(Date.now() + Number(settings.reservationHours || 24) * 60 * 60 * 1000);
  return formatDate(date);
}

function openPaymentEmail() {
  if (!memberForm.reportValidity()) return;
  offerStatus = calculateOfferStatus();
  const email = normalizeEmail(document.getElementById("member-email").value);
  const name = document.getElementById("member-name").value.trim() || "會員";
  const months = selectedMonths();
  const tier = selectedPlanTier(email);
  const amount = Number(planAmountForTier(months, tier)).toLocaleString("zh-TW");
  const paymentUrl = tier === "promo"
    ? String(settings.sponsorPromoPaymentUrl || "").trim()
    : String(settings.sponsorRegularPaymentUrl || "").trim();
  if (!paymentUrl) {
    alert(tier === "promo" ? "請先設定首次購買優惠付款連結。" : "請先設定原價／續期付款連結。");
    return;
  }
  amountEl.value = String(planAmountForTier(months, tier));
  const tierText = tier === "promo"
    ? `首次購買優惠（目前尚餘 ${offerStatus.remaining} 名）`
    : discountRecordForEmail(email).discountUsed ? "原價／續期價格（首次優惠已使用）" : "原價（首次優惠名額已滿）";
  const subject = `靈元院贊助專屬文章｜${planDaysLabel(months)}方案付款連結`;
  const body = `${name}您好：

您本次適用：${tierText}
觀看期間：${planDaysLabel(months)}（付款確認開通日起算）
應繳金額：新台幣 ${amount} 元

請由以下綠界連結完成付款：
${paymentUrl}

付款完成後，靈元院行政團隊核對款項，再以本信收件 Email（${email}）開通贊助專屬文章會員資格。

靈元院行政團隊`;
  statusEl.textContent = `已依正式會員名單判讀為「${tierText}」，正在以 ${OFFICIAL_SENDER_EMAIL} 開啟付款通知 Gmail 草稿。`;
  const url = officialGmailComposeUrl(email, subject, body);
  const emailWindow = window.open("about:blank", "_blank");
  if (!emailWindow) {
    alert("瀏覽器阻擋了 Gmail 新視窗。請允許 lyyuan.tw 開啟彈出式視窗後再試一次；目前後台頁面會保留不變。");
    return;
  }
  emailWindow.document.title = "準備付款通知信";
  emailWindow.document.body.innerHTML = `<div style="font-family:sans-serif;padding:32px;color:#594F47">正在以靈元院官方信箱 ${OFFICIAL_SENDER_EMAIL} 建立付款通知信，請稍候…</div>`;
  emailWindow.location.href = url;
  try { emailWindow.opener = null; } catch {}
}

function hasAuthoritativeSponsorAccess(member = {}) {
  const expiry = dateValue(member.expiresAt);
  return member.memberType === "sponsor-member"
    && member.status === "active"
    && member.paymentStatus === "paid"
    && member.articleAccess === true
    && member.accessScope === "sponsor-paid-articles"
    && Number(member.accessVersion || 0) >= 2
    && Boolean(String(member.lastOrderNo || "").trim())
    && member.disabled !== true
    && member.suspended !== true
    && !member.revokedAt
    && Boolean(expiry && expiry > new Date());
}

function renderMembers() {
  if (!members.length) {
    listEl.innerHTML = '<div class="empty">目前尚無已付款的贊助會員。歷史優惠資格仍會獨立保留。</div>';
    return;
  }
  listEl.innerHTML = `
    <section>
      <h4 style="margin:0 0 6px;color:#CBAA77;font-size:17px">已付款贊助會員（${members.length} 人）</h4>
      <p class="membership-help" style="margin-top:0">系統依 Email 永久記錄首次優惠資格；會員到期或自名單刪除後，優惠使用紀錄仍會保留。</p>
      ${members.map((member) => {
        const active = hasAuthoritativeSponsorAccess(member);
        const expiry = dateValue(member.expiresAt);
        const label = active
          ? "有效"
          : member.status === "active" && expiry && expiry > new Date()
            ? "權限資料待補齊"
            : "已到期";
        const discountUsed = discountRecordForEmail(member.email).discountUsed;
        const tier = discountUsed
          ? `首次優惠：已使用${member.promotionSequence ? `｜優惠序號 #${String(Number(member.promotionSequence)).padStart(3, "0")}` : ""}`
          : "首次優惠：未使用";
        return `<div class="member-row">
          <div>
            <strong>${escapeHtml(member.name || "未填姓名")}｜${label}</strong>
            <small>${escapeHtml(member.email)}｜${planDaysLabel(member.planMonths)}｜NT$${Number(member.amount || 0).toLocaleString("zh-TW")}｜${tier}｜到期 ${escapeHtml(formatDate(member.expiresAt))}</small>
          </div>
          <div class="member-row-actions">
            <button class="btn" type="button" data-notify="${escapeHtml(member.email)}">寄發開通通知</button>
            <button class="btn" type="button" data-correct="${escapeHtml(member.email)}">更正方案</button>
            <button class="btn" type="button" data-edit="${escapeHtml(member.email)}">編輯／續期</button>
            <button class="btn danger" type="button" data-delete="${escapeHtml(member.email)}">刪除</button>
          </div>
        </div>`;
      }).join("")}
    </section>`;
  listEl.querySelectorAll("[data-notify]").forEach((button) => button.addEventListener("click", () => {
    const member = members.find((item) => item.email === button.dataset.notify);
    if (member) openActivationEmail(member);
  }));
  listEl.querySelectorAll("[data-correct]").forEach((button) => button.addEventListener("click", () => correctMember(button.dataset.correct)));
  listEl.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => editMember(button.dataset.edit)));
  listEl.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", () => removeMember(button.dataset.delete)));
}

function correctMember(email) {
  const member = members.find((item) => item.email === email);
  if (!member) return;
  document.getElementById("member-original-email").value = member.email;
  document.getElementById("member-name").value = member.name || "";
  document.getElementById("member-email").value = member.email || "";
  setCorrectionMode(true);
  monthsEl.value = `${member.priceTier === "promo" ? "promo" : "regular"}-${Number(member.planMonths) === 3 ? "3" : "1"}`;
  amountEl.value = String(member.amount || "");
  document.getElementById("member-note").value = member.note || "";
  updatePlanOptions();
  updatePlanPreview(true);
  statusEl.textContent = "目前為方案更正模式：可修正 30 天／90 天方案，儲存時不會再新增一次續期。";
  memberForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

function editMember(email) {
  const member = members.find((item) => item.email === email);
  if (!member) return;
  setCorrectionMode(false);
  document.getElementById("member-original-email").value = member.email;
  document.getElementById("member-name").value = member.name || "";
  document.getElementById("member-email").value = member.email || "";
  monthsEl.value = `regular-${Number(member.planMonths) === 3 ? "3" : "1"}`;
  amountEl.value = String(member.amount || "");
  document.getElementById("member-note").value = member.note || "";
  updatePlanOptions();
  updatePlanPreview(true);
  memberForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function removeMember(email) {
  if (!confirm(`確定要刪除 ${email} 的會員資料嗎？`)) return;
  const member = members.find((item) => item.email === email);
  if (member) await writeSponsorHistory(email, member, "ended");
  await deleteDoc(doc(db, "sponsorMemberAccess", email));
  statusEl.textContent = "會員資料已刪除；符合條件的前期資格已保留於歷史紀錄";
  await Promise.all([loadMembers(), loadOfferStatus()]);
}

async function loadMembers() {
  const [snapshot, historySnapshot] = await Promise.all([
    getDocs(collection(db, "sponsorMemberAccess")),
    getDocs(collection(db, "membershipHistory"))
  ]);
  discountHistory = new Map(historySnapshot.docs.map((item) => [
    normalizeEmail(item.id),
    { id: item.id, ...item.data() }
  ]));
  members = snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((item) => isCountedSponsorMember(item))
    .sort((a, b) => String(a.email).localeCompare(String(b.email), "zh-TW"));
  offerStatus = calculateOfferStatus();
  renderMembers();
  renderOfferStatus();
  updatePlanOptions();
  updatePlanPreview(true);
  try {
    await syncPublicOfferStatus(false);
  } catch (error) {
    console.warn("公開優惠名額狀態暫時無法更新。", error);
  }
}

installOfferAdminUi();
settingsForm?.addEventListener("submit", (event) => saveSettings(event).catch(showError));
monthsEl?.addEventListener("change", () => updatePlanPreview(true));
document.getElementById("member-email")?.addEventListener("input", () => {
  updatePlanOptions();
  updatePlanPreview(true);
});
activateButton?.addEventListener("click", () => activateMember().catch(showError));
sendPaymentButton?.addEventListener("click", () => createPaymentOrder().catch(showError));
resetButton?.addEventListener("click", resetMemberForm);
document.getElementById("sync-sponsor-public-offer")?.addEventListener("click", () => {
  syncPublicOfferStatus(true).catch(showError);
});

function showError(error) {
  console.error(error);
  statusEl.textContent = error?.code === "permission-denied" ? "Firebase 會員權限尚未發布" : (error?.message || "會員資料處理失敗");
}

onAuthStateChanged(auth, async (user) => {
  if (!user || !isAdminEmail(user.email)) return;
  try {
    await loadSettings();
    await loadMembers();
    await syncPublicOfferStatus(true);
  } catch (error) {
    showError(error);
    listEl.innerHTML = '<div class="empty">會員資料暫時無法載入，請確認管理員登入狀態與 Firebase 規則。</div>';
  }
});
