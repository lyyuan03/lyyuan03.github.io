import { auth, db, provider, storage, isAdminEmail } from "./firebase-config.js?v=20260831-permissions-1";
// 大量靜態文章的載入不應阻塞管理員登入；即使單篇檔案失敗，仍須可進入 Firestore 後台。
let staticArticles = [];
const staticArticlesReady = import("./static-articles.js?v=20261006-collective-unconscious-1")
  .then((module) => { staticArticles = Array.isArray(module.staticArticles) ? module.staticArticles : []; })
  .catch((error) => { console.error("靜態文章清單載入失敗，繼續使用資料庫文章：", error); });
import { jinmuEventArticles } from "./jinmu-event-series.js?v=20260831-permissions-1";
import { signInWithPopup, signOut, onAuthStateChanged, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, addDoc, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getDownloadURL, ref, uploadBytes } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { resolveArticleThumbnailUrl, resolveThumbnailUrl } from "./article-thumbnail-url.js?v=20260918-photo-3";

const categoryLabels = {
  spiritual: "靈．修行",
  worldly: "人．俗世",
  "spirit-world": "異．靈界",
  reading: "思．讀物"
};

// Firestore 後台是文章唯一權威來源。
// GitHub 靜態文章只用於「尚未匯入後台」的文章，不得再反向覆寫既有後台內容。
const staticArticleSyncRevisions = new Map();
const staticImageSyncRevisions = new Map();
const SYSTEM_ARTICLE_IDS = new Set(["__article-thumbnail-settings", "sponsor-offer-status"]);
const ARTICLE_STATUS_INDEX_ID = "__article-publication-status";
const PAID_MARKER = "<!-- paid-only -->";
const PAID_BODY_COLLECTION = "paidArticleBodies";
const EVENT_BODY_COLLECTION = "eventArticleBodies";
const SPIRITUAL_GOOD_DEATH_ARTICLE_ID = "spiritual-good-death-last-visit";
const SPIRITUAL_GOOD_DEATH_THUMBNAIL = resolveThumbnailUrl("/assets/articles/spiritual-good-death/book-cover-thumb.jpg");
const SPIRITUAL_GOOD_DEATH_MEDIA_REVISION = "20260903-direct-book-cover-2";
const SPIRITUAL_GOOD_DEATH_IMAGE_PATHS = new Map([
  ["01-last-call.svg", "assets/articles/spiritual-good-death/01-last-call-final.png?v=20260903-final"],
  ["02-greater-self.svg", "assets/articles/spiritual-good-death/02-greater-self-final.png?v=20260903-final"],
  ["03-withdrawal-retreat.svg", "assets/articles/spiritual-good-death/03-withdrawal-retreat-final.png?v=20260903-final"],
  ["04-three-stages.svg", "assets/articles/spiritual-good-death/04-three-stages-final.png?v=20260903-final"],
  ["01-last-call-coverstyle-v4.svg", "assets/articles/spiritual-good-death/01-last-call-final.png?v=20260903-final"],
  ["02-greater-self-coverstyle-v4.svg", "assets/articles/spiritual-good-death/02-greater-self-final.png?v=20260903-final"],
  ["03-withdrawal-retreat-coverstyle-v4.svg", "assets/articles/spiritual-good-death/03-withdrawal-retreat-final.png?v=20260903-final"],
  ["04-three-stages-coverstyle-v4.svg", "assets/articles/spiritual-good-death/04-three-stages-final.png?v=20260903-final"]
]);

function normalizeSpiritualGoodDeathImageSrc(value = "") {
  const src = String(value || "").trim();
  if (!src) return src;
  for (const [legacyName, replacement] of SPIRITUAL_GOOD_DEATH_IMAGE_PATHS) {
    if (src.includes(legacyName)) return replacement;
  }
  return src;
}

function normalizeSpiritualGoodDeathContent(value = "") {
  return String(value || "").replace(
    /(?:https?:\/\/[^)\s]+\/)?assets\/articles\/spiritual-good-death\/([^)?\s]+)(?:\?[^)\s]*)?/g,
    (full, filename) => {
      const replacement = normalizeSpiritualGoodDeathImageSrc(filename);
      return replacement === filename ? full : replacement;
    }
  );
}

async function migrateSpiritualGoodDeathAdminMedia(snapshot) {
  const articleDoc = snapshot.docs.find((item) => item.id === SPIRITUAL_GOOD_DEATH_ARTICLE_ID);
  const settingsDoc = snapshot.docs.find((item) => item.id === "__article-thumbnail-settings");
  let changed = false;

  if (articleDoc) {
    const current = articleDoc.data() || {};
    const currentContent = String(current.content || "");
    const nextContent = normalizeSpiritualGoodDeathContent(currentContent);
    const payload = {};

    if (nextContent !== currentContent) {
      payload.previousContentBackup = currentContent;
      payload.previousContentBackupAt = serverTimestamp();
      payload.content = nextContent;
    }
    if (String(current.thumbnailImage || "") !== SPIRITUAL_GOOD_DEATH_THUMBNAIL) {
      payload.thumbnailImage = SPIRITUAL_GOOD_DEATH_THUMBNAIL;
    }
    if (String(current.adminMediaSyncRevision || "") !== SPIRITUAL_GOOD_DEATH_MEDIA_REVISION) {
      payload.adminMediaSyncRevision = SPIRITUAL_GOOD_DEATH_MEDIA_REVISION;
    }

    if (Object.keys(payload).length) {
      payload.updatedAt = serverTimestamp();
      await setDoc(doc(db, "articles", SPIRITUAL_GOOD_DEATH_ARTICLE_ID), payload, { merge: true });
      changed = true;
    }
  }

  if (settingsDoc) {
    const settingsData = settingsDoc.data() || {};
    const currentInline = settingsData.inlineImageSettings?.[SPIRITUAL_GOOD_DEATH_ARTICLE_ID];
    const currentThumb = settingsData.settings?.[SPIRITUAL_GOOD_DEATH_ARTICLE_ID];
    const settingsPayload = {};

    if (currentInline?.images?.length) {
      const nextImages = currentInline.images.map((item) => ({
        ...item,
        src: normalizeSpiritualGoodDeathImageSrc(item?.src || "")
      }));
      const inlineChanged = nextImages.some((item, index) => item.src !== String(currentInline.images[index]?.src || ""));
      if (inlineChanged) {
        settingsPayload.inlineImageSettings = {
          [SPIRITUAL_GOOD_DEATH_ARTICLE_ID]: {
            ...currentInline,
            images: nextImages
          }
        };
      }
    }

    if (String(currentThumb?.thumbnailImage || "") !== SPIRITUAL_GOOD_DEATH_THUMBNAIL) {
      settingsPayload.settings = {
        [SPIRITUAL_GOOD_DEATH_ARTICLE_ID]: {
          ...(currentThumb || {}),
          thumbnailImage: SPIRITUAL_GOOD_DEATH_THUMBNAIL
        }
      };
    }

    if (Object.keys(settingsPayload).length) {
      settingsPayload.updatedAt = serverTimestamp();
      await setDoc(doc(db, "articles", "__article-thumbnail-settings"), settingsPayload, { merge: true });
      changed = true;
    }
  }

  return changed;
}



let articles = [];
let currentId = null;
let metricsByArticle = new Map();

const gate = document.getElementById("login-gate");
const app = document.getElementById("admin-app");
const gateStatus = document.getElementById("gate-status");
const loginButton = document.getElementById("admin-login");
const logoutButton = document.getElementById("admin-logout");
const userLabel = document.getElementById("admin-user");
const listEl = document.getElementById("article-list");
const metricsEl = document.getElementById("article-metrics");
const form = document.getElementById("article-form");
const formFields = Object.fromEntries(
  ["title", "slug", "category", "status", "excerpt", "coverImage", "bookTitle", "bookAuthor", "bookPublisher", "bookPurchaseUrl", "bookCoverImage", "topics", "nextReadingId", "accessType", "content"]
    .map((name) => [name, form.elements.namedItem(name)])
);
const preview = document.getElementById("preview");
const saveStatus = document.getElementById("save-status");
const saveStatusInline = document.getElementById("save-status-inline");
const saveButton = document.getElementById("save-article");
const importButton = document.getElementById("import-static-article");
const adminToast = document.getElementById("admin-toast");
const deleteButton = document.getElementById("delete-article");
const newButton = document.getElementById("new-article");
const uploadButton = document.getElementById("upload-image");
const imageInput = document.getElementById("image-input");
const uploadStatus = document.getElementById("upload-status");
const exportButton = document.getElementById("export-articles");
const exportStatus = document.getElementById("export-status");
const accessTypeInput = document.getElementById("accessType");
const eventIdInput = document.getElementById("eventId");
const eventAccessField = document.getElementById("event-access-field");
let toastTimer = null;
let isSaving = false;
let eventOptions = [];

function bytesToBase64(bytes) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function wrapEventKeyForToken(eventKey, token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const wrappingKey = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    wrappingKey,
    new TextEncoder().encode(eventKey)
  );
  return { wrappedKey: bytesToBase64(new Uint8Array(wrapped)), iv: bytesToBase64(iv) };
}

async function encryptEventContent(content) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(content));
  const rawKey = await crypto.subtle.exportKey("raw", key);
  return {
    key: bytesToBase64(new Uint8Array(rawKey)),
    iv: bytesToBase64(iv),
    encryptedContent: bytesToBase64(new Uint8Array(encrypted))
  };
}

async function decryptEventContent(encryptedContent, iv, rawKey) {
  const key = await crypto.subtle.importKey("raw", base64ToBytes(rawKey), { name: "AES-GCM" }, false, ["decrypt"]);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(iv) },
    key,
    base64ToBytes(encryptedContent)
  );
  return new TextDecoder().decode(decrypted);
}

function renderEventOptions(selected = "") {
  if (!eventIdInput) return;
  const options = [...eventOptions];
  jinmuEventArticles.forEach((article) => {
    if (!options.some((event) => event.id === article.eventId)) options.push({ id: article.eventId, name: article.accessBadge });
  });
  eventIdInput.innerHTML = '<option value="">無指定活動</option>' + options.map((event) =>
    `<option value="${escapeHtml(event.id)}"${event.id === selected ? " selected" : ""}>${escapeHtml(event.name)}${event.status === "inactive" ? "（停用）" : ""}</option>`
  ).join("");
}

function toggleEventAccess() {
  if (!eventAccessField) return;
  const isEvent = accessTypeInput?.value === "event";
  eventAccessField.classList.remove("hidden");
  if (eventIdInput) eventIdInput.required = isEvent;
  const label = eventAccessField.querySelector('label[for="eventId"]');
  if (label) label.textContent = isEvent ? "指定活動（活動限定必選）" : "指定活動（選填）";
}

async function loadEventOptions() {
  try {
    const snapshot = await getDoc(doc(db, "membershipSettings", "eventManagement"));
    eventOptions = snapshot.exists() && Array.isArray(snapshot.data().events) ? snapshot.data().events : [];
  } catch (error) {
    console.warn("指定活動清單直接讀取失敗，改用活動管理模組已載入資料。", error);
    eventOptions = Array.isArray(window.__lyyuanActivityEvents) ? window.__lyyuanActivityEvents : [];
  }
  renderEventOptions(eventIdInput?.value || "");
  toggleEventAccess();
}

async function loadAdminEventKeys() {
  try {
    const snapshot = await getDoc(doc(db, "membershipSettings", "eventArticleKeys"));
    return snapshot.exists() ? snapshot.data().keys || {} : {};
  } catch (error) {
    console.warn("活動文章金鑰暫時無法載入；先載入文章列表，活動文章內文稍後再重試。", error);
    return {};
  }
}

async function saveAdminEventKey(articleId, key) {
  const ref = doc(db, "membershipSettings", "eventArticleKeys");
  const snapshot = await getDoc(ref);
  const keys = snapshot.exists() ? snapshot.data().keys || {} : {};
  await setDoc(ref, { keys: { ...keys, [articleId]: key }, updatedAt: serverTimestamp() }, { merge: true });
}

async function distributeEventKey(eventId, articleId, key) {
  const snapshot = await getDocs(collection(db, "memberAccess"));
  const participants = snapshot.docs.filter((item) => item.data().eventAccess?.[eventId]?.status === "active");
  await Promise.all(participants.map((item) => {
    const data = item.data();
    return setDoc(item.ref, {
      eventArticleKeys: { ...(data.eventArticleKeys || {}), [articleId]: key },
      updatedAt: serverTimestamp()
    }, { merge: true });
  }));
  return participants.length;
}

async function buildMagicLinkAccess(eventId, eventKey) {
  const snapshot = await getDoc(doc(db, "membershipSettings", "eventMagicLinkSecrets"));
  const records = snapshot.exists() ? Object.values(snapshot.data().links?.[eventId] || {}) : [];
  const access = {};
  for (const record of records) {
    if (!record?.token || !record.tokenHash) continue;
    const wrapped = await wrapEventKeyForToken(eventKey, record.token);
    access[record.tokenHash] = {
      ...wrapped,
      status: record.status,
      expiresAt: record.expiresAt
    };
  }
  return access;
}

const authPersistenceReady = setPersistence(auth, browserLocalPersistence)
  .then(() => true)
  .catch((error) => {
    console.error("管理員登入狀態保存設定失敗：", error);
    return false;
  });

function setSaveStatus(message, state = "") {
  saveStatus.textContent = message;
  if (saveStatusInline) {
    saveStatusInline.textContent = message;
    if (state) saveStatusInline.dataset.state = state;
    else delete saveStatusInline.dataset.state;
  }
}

function showAdminToast(message, state = "success") {
  if (!adminToast) return;
  window.clearTimeout(toastTimer);
  adminToast.textContent = message;
  adminToast.className = `admin-toast is-visible is-${state}`;
  toastTimer = window.setTimeout(() => {
    adminToast.classList.remove("is-visible");
  }, state === "error" ? 6000 : 3600);
}

function savedTimeLabel(date = new Date()) {
  return new Intl.DateTimeFormat("zh-TW", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(date);
}

function slugify(value) {
  const text = (value || "").trim().toLowerCase();
  const ascii = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || `article-${Date.now()}`;
}

function escapeHtml(value = "") {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[char]));
}

function renderInline(value = "") {
  return escapeHtml(value).replace(/!\[([^\]]*)\]\(([^\s)]+)\)/g, '<img src="$2" alt="$1">');
}

function renderContent(value = "") {
  return value
    .split(/\n{2,}/)
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return "";
      if (trimmed.startsWith("### ")) return `<h3>${renderInline(trimmed.slice(4))}</h3>`;
      if (trimmed.startsWith("## ")) return `<h2>${renderInline(trimmed.slice(3))}</h2>`;
      if (trimmed.startsWith("# ")) return `<h1>${renderInline(trimmed.slice(2))}</h1>`;
      return `<p>${renderInline(trimmed).replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}

function splitPaidContentForSave(value = "") {
  const content = String(value || "");
  const markerIndex = content.indexOf(PAID_MARKER);
  if (markerIndex < 0) return null;
  return {
    publicContent: content.slice(0, markerIndex).trim(),
    privateContent: content.slice(markerIndex + PAID_MARKER.length).trim()
  };
}

// 分隔記號不屬於會員正文；只剩記號的正文視為空白。
function stripPaidMarkers(value = "") {
  return String(value || "").split(PAID_MARKER).join("").trim();
}

function safePaidPublicContent(publicContent = "") {
  return (String(publicContent || "").trim() + "\n\n" + PAID_MARKER).trim();
}

async function sha256Text(value = "") {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value || "")));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function preparePaidArticleSave(articleId, data, existingData = null) {
  const privateRef = doc(db, PAID_BODY_COLLECTION, articleId);
  const privateSnapshot = await getDoc(privateRef);
  const previousPrivate = privateSnapshot.exists() ? privateSnapshot.data() || {} : {};
  const existingPrivateContent = stripPaidMarkers(previousPrivate.content);

  const split = splitPaidContentForSave(data.content);
  let publicContent = "";
  let privateContent = "";

  if (split) {
    publicContent = split.publicContent;
    privateContent = stripPaidMarkers(split.privateContent) || existingPrivateContent;
  } else {
    // 若編輯器因私有正文載入失敗而只顯示公開試閱，仍允許安全儲存公開文字；
    // 私有正文沿用 Firestore 既有版本，避免後台修改被卡住或誤刪全文。
    publicContent = String(data.content || "").trim();
    privateContent = existingPrivateContent;
  }

  if (!publicContent) throw new Error("PAID_PUBLIC_CONTENT_EMPTY");
  if (!privateContent) throw new Error("PAID_PRIVATE_CONTENT_EMPTY");

  const safeContent = safePaidPublicContent(publicContent);
  const previousHash = String(previousPrivate.contentHash || existingData?.paidContentHash || "");
  const contentHash = await sha256Text(privateContent);
  const contentChanged = contentHash !== previousHash || String(previousPrivate.content || "") !== privateContent;
  const previousVersion = Math.max(
    0,
    Number(previousPrivate.contentVersion || 0),
    Number(existingData?.paidContentVersion || 0)
  );
  const contentVersion = contentChanged ? previousVersion + 1 : Math.max(1, previousVersion);

  if (contentChanged || !privateSnapshot.exists()) {
    await setDoc(privateRef, {
      articleId,
      title: data.title,
      status: data.status === "draft" ? "draft" : "published",
      // 現有正文是空的或只剩記號時不寫備份欄位，保留上一份可用的備份。
      ...(existingPrivateContent ? {
        previousContentBackup: existingPrivateContent,
        previousContentHashBackup: String(previousPrivate.contentHash || ""),
        previousContentVersionBackup: Number(previousPrivate.contentVersion || 0),
        previousBackupAt: serverTimestamp()
      } : {}),
      content: privateContent,
      contentHash,
      contentVersion,
      source: "article-admin-core",
      active: true,
      updatedAt: serverTimestamp()
    }, { merge: true });

    const verifyPrivate = await getDoc(privateRef);
    if (!verifyPrivate.exists() || String(verifyPrivate.data()?.content || "") !== privateContent) {
      throw new Error("PAID_PRIVATE_VERIFY_FAILED");
    }
  } else if (
    String(previousPrivate.title || "") !== data.title
    || String(previousPrivate.status || "") !== (data.status === "draft" ? "draft" : "published")
  ) {
    await setDoc(privateRef, {
      title: data.title,
      status: data.status === "draft" ? "draft" : "published",
      active: true,
      updatedAt: serverTimestamp()
    }, { merge: true });
  }

  return { safeContent, privateContent, contentHash, contentVersion };
}

function getFormData() {
  const data = Object.fromEntries(new FormData(form).entries());
  return {
    title: data.title.trim(),
    slug: slugify(data.slug || data.title),
    category: data.category,
    status: data.status,
    excerpt: data.excerpt.trim(),
    coverImage: data.coverImage.trim(),
    bookTitle: data.bookTitle.trim(),
    bookAuthor: data.bookAuthor.trim(),
    bookPublisher: data.bookPublisher.trim(),
    bookPurchaseUrl: data.bookPurchaseUrl.trim(),
    bookCoverImage: data.bookCoverImage.trim(),
    topics: String(data.topics || "").split(/[、，,]/).map((topic) => topic.trim()).filter(Boolean).slice(0, 4),
    nextReadingId: String(data.nextReadingId || "").trim(),
    accessType: data.accessType || "open",
    eventId: (data.eventId || "").trim(),
    content: data.content.trim()
  };
}

function normalizeAdminAccessType(article = {}) {
  if (["open", "paid", "event"].includes(article.accessType)) return article.accessType;
  if (article.accessType === "free") return "open";
  return (article.content || "").includes("<!-- paid-only -->") ? "paid" : "open";
}

function articleTime(value) {
  if (!value) return 0;
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (typeof value?.toDate === "function") return value.toDate().getTime();
  if (typeof value?.seconds === "number") {
    return (value.seconds * 1000) + Math.floor(Number(value.nanoseconds || 0) / 1e6);
  }
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function articlePublishedTime(article = {}) {
  return articleTime(article.publishedAt)
    || articleTime(article.createdAt)
    || articleTime(article.updatedAt);
}

function sortAdminArticles(a, b) {
  const aPublished = a?.status === "published";
  const bPublished = b?.status === "published";
  if (aPublished !== bPublished) return aPublished ? -1 : 1;

  const aTime = aPublished
    ? articlePublishedTime(a)
    : (articleTime(a.updatedAt) || articleTime(a.createdAt));
  const bTime = bPublished
    ? articlePublishedTime(b)
    : (articleTime(b.updatedAt) || articleTime(b.createdAt));

  if (bTime !== aTime) return bTime - aTime;
  return String(a?.id || a?.slug || "").localeCompare(String(b?.id || b?.slug || ""), "zh-Hant");
}

function staticArticlePayload(article, revision) {
  return {
    title: article.title || "",
    slug: article.slug || article.id,
    category: article.category || "spiritual",
    displayCategory: article.displayCategory || "",
    series: article.series || "",
    status: article.status || "published",
    excerpt: article.excerpt || "",
    coverImage: article.coverImage || "",
    thumbnailImage: resolveArticleThumbnailUrl(article, article.thumbnailImage || ""),
    bookTitle: article.bookTitle || "",
    bookAuthor: article.bookAuthor || "",
    bookPublisher: article.bookPublisher || "",
    bookPurchaseUrl: article.bookPurchaseUrl || "",
    bookCoverImage: article.bookCoverImage || "",
    accessType: normalizeAdminAccessType(article),
    eventId: article.eventId || "",
    eventName: article.eventName || "",
    encryptedContent: "",
    eventIv: "",
    encryption: "",
    magicLinkAccess: {},
    content: article.content || "",
    readingLevel: article.readingLevel || "",
    topics: Array.isArray(article.topics) ? article.topics : [],
    staticSyncRevision: revision,
    staticSourceUpdatedAt: article.updatedAt || "",
    updatedAt: serverTimestamp()
  };
}

function publicationStatusMap(snapshot) {
  const statuses = {};
  snapshot.docs.forEach((item) => {
    const article = item.data() || {};
    if (SYSTEM_ARTICLE_IDS.has(item.id) || article.systemType === "article-thumbnail-settings") return;
    statuses[item.id] = {
      status: article.status === "published" ? "published" : "draft",
      hidden: article.hidden === true,
      systemRecord: article.systemRecord === true
    };
  });
  return statuses;
}

async function syncPublicationStatusIndex(snapshot) {
  const indexRef = doc(db, "articleMetrics", ARTICLE_STATUS_INDEX_ID);
  const current = await getDoc(indexRef);
  if (!current.exists()) {
    await setDoc(indexRef, {
      articleId: ARTICLE_STATUS_INDEX_ID,
      views: 1,
      shares: 0,
      copies: 0,
      updatedAt: serverTimestamp()
    });
  }
  await setDoc(indexRef, {
    articleId: ARTICLE_STATUS_INDEX_ID,
    views: 0,
    shares: 0,
    copies: 0,
    statuses: publicationStatusMap(snapshot),
    updatedAt: serverTimestamp()
  }, { merge: true });
}

async function syncRevisedStaticArticles(snapshot) {
  const firestoreById = new Map(snapshot.docs.map((item) => [item.id, item.data()]));
  let didSync = false;
  for (const [articleId, revision] of staticArticleSyncRevisions) {
    const current = firestoreById.get(articleId);
    if (current?.staticSyncRevision === revision) continue;
    const article = staticArticles.find((item) => item.id === articleId);
    if (!article) continue;
    const payload = staticArticlePayload(article, revision);
    if (!current) {
      payload.createdAt = serverTimestamp();
      if (payload.status === "published") {
    payload.publishedAt = article.publishedAt || article.updatedAt || serverTimestamp();
  }
    }
    await setDoc(doc(db, "articles", articleId), payload, { merge: true });
    didSync = true;
  }
  return didSync;
}

async function importMissingStaticDrafts(snapshot) {
  const existingKeys = new Set();
  snapshot.docs.forEach((item) => {
    existingKeys.add(item.id);
    const data = item.data() || {};
    if (data.slug) existingKeys.add(String(data.slug));
  });

  let didImport = false;
  for (const article of staticArticles) {
    const staticKeys = [article.id, article.slug].filter(Boolean).map(String);
    const alreadyImported = staticKeys.some((key) => existingKeys.has(key));
    if (article.status !== "draft" || !article.id || alreadyImported) continue;

    const revision = `draft-auto-import:${article.updatedAt || "1"}`;
    const payload = staticArticlePayload(article, revision);
    payload.createdAt = serverTimestamp();
    payload.importedFromStaticDraft = true;
    await setDoc(doc(db, "articles", article.id), payload, { merge: true });

    staticKeys.forEach((key) => existingKeys.add(key));
    didImport = true;
  }
  return didImport;
}

async function syncRevisedStaticArticleImages(snapshot) {
  const firestoreById = new Map(snapshot.docs.map((item) => [item.id, item.data()]));
  let didSync = false;
  for (const [articleId, revision] of staticImageSyncRevisions) {
    const current = firestoreById.get(articleId);
    const article = staticArticles.find((item) => item.id === articleId);
    if (!current || !article) continue;
    const desiredCoverImage = article.coverImage || "";
    const desiredThumbnailImage = resolveArticleThumbnailUrl(article, article.thumbnailImage || "");
    if (
      current.staticImageSyncRevision === revision
      && (current.coverImage || "") === desiredCoverImage
      && (current.thumbnailImage || "") === desiredThumbnailImage
    ) continue;
    const payload = {
      coverImage: desiredCoverImage,
      thumbnailImage: desiredThumbnailImage,
      staticImageSyncRevision: revision,
      staticImageSourceUpdatedAt: article.updatedAt || "",
      updatedAt: serverTimestamp()
    };
    await setDoc(doc(db, "articles", articleId), payload, { merge: true });
    didSync = true;
  }
  return didSync;
}

function setFormData(article = {}) {
  const isStaticArticle = article.source === "github-static";
  formFields.title.value = article.title || "";
  formFields.slug.value = article.slug || "";
  formFields.category.value = article.category || "spiritual";
  formFields.status.value = article.status || "draft";
  formFields.excerpt.value = article.excerpt || "";
  formFields.coverImage.value = article.coverImage || "";
  formFields.bookTitle.value = article.bookTitle || "";
  formFields.bookAuthor.value = article.bookAuthor || "";
  formFields.bookPublisher.value = article.bookPublisher || "";
  formFields.bookPurchaseUrl.value = article.bookPurchaseUrl || "";
  formFields.bookCoverImage.value = article.bookCoverImage || "";
  if (formFields.topics) formFields.topics.value = Array.isArray(article.topics) ? article.topics.join("、") : "";
  if (formFields.nextReadingId) formFields.nextReadingId.value = article.nextReadingId || "";
  formFields.accessType.value = normalizeAdminAccessType(article);
  renderEventOptions(article.eventId || "");
  toggleEventAccess();
  formFields.content.value = article.content || "";
  preview.innerHTML = renderContent(formFields.content.value);
  importButton?.classList.toggle("hidden", !isStaticArticle);
  saveButton.classList.toggle("hidden", isStaticArticle);
  saveButton.disabled = isStaticArticle;
  deleteButton.classList.toggle("hidden", isStaticArticle);
  deleteButton.disabled = !currentId || isStaticArticle;
}

function newArticle() {
  currentId = null;
  setFormData();
  setSaveStatus("新增文章｜尚未儲存", "dirty");
  document.querySelectorAll(".article-item").forEach((item) => item.classList.remove("is-active"));
}

async function importStaticArticle(articleId) {
  const article = articles.find((item) => item.id === articleId && item.source === "github-static");
  if (!article) return;
  const payload = {
    title: article.title || "",
    slug: article.slug || article.id,
    category: article.category || "spiritual",
    status: article.status || "published",
    excerpt: article.excerpt || "",
    coverImage: article.coverImage || "",
    thumbnailImage: resolveArticleThumbnailUrl(article, article.thumbnailImage || ""),
    bookTitle: article.bookTitle || "",
    bookAuthor: article.bookAuthor || "",
    bookPublisher: article.bookPublisher || "",
    bookPurchaseUrl: article.bookPurchaseUrl || "",
    bookCoverImage: article.bookCoverImage || "",
    accessType: normalizeAdminAccessType(article),
    eventId: article.eventId || "",
    eventName: article.eventName || "",
    content: article.content || "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  if (payload.status === "published") payload.publishedAt = serverTimestamp();
  await setDoc(doc(db, "articles", article.id), payload, { merge: true });
  currentId = article.id;
  await loadArticles();
  const importedArticle = articles.find((item) => item.id === currentId);
  setFormData(importedArticle);
  renderList();
  setSaveStatus("已匯入後台，可直接編輯", "success");
  showAdminToast("網站文章已匯入後台，現在可以直接編輯與儲存。", "success");
}

function renderArticleRows(items) {
  return items.map((article) => `
    <button class="article-item${article.id === currentId ? " is-active" : ""}" type="button" data-id="${escapeHtml(String(article.id || ""))}">
      <div class="article-item-title">${escapeHtml(article.title || "未命名文章")}</div>
      <div class="article-item-meta">${categoryLabels[article.category] || "未分類"}｜${article.status === "published" ? "已發布" : "草稿"}｜${article.source === "github-static" ? "網站文章" : "後台文章"}</div>
    </button>
  `).join("");
}

function bindArticleListButtons() {
  // 改用事件委派：只在清單容器綁定一次，清單重繪後點擊仍一定能進入 selectArticle。
  if (!listEl || listEl.dataset.articleClickBound === "1") return;
  listEl.dataset.articleClickBound = "1";
  listEl.addEventListener("click", (event) => {
    const button = event.target?.closest?.(".article-item[data-id]");
    if (!button || !listEl.contains(button)) return;
    event.preventDefault();
    if (articleListPreviewActive && !articles.length) {
      showAdminToast("文章資料更新中，請稍候再點選。", "info");
      return;
    }
    try {
      selectArticle(button.dataset.id);
    } catch (error) {
      reportArticleSelectError(error);
    }
  });
}

function reportArticleSelectError(error) {
  console.error("文章編輯表單載入失敗：", error);
  const detail = error?.message ? `：${error.message}` : "";
  try { setSaveStatus(`文章載入失敗${detail}`, "error"); } catch (_) { /* ignore */ }
  try { showAdminToast(`文章載入失敗${detail}，請重新整理後再試。`, "error"); } catch (_) { /* ignore */ }
}

function renderList() {
  if (!articles.length) {
    listEl.innerHTML = '<div class="empty">目前尚無文章</div>';
    return;
  }
  const drafts = articles.filter((article) => article.status !== "published");
  const published = articles.filter((article) => article.status === "published");
  listEl.innerHTML = `
    <div class="article-list-group">
      <div class="article-list-group-head"><strong>草稿區</strong><span>${drafts.length} 篇</span></div>
      ${drafts.length ? renderArticleRows(drafts) : '<div class="article-list-empty">目前沒有草稿</div>'}
    </div>
    <div class="article-list-group">
      <div class="article-list-group-head"><strong>已發布</strong><span>${published.length} 篇</span></div>
      ${published.length ? renderArticleRows(published) : '<div class="article-list-empty">目前沒有已發布文章</div>'}
    </div>
  `;
  bindArticleListButtons();
}

function selectArticle(articleId) {
  const selectedId = String(articleId || "");
  const article = articles.find((item) => String(item.id) === selectedId);
  if (!article) {
    setSaveStatus("找不到文章資料，請重新整理頁面", "error");
    showAdminToast("找不到這篇文章，請重新整理後再試。", "error");
    return;
  }

  try {
    currentId = article.id;
    setFormData(article);
    listEl.querySelectorAll(".article-item[data-id]").forEach((item) => {
      item.classList.toggle("is-active", item.dataset.id === selectedId);
    });
    setSaveStatus(article.source === "github-static" ? "網站文章｜請按「匯入後台編輯」" : `已載入：${article.title || "未命名文章"}`, "success");
    requestAnimationFrame(() => {
      const editorPanel = form.closest(".panel");
      const target = editorPanel || form;
      const headerHeight = document.querySelector(".admin-top")?.getBoundingClientRect().height || 0;
      const targetTop = window.scrollY + target.getBoundingClientRect().top - headerHeight - 16;
      window.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      window.setTimeout(() => formFields.title.focus({ preventScroll: true }), 250);
    });
  } catch (error) {
    reportArticleSelectError(error);
  }
}

function renderMetricsDashboard() {
  if (!metricsEl) return;
  const titleMap = new Map();
  staticArticles.forEach((article) => titleMap.set(article.id, article.title || "未命名文章"));
  articles.forEach((article) => titleMap.set(article.id, article.title || "未命名文章"));
  metricsByArticle.forEach((value, id) => {
    if (!titleMap.has(id)) titleMap.set(id, value.articleTitle || id);
  });
  const rows = [...titleMap.entries()]
    .map(([id, title]) => ({ id, title, ...(metricsByArticle.get(id) || {}) }))
    .sort((a, b) => Number(b.views || 0) - Number(a.views || 0));
  if (!rows.length) {
    metricsEl.innerHTML = '<div class="metrics-empty">尚無統計資料</div>';
    return;
  }
  metricsEl.innerHTML = rows.map((item) => `
    <div class="metrics-row">
      <div class="metrics-title">${escapeHtml(item.title)}</div>
      <div class="metrics-values">
        <span>閱讀 ${Number(item.views || 0).toLocaleString("zh-TW")}</span>
        <span>分享 ${Number(item.shares || 0).toLocaleString("zh-TW")}</span>
        <span>複製 ${Number(item.copies || 0).toLocaleString("zh-TW")}</span>
      </div>
    </div>
  `).join("");
}

function showFirestoreError(error) {
  console.error(error);
  const code = error?.code || "";
  if (code === "permission-denied") {
    listEl.innerHTML = '<div class="empty">Firestore 權限尚未開通。請確認 firestore.rules 已發布，且目前登入帳號為靈元院管理員 Gmail。</div>';
    saveStatus.textContent = "權限未開通";
    return;
  }
  if (code === "unavailable" || code === "failed-precondition" || code === "not-found") {
    listEl.innerHTML = '<div class="empty">Firestore Database 尚未建立或索引尚未完成，請先完成 Firebase 部署設定。</div>';
    saveStatus.textContent = "資料庫尚未就緒";
    return;
  }
  listEl.innerHTML = '<div class="empty">文章資料暫時無法載入，請稍後再試。</div>';
  saveStatus.textContent = "載入失敗";
}

// 文章列表快取：只保存列表顯示需要的 metadata（id、標題、分類、狀態、來源），
// 不保存內文、摘要或任何付費／活動正文。重新開啟後台時先顯示上次的列表，背景再向 Firestore 更新。
const ARTICLE_LIST_CACHE_KEY = "lyyuan-admin-article-list-cache-v1";
const ARTICLE_LIST_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const ARTICLE_LIST_TIMEOUT_MS = 20000;
let articleListPreviewActive = false;
let articleListWatchdog = null;

function readArticleListCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(ARTICLE_LIST_CACHE_KEY) || "null");
    if (!cached || !Array.isArray(cached.items) || !cached.items.length) return [];
    if (Date.now() - Number(cached.savedAt || 0) > ARTICLE_LIST_CACHE_MAX_AGE_MS) return [];
    return cached.items
      .filter((item) => item && typeof item.id === "string" && item.id)
      .map((item) => ({
        id: item.id,
        title: String(item.title || ""),
        category: String(item.category || ""),
        status: item.status === "published" ? "published" : "draft",
        source: item.source === "github-static" ? "github-static" : "firestore"
      }));
  } catch (_) {
    return [];
  }
}

function writeArticleListCache(items) {
  try {
    const metadata = items.map((article) => ({
      id: String(article.id || ""),
      title: String(article.title || ""),
      category: String(article.category || ""),
      status: article.status === "published" ? "published" : "draft",
      source: article.source === "github-static" ? "github-static" : "firestore"
    })).filter((item) => item.id);
    localStorage.setItem(ARTICLE_LIST_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), items: metadata }));
  } catch (_) { /* 儲存空間不可用時略過快取 */ }
}

function renderArticleListPreview() {
  if (articles.length || !listEl) return false;
  const cached = readArticleListCache();
  if (!cached.length) return false;
  const drafts = cached.filter((article) => article.status !== "published");
  const published = cached.filter((article) => article.status === "published");
  listEl.innerHTML = `
    <div class="article-list-cache-note empty" style="font-size:12px">顯示上次載入的列表，正在更新…</div>
    <div class="article-list-group">
      <div class="article-list-group-head"><strong>草稿區</strong><span>${drafts.length} 篇</span></div>
      ${drafts.length ? renderArticleRows(drafts) : '<div class="article-list-empty">目前沒有草稿</div>'}
    </div>
    <div class="article-list-group">
      <div class="article-list-group-head"><strong>已發布</strong><span>${published.length} 篇</span></div>
      ${published.length ? renderArticleRows(published) : '<div class="article-list-empty">目前沒有已發布文章</div>'}
    </div>
  `;
  bindArticleListButtons();
  articleListPreviewActive = true;
  return true;
}

function showArticleListLoadFailure(message) {
  if (!listEl) return;
  const hasPreview = articleListPreviewActive && listEl.querySelector(".article-item");
  const note = document.createElement("div");
  note.className = "empty article-list-load-error";
  note.setAttribute("role", "alert");
  const text = document.createElement("div");
  text.textContent = hasPreview ? `${message}（目前顯示上次載入的列表）` : message;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "btn";
  retry.textContent = "重新載入";
  retry.style.marginTop = "10px";
  retry.addEventListener("click", () => { loadArticles().catch((error) => console.error(error)); });
  note.append(text, retry);
  if (hasPreview) {
    listEl.querySelector(".article-list-cache-note")?.remove();
    listEl.prepend(note);
  } else {
    listEl.replaceChildren(note);
  }
}

function clearArticleListWatchdog() {
  if (articleListWatchdog) window.clearTimeout(articleListWatchdog);
  articleListWatchdog = null;
}

function withArticleListTimeout(promise, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      const error = new Error(`${label}逾時`);
      error.code = "admin-timeout";
      reject(error);
    }, ARTICLE_LIST_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
}

async function loadArticles() {
  // 先顯示上次的列表（僅 metadata），沒有快取時才顯示「載入中…」。
  if (!articles.length && !renderArticleListPreview() && !articleListPreviewActive) {
    listEl.innerHTML = '<div class="empty">載入中…</div>';
  }
  clearArticleListWatchdog();
  articleListWatchdog = window.setTimeout(() => {
    articleListWatchdog = null;
    if (!articles.length) showArticleListLoadFailure("文章列表載入時間較久，請檢查網路後重新載入。");
  }, ARTICLE_LIST_TIMEOUT_MS);

  try {
    // 靜態文章模組與 Firestore 文章同時載入，不再先等靜態模組。
    const [, snapshot] = await Promise.all([
      staticArticlesReady,
      withArticleListTimeout(getDocs(collection(db, "articles")), "文章資料讀取")
    ]);

    const mergeAndRender = (snap) => {
      const firestoreArticles = snap.docs
        .filter((item) => !SYSTEM_ARTICLE_IDS.has(item.id) && item.data().systemType !== "article-thumbnail-settings")
        .map((item) => ({ id: item.id, ...item.data(), source: "firestore" }));
      const mergedArticles = new Map(
        staticArticles.map((article) => [article.id, { ...article, source: "github-static" }])
      );
      firestoreArticles.forEach((article) => {
        const articleSlug = String(article.slug || "");
        const staticArticle = staticArticles.find((item) =>
          item.id === article.id
          || item.slug === article.id
          || (articleSlug && item.id === articleSlug)
          || (articleSlug && item.slug === articleSlug)
        );

        if (staticArticle && staticArticle.id !== article.id) {
          mergedArticles.delete(staticArticle.id);
        }

        mergedArticles.set(article.id, article);
      });
      articles = [...mergedArticles.values()].sort(sortAdminArticles);
      articleListPreviewActive = false;
      clearArticleListWatchdog();
      renderList();
      writeArticleListCache(articles);
    };

    // 文章資料一到就先顯示列表；自動匯入、同步、統計與活動文章解密都在列表顯示後進行。
    mergeAndRender(snapshot);
    void finishArticleListLoading(snapshot, mergeAndRender);
  } catch (error) {
    clearArticleListWatchdog();
    if (error?.code === "admin-timeout") {
      console.error(error);
      showArticleListLoadFailure("文章列表載入時間較久，請檢查網路後重新載入。");
      return;
    }
    showFirestoreError(error);
    if (!articles.length) {
      const message = listEl.querySelector(".empty")?.textContent || "文章資料暫時無法載入，請稍後再試。";
      showArticleListLoadFailure(message);
    }
  }
}

async function finishArticleListLoading(initialSnapshot, mergeAndRender) {
  let snapshot = initialSnapshot;
  // 原本在列表顯示前執行的自動維護，改為背景執行；有變更時再重新讀取並更新列表。
  try {
    const didDraftImport = await importMissingStaticDrafts(snapshot);
    if (didDraftImport) {
      snapshot = await getDocs(collection(db, "articles"));
      showAdminToast("新的網站草稿已自動加入後台，可直接編修。", "success");
    }
    const didMediaSync = await migrateSpiritualGoodDeathAdminMedia(snapshot);
    if (didMediaSync) {
      snapshot = await getDocs(collection(db, "articles"));
      showAdminToast("《靈性善終》後台圖片已與前台同步。", "success");
    }
    await syncPublicationStatusIndex(snapshot);
    if (snapshot !== initialSnapshot) mergeAndRender(snapshot);
  } catch (error) {
    console.warn("文章列表背景同步未完成。", error);
  }

  // 文章互動統計不阻塞列表。
  try {
    const metricsSnapshot = await getDocs(collection(db, "articleMetrics"));
    metricsByArticle = new Map(metricsSnapshot.docs
      .filter((item) => item.id !== ARTICLE_STATUS_INDEX_ID)
      .map((item) => [item.id, item.data()]));
  } catch (metricsError) {
    console.warn("文章統計暫時無法載入。", metricsError);
    metricsByArticle = new Map();
  }
  renderMetricsDashboard();

  // 活動文章正文：列表顯示後才讀取／解密，完成後更新記憶體中的文章資料。
  try {
    const eventItems = snapshot.docs.filter((item) => !SYSTEM_ARTICLE_IDS.has(item.id) && item.data().systemType !== "article-thumbnail-settings"
      && (item.data().requiredPermission || (item.data().accessType === "event" && item.data().encryptedContent && item.data().eventIv)));
    if (!eventItems.length) return;
    const adminKeys = await loadAdminEventKeys();
    await Promise.all(eventItems.map(async (item) => {
      const data = item.data();
      let content = null;
      if (data.requiredPermission) {
        try {
          const body = await getDoc(doc(db, EVENT_BODY_COLLECTION, item.id));
          content = body.exists() ? body.data().content || "" : "";
        } catch (error) {
          content = "";
          console.error("活動私有正文載入失敗：", item.id, error);
        }
      } else if (adminKeys[item.id]) {
        try {
          content = await decryptEventContent(data.encryptedContent, data.eventIv, adminKeys[item.id]);
        } catch (error) {
          console.error("活動文章解密失敗：", item.id, error);
          content = "";
        }
      } else {
        content = "";
      }
      const target = articles.find((article) => article.id === item.id && article.source === "firestore");
      if (target && content !== null) target.content = content;
      if (currentId === item.id && content && formFields.content && !formFields.content.value) {
        formFields.content.value = content;
        preview.innerHTML = renderContent(content);
      }
    }));
  } catch (error) {
    console.warn("活動文章正文暫時無法載入。", error);
  }
}

async function saveArticle(event) {
  event.preventDefault();
  const data = getFormData();
  const secureMetadata = jinmuEventArticles.find((article) => article.id === currentId);
  if (secureMetadata) {
    data.accessType = "event";
    data.eventId = secureMetadata.eventId;
  }
  if (!data.title || !data.content) {
    setSaveStatus("無法儲存｜請填寫標題與內文", "error");
    showAdminToast("文章尚未儲存：請至少填寫標題與內文。", "error");
    return;
  }
  if (data.accessType === "event" && !data.eventId) {
    setSaveStatus("無法儲存｜請指定活動", "error");
    showAdminToast("活動限定文章必須先指定活動。", "error");
    return;
  }
  isSaving = true;
  saveButton.disabled = true;
  saveButton.textContent = "儲存中…";
  setSaveStatus("正在儲存，請稍候…", "saving");
  try {
    const existingId = currentId;
    const articleRef = existingId ? doc(db, "articles", existingId) : doc(collection(db, "articles"));
    currentId = articleRef.id;
    const existingSnapshot = existingId ? await getDoc(articleRef) : null;
    const existingData = existingSnapshot?.exists() ? existingSnapshot.data() : null;
    const currentArticleRecord = articles.find((article) => article.id === currentId);
    const thumbnailInput = typeof window.articleThumbnailAdmin?.getResolvedThumbnailImage === "function"
      ? window.articleThumbnailAdmin.getResolvedThumbnailImage(currentId)
      : existingData?.thumbnailImage || "";
    const normalizedThumbnailImage = resolveArticleThumbnailUrl({ ...data, id: currentId }, thumbnailInput);
    const payload = {
      ...data,
      thumbnailImage: normalizedThumbnailImage,
      previousContentBackup: String(existingData?.content || ""),
      previousContentBackupAt: existingData?.content ? serverTimestamp() : null,
      updatedAt: serverTimestamp()
    };
    if (data.accessType === "paid") {
      // articles 已發布時任何人都讀得到；付費文章不得把舊的公開欄位（可能含全文）複製成公開備份。
      // 會員正文的備份只存在受保護的 paidArticleBodies.previousContentBackup。
      payload.previousContentBackup = "";
      payload.previousContentBackupAt = null;
    }

    let paidSave = null;
    if (data.accessType === "paid") {
      paidSave = await preparePaidArticleSave(currentId, data, existingData);
      payload.content = paidSave.safeContent;
      payload.privatePaidContent = true;
      payload.paidContentHash = paidSave.contentHash;
      payload.paidContentVersion = paidSave.contentVersion;
    } else {
      payload.privatePaidContent = false;
    }

    let distributedCount = 0;
    let secureBodySave = null;
    if (secureMetadata || existingData?.requiredPermission) {
      const requiredPermission = existingData?.requiredPermission || secureMetadata.requiredPermission;
      const bodyRef = doc(db, EVENT_BODY_COLLECTION, currentId);
      const previousBody = await getDoc(bodyRef);
      secureBodySave = { ref: bodyRef, payload: {
        articleId: currentId,
        title: data.title,
        requiredPermission,
        status: data.status,
        active: true,
        content: data.content,
        contentHash: await sha256Text(data.content),
        previousContentBackup: previousBody.exists() ? previousBody.data().content || "" : "",
        updatedAt: serverTimestamp()
      } };
      Object.assign(payload, {
        requiredPermission,
        series: existingData?.series || secureMetadata?.series || "",
        accessBadge: existingData?.accessBadge || secureMetadata?.accessBadge || "活動限定",
        accessDeniedMessage: existingData?.accessDeniedMessage || secureMetadata?.accessDeniedMessage || "",
        content: "", previousContentBackup: "", previousContentBackupAt: null,
        encryptedContent: "", eventIv: "", encryption: "", magicLinkAccess: {}
      });
    } else if (data.accessType === "event") {
      payload.eventName = eventOptions.find((event) => event.id === data.eventId)?.name || data.eventId;
      const protectedContent = await encryptEventContent(data.content);
      payload.content = "";
      payload.encryptedContent = protectedContent.encryptedContent;
      payload.eventIv = protectedContent.iv;
      payload.encryption = "AES-GCM-256";
      await saveAdminEventKey(currentId, protectedContent.key);
      distributedCount = await distributeEventKey(data.eventId, currentId, protectedContent.key);
      payload.magicLinkAccess = await buildMagicLinkAccess(data.eventId, protectedContent.key);
    } else {
      payload.eventName = data.eventId
        ? (eventOptions.find((event) => event.id === data.eventId)?.name || data.eventId)
        : "";
      payload.encryptedContent = "";
      payload.eventIv = "";
      payload.encryption = "";
      payload.magicLinkAccess = {};
      if (data.accessType !== "paid") {
        payload.paidContentHash = "";
        payload.paidContentVersion = 0;
      }
    }

    // publishedAt 代表第一次正式發布時間；日後修改文章只更新 updatedAt，不再改變首頁排序。
    if (data.status === "published" && !existingData?.publishedAt) {
      payload.publishedAt = currentArticleRecord?.publishedAt || serverTimestamp();
    }
    if (!existingData) payload.createdAt = serverTimestamp();
    if (secureBodySave) {
      const batch = writeBatch(db);
      batch.set(secureBodySave.ref, secureBodySave.payload, { merge: true });
      batch.set(articleRef, payload, { merge: true });
      await batch.commit();
      const verifyBody = await getDoc(secureBodySave.ref);
      if (!verifyBody.exists() || verifyBody.data().content !== data.content) throw new Error("活動私有正文同步驗證失敗");
    } else {
      await setDoc(articleRef, payload, { merge: true });
    }

    // 發布／取消發布必須同時完成文章本體與狀態索引，避免後台顯示成功但前台仍讀到舊狀態。
    const publicationSnapshot = await getDocs(collection(db, "articles"));
    const persistedArticle = publicationSnapshot.docs.find((item) => item.id === currentId)?.data();
    if (!persistedArticle || persistedArticle.status !== data.status) {
      throw new Error("文章狀態寫入後驗證失敗");
    }
    if (data.accessType === "paid") {
      if (
        String(persistedArticle.content || "").trim() !== String(paidSave?.safeContent || "").trim()
        || Number(persistedArticle.paidContentVersion || 0) !== Number(paidSave?.contentVersion || 0)
      ) {
        throw new Error("付費文章前後台同步驗證失敗");
      }
      const privateVerify = await getDoc(doc(db, PAID_BODY_COLLECTION, currentId));
      if (
        !privateVerify.exists()
        || String(privateVerify.data()?.content || "") !== String(paidSave?.privateContent || "")
      ) {
        throw new Error("付費文章私有正文同步驗證失敗");
      }
    }
    await syncPublicationStatusIndex(publicationSnapshot);
    const persistedIndex = await getDoc(doc(db, "articleMetrics", ARTICLE_STATUS_INDEX_ID));
    const indexedStatus = persistedIndex.exists() ? persistedIndex.data()?.statuses?.[currentId]?.status : "";
    if (indexedStatus !== data.status) {
      throw new Error("發布狀態索引寫入後驗證失敗");
    }

    let thumbnailSaved = false;
    let thumbnailSaveError = null;
    try {
      if (typeof window.articleThumbnailAdmin?.saveForArticle === "function") {
        await window.articleThumbnailAdmin.saveForArticle(currentId, { announce: false });
        thumbnailSaved = true;
      }
    } catch (error) {
      thumbnailSaveError = error;
      console.error("文章已儲存，但縮圖設定同步失敗：", error);
    }

    await loadArticles();
    const savedAt = savedTimeLabel();
    const accessNote = secureMetadata
      ? "｜私有正文已驗證；閱讀資格依 Gmail permission"
      : data.accessType === "event"
      ? `｜已授權 ${distributedCount} 位活動參加者`
      : data.accessType === "paid"
        ? `｜前台正文同步版本 ${paidSave?.contentVersion || 1}`
        : "";
    const thumbnailNote = thumbnailSaved ? "｜縮圖位置已同步" : "";
    if (thumbnailSaveError) {
      setSaveStatus(`文章已儲存｜${savedAt}｜縮圖位置儲存失敗`, "error");
      showAdminToast("文章內容已儲存，但縮圖位置未能同步，請再按一次「儲存縮圖設定」。", "error");
    } else {
      setSaveStatus(`已儲存｜${savedAt}${accessNote}${thumbnailNote}`, "success");
      showAdminToast(`文章與縮圖設定已成功儲存｜${savedAt}${accessNote}`, "success");
    }
  } catch (error) {
    console.error(error);
    setSaveStatus("儲存失敗｜內容尚未更新", "error");
    showAdminToast(error?.message === "PAID_PRIVATE_CONTENT_EMPTY"
      ? "文章儲存失敗：會員正文是空的，請在分隔記號下方貼上全文。"
      : "文章儲存失敗，請確認網路或管理員權限後再試。", "error");
  } finally {
    isSaving = false;
    saveButton.disabled = false;
    saveButton.textContent = "儲存文章";
  }
}

async function deleteArticle() {
  if (!currentId) return;
  if (!confirm("確定要刪除這篇文章嗎？")) return;
  saveStatus.textContent = "刪除中…";
  await deleteDoc(doc(db, "articles", currentId));
  currentId = null;
  setFormData();
  saveStatus.textContent = "已刪除";
  await loadArticles();
}

async function uploadImages(files) {
  const user = auth.currentUser;
  if (!user || !isAdminEmail(user.email)) {
    alert("請先使用靈元院管理員 Gmail 登入。");
    return;
  }
  const selected = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
  if (!selected.length) return;

  uploadButton.disabled = true;
  uploadStatus.textContent = `上傳中 0/${selected.length}…`;

  const inserted = [];
  for (let index = 0; index < selected.length; index += 1) {
    const file = selected[index];
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    const articleKey = currentId || "draft";
    const storagePath = `articles/${articleKey}/${Date.now()}-${index + 1}-${safeName}`;
    const imageRef = ref(storage, storagePath);
    await uploadBytes(imageRef, file, {
      contentType: file.type,
      customMetadata: {
        uploadedBy: user.email || "",
        articleId: articleKey
      }
    });
    const url = await getDownloadURL(imageRef);
    inserted.push(`![${file.name}](${url})`);
    uploadStatus.textContent = `上傳中 ${index + 1}/${selected.length}…`;
  }

  const addition = `\n\n${inserted.join("\n\n")}\n\n`;
  const start = formFields.content.selectionStart || formFields.content.value.length;
  const end = formFields.content.selectionEnd || formFields.content.value.length;
  formFields.content.value = formFields.content.value.slice(0, start) + addition + formFields.content.value.slice(end);
  preview.innerHTML = renderContent(formFields.content.value);
  uploadStatus.textContent = `已插入 ${inserted.length} 張圖片`;
  uploadButton.disabled = false;
  imageInput.value = "";
}

function exportDate(value) {
  if (!value) return "";
  if (typeof value?.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" || typeof value === "number") return value;
  return "";
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function safeFileName(value, fallback = "article") {
  const cleaned = String(value || fallback)
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || fallback;
}

function articleForExport(article, source) {
  return {
    id: article.id || "",
    slug: article.slug || "",
    title: article.title || "",
    category: article.category || "",
    categoryLabel: categoryLabels[article.category] || "",
    status: article.status || "published",
    excerpt: article.excerpt || "",
    coverImage: article.coverImage || "",
    bookTitle: article.bookTitle || "",
    bookAuthor: article.bookAuthor || "",
    bookPublisher: article.bookPublisher || "",
    bookPurchaseUrl: article.bookPurchaseUrl || "",
    bookCoverImage: article.bookCoverImage || "",
    content: article.content || "",
    createdAt: exportDate(article.createdAt),
    updatedAt: exportDate(article.updatedAt),
    publishedAt: exportDate(article.publishedAt),
    source
  };
}

function articleMarkdown(article) {
  const frontMatter = [
    "---",
    `id: ${JSON.stringify(article.id)}`,
    `slug: ${JSON.stringify(article.slug)}`,
    `title: ${JSON.stringify(article.title)}`,
    `category: ${JSON.stringify(article.category)}`,
    `categoryLabel: ${JSON.stringify(article.categoryLabel)}`,
    `status: ${JSON.stringify(article.status)}`,
    `excerpt: ${JSON.stringify(article.excerpt)}`,
    `coverImage: ${JSON.stringify(article.coverImage)}`,
    `bookTitle: ${JSON.stringify(article.bookTitle)}`,
    `bookAuthor: ${JSON.stringify(article.bookAuthor)}`,
    `bookPublisher: ${JSON.stringify(article.bookPublisher)}`,
    `bookPurchaseUrl: ${JSON.stringify(article.bookPurchaseUrl)}`,
    `bookCoverImage: ${JSON.stringify(article.bookCoverImage)}`,
    `publishedAt: ${JSON.stringify(article.publishedAt)}`,
    `source: ${JSON.stringify(article.source)}`,
    "---",
    ""
  ].join("\n");
  return `${frontMatter}\n${article.content}\n`;
}

function collectImageRows(items) {
  const rows = [["文章ID", "文章標題", "類型", "圖片網址", "來源"]];
  items.forEach((article) => {
    if (article.coverImage) rows.push([article.id, article.title, "封面", article.coverImage, article.source]);
    if (article.bookCoverImage) rows.push([article.id, article.title, "延伸書籍封面", article.bookCoverImage, article.source]);
    const pattern = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
    let match;
    while ((match = pattern.exec(article.content))) {
      rows.push([article.id, article.title, match[1] || "內文圖片", match[2], article.source]);
    }
  });
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function joinBytes(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  parts.forEach((part) => {
    joined.set(part, offset);
    offset += part.length;
  });
  return joined;
}

function buildZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  const stamp = zipDateTime();
  let localOffset = 0;

  files.forEach(({ name, content }) => {
    const nameBytes = encoder.encode(name);
    const dataBytes = typeof content === "string" ? encoder.encode(content) : content;
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, stamp.time, true);
    localView.setUint16(12, stamp.date, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, dataBytes.length, true);
    localView.setUint32(22, dataBytes.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    localParts.push(localHeader, nameBytes, dataBytes);

    const centralHeader = new Uint8Array(46);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, stamp.time, true);
    centralView.setUint16(14, stamp.date, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, dataBytes.length, true);
    centralView.setUint32(24, dataBytes.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    centralParts.push(centralHeader, nameBytes);

    localOffset += localHeader.length + nameBytes.length + dataBytes.length;
  });

  const centralDirectory = joinBytes(centralParts);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralDirectory.length, true);
  endView.setUint32(16, localOffset, true);
  endView.setUint16(20, 0, true);

  return joinBytes([...localParts, centralDirectory, end]);
}

async function exportAllArticles() {
  const user = auth.currentUser;
  if (!user || !isAdminEmail(user.email)) {
    alert("請先使用靈元院管理員 Gmail 登入。");
    return;
  }

  exportButton.disabled = true;
  exportButton.textContent = "整理文章中…";
  exportStatus.textContent = "";

  try {
    const snapshot = await getDocs(collection(db, "articles"));
    const firestoreItems = snapshot.docs
      .filter((item) => !SYSTEM_ARTICLE_IDS.has(item.id) && item.data().systemType !== "article-thumbnail-settings")
      .map((item) => articleForExport({ id: item.id, ...item.data() }, "firestore"));
    const staticItems = staticArticles.map((item) => articleForExport(item, "github-static"));
    const allItems = [...firestoreItems, ...staticItems].sort((a, b) =>
      String(b.publishedAt || b.updatedAt).localeCompare(String(a.publishedAt || a.updatedAt))
    );
    const exportedAt = new Date().toISOString();

    const indexRows = [
      ["ID", "網址代稱", "標題", "分類", "狀態", "發布時間", "來源"],
      ...allItems.map((article) => [
        article.id,
        article.slug,
        article.title,
        article.categoryLabel,
        article.status,
        article.publishedAt,
        article.source
      ])
    ];

    const files = [
      {
        name: "README.txt",
        content: [
          "靈元院文章完整匯出",
          `匯出時間：${exportedAt}`,
          `文章總數：${allItems.length}`,
          "",
          "all-articles.json：完整結構化文章資料。",
          "articles/：每篇文章各自的 Markdown 檔。",
          "article-index.csv：文章索引。",
          "image-index.csv：文章圖片索引。"
        ].join("\n")
      },
      { name: "all-articles.json", content: JSON.stringify({ exportedAt, articles: allItems }, null, 2) },
      { name: "article-index.csv", content: "\ufeff" + indexRows.map((row) => row.map(csvCell).join(",")).join("\r\n") },
      { name: "image-index.csv", content: "\ufeff" + collectImageRows(allItems) },
      ...allItems.map((article) => ({
        name: `articles/${safeFileName(article.id || article.slug || article.title)}-${safeFileName(article.title)}.md`,
        content: articleMarkdown(article)
      }))
    ];

    const zip = buildZip(files);
    const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `lyyuan-articles-${new Date().toISOString().slice(0, 10)}.zip`;
    anchor.click();
    URL.revokeObjectURL(url);
    exportStatus.textContent = `已匯出 ${allItems.length} 篇文章`;
  } catch (error) {
    console.error(error);
    exportStatus.textContent = "匯出失敗，請稍後再試。";
  } finally {
    exportButton.disabled = false;
    exportButton.textContent = "匯出全部文章";
  }
}

function markDirty() {
  if (isSaving) return;
  setSaveStatus("內容已修改，尚未儲存", "dirty");
}

function isThumbnailControlTarget(target) {
  return target instanceof Element && Boolean(target.closest("#thumbnail-control-panel"));
}

form.addEventListener("submit", saveArticle);
form.addEventListener("input", (event) => {
  if (isThumbnailControlTarget(event.target)) return;
  if (event.target === formFields.content) preview.innerHTML = renderContent(formFields.content.value);
  markDirty();
});
form.addEventListener("change", (event) => {
  if (!isThumbnailControlTarget(event.target)) markDirty();
});
accessTypeInput?.addEventListener("change", toggleEventAccess);
bindArticleListButtons();
newButton.addEventListener("click", newArticle);
importButton?.addEventListener("click", async () => {
  if (!currentId) return;
  importButton.disabled = true;
  importButton.textContent = "匯入中…";
  try {
    await importStaticArticle(currentId);
  } catch (error) {
    console.error(error);
    showAdminToast("匯入失敗，請確認管理員權限與網路狀態。", "error");
  } finally {
    importButton.disabled = false;
    importButton.textContent = "匯入後台編輯";
  }
});
deleteButton.addEventListener("click", deleteArticle);
uploadButton.addEventListener("click", () => imageInput.click());
imageInput.addEventListener("change", () => uploadImages(imageInput.files).catch(console.error));
exportButton?.addEventListener("click", () => exportAllArticles());
loginButton.addEventListener("click", async () => {
  await authPersistenceReady;
  gateStatus.textContent = "正在開啟 Google 登入…";
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    console.error(error);
    gateStatus.textContent = "登入失敗，請確認瀏覽器未封鎖彈出視窗。";
  }
});
logoutButton.addEventListener("click", async () => {
  // 離開後台會清掉編輯中的內容；尚未儲存、儲存中或儲存失敗時先確認。
  const hasUnsavedWork = ["dirty", "saving", "error"].includes(saveStatusInline?.dataset.state);
  if (hasUnsavedWork && !confirm("文章內容尚未儲存，登出後會遺失。確定要登出嗎？")) return;
  logoutButton.disabled = true;
  try {
    await signOut(auth);
    window.location.replace("/");
  } catch (error) {
    console.error("管理員登出失敗：", error);
    logoutButton.disabled = false;
    alert("目前無法登出，請稍後再試。");
  }
});

window.addEventListener("activity-events-updated", (event) => {
  eventOptions = event.detail?.events || [];
  renderEventOptions(eventIdInput?.value || "");
  toggleEventAccess();
});

if (Array.isArray(window.__lyyuanActivityEvents)) {
  eventOptions = window.__lyyuanActivityEvents;
  renderEventOptions(eventIdInput?.value || "");
  toggleEventAccess();
}

onAuthStateChanged(auth, async (user) => {
  loginButton.disabled = false;
  if (!user) {
    gate.classList.remove("hidden");
    app.classList.add("hidden");
    gateStatus.textContent = "請使用管理員 Gmail 登入。";
    loginButton.textContent = "使用 Google 帳號登入";
    return;
  }
  if (!isAdminEmail(user.email)) {
    gate.classList.remove("hidden");
    app.classList.add("hidden");
    gateStatus.textContent = "此帳號沒有後台管理權限。";
    loginButton.textContent = "改用其他帳號登入";
    await signOut(auth);
    return;
  }
  gate.classList.add("hidden");
  app.classList.remove("hidden");
  userLabel.textContent = user.email || "管理員";
  const [eventResult, articleResult] = await Promise.allSettled([loadEventOptions(), loadArticles()]);
  if (eventResult.status === "rejected") {
    console.error("指定活動載入失敗：", eventResult.reason);
    renderEventOptions(eventIdInput?.value || "");
    toggleEventAccess();
  }
  if (articleResult.status === "rejected") {
    console.error("文章列表載入失敗：", articleResult.reason);
    listEl.innerHTML = '<div class="empty">文章載入失敗，請重新整理頁面後再試。</div>';
  }
});
