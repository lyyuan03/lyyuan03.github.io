// 〈神明有政治立場嗎？一則選舉預言，照見了誰的心？〉付費文選：以草稿建立。
// 全文只以既有發布服務帳號的公鑰加密存放於 secure-imports/shenming-political-projection-2026.enc.json，
// 只在 GitHub Actions 內以既有 FIREBASE_SERVICE_ACCOUNT 解密；不輸出明文，不寫入任何靜態檔。
// 寫入：
//   articles/{id}            公開外殼：試讀段 + <!-- paid-only --> 記號，status 為 draft
//   paidArticleBodies/{id}   會員全文（受 Firestore 規則保護），status 為 draft
// 發布（draft → published）請在後台儲存時完成，本腳本不會發布。
import { readFileSync } from 'node:fs';
import { constants, privateDecrypt, createDecipheriv, createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const ARTICLE_ID = 'shenming-political-projection-2026';
const REVISION = '20261129-initial-draft-v1';
const PROJECT = 'lyyuan03-membership';
const MARKER = '<!-- paid-only -->';
const encPath = 'secure-imports/shenming-political-projection-2026.enc.json';
const b64u = (value) => Buffer.from(String(value), 'base64url');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const credentials = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '{}');
if (!credentials.private_key) throw new Error('Firebase publishing credentials are missing');
if (credentials.project_id !== PROJECT) throw new Error('Unexpected Firebase project');

const envelope = JSON.parse(readFileSync(encPath, 'utf8'));
if (envelope.format !== 'RSA-OAEP-SHA256+AES-256-GCM+gzip' || envelope.articleId !== ARTICLE_ID || envelope.revision !== REVISION) {
  throw new Error('Encrypted article identity mismatch');
}
const aesKey = privateDecrypt(
  { key: credentials.private_key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
  b64u(envelope.wrappedAesKey)
);
let plaintext;
try {
  if (aesKey.length !== 32) throw new Error('Invalid AES key');
  const cipherText = b64u(envelope.ciphertext);
  const decoder = createDecipheriv('aes-256-gcm', aesKey, b64u(envelope.iv));
  decoder.setAuthTag(cipherText.subarray(-16));
  plaintext = gunzipSync(Buffer.concat([decoder.update(cipherText.subarray(0, -16)), decoder.final()]));
} finally {
  aesKey.fill(0);
}
if (plaintext.length !== envelope.plaintextLength || sha256(plaintext) !== envelope.plaintextSha256) {
  throw new Error('Protected article digest mismatch');
}
const payload = JSON.parse(plaintext.toString('utf8'));

// 內容與欄位驗證
const parts = String(payload.content || '').split(MARKER);
if (payload.articleId !== ARTICLE_ID || payload.id !== ARTICLE_ID || payload.slug !== ARTICLE_ID) throw new Error('Article id mismatch');
if (payload.accessType !== 'paid' || payload.status !== 'draft' || payload.category !== 'spiritual') throw new Error('Unexpected article contract');
if (parts.length !== 2) throw new Error('Article must contain exactly one paid-only marker');
const publicContent = parts[0].trim();
const privateContent = parts[1].trim();
if (publicContent.length < 800 || privateContent.length < 2000) throw new Error('Public preview or private body is unexpectedly short');
const privateFirstLine = privateContent.split('\n')[0].trim();
if (!privateFirstLine || publicContent.includes(privateFirstLine)) throw new Error('Private text leaked into the public preview');
if (payload.content.includes('**')) throw new Error('Unexpected bold markup');
const imageUrls = [...privateContent.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]);
const imageBase = `https://lyyuan.tw/assets/articles/${ARTICLE_ID}/`;
if (imageUrls.length !== 2 || !imageUrls.every((u) => u.startsWith(imageBase))) throw new Error('Unexpected inline images');
for (const field of ['coverImage', 'thumbnailImage']) {
  if (!String(payload[field] || '').startsWith(imageBase)) throw new Error(`Unexpected ${field}`);
}

const safeContent = `${publicContent}\n\n${MARKER}`;
const contentHash = sha256(Buffer.from(privateContent, 'utf8'));

const app = initializeApp({ credential: cert(credentials), projectId: PROJECT });
const db = getFirestore(app);
const articleRef = db.doc(`articles/${ARTICLE_ID}`);
const bodyRef = db.doc(`paidArticleBodies/${ARTICLE_ID}`);

let version = 1;
await db.runTransaction(async (tx) => {
  const [articleSnap, bodySnap] = await Promise.all([tx.get(articleRef), tx.get(bodyRef)]);
  if (articleSnap.exists) {
    const existing = articleSnap.data() || {};
    // 已存在且不是草稿，一律不覆寫，避免蓋掉已發布內容。
    if (existing.status !== 'draft' || existing.accessType !== 'paid') {
      throw new Error('Article already exists and is not a paid draft; refusing to overwrite');
    }
  }
  const oldBody = bodySnap.exists ? bodySnap.data() || {} : {};
  const oldVersion = Number(oldBody.contentVersion || 0);
  version = oldBody.contentHash === contentHash ? Math.max(1, oldVersion) : oldVersion + 1;

  const articleFields = {
    id: ARTICLE_ID, slug: ARTICLE_ID, title: payload.title,
    category: payload.category, displayCategory: payload.displayCategory,
    excerpt: payload.excerpt, coverImage: payload.coverImage, thumbnailImage: payload.thumbnailImage,
    topics: payload.topics, nextReadingId: payload.nextReadingId,
    bookTitle: payload.bookTitle, bookAuthor: payload.bookAuthor, bookPublisher: payload.bookPublisher,
    bookPurchaseUrl: payload.bookPurchaseUrl, bookCoverImage: payload.bookCoverImage,
    status: 'draft', accessType: 'paid', privatePaidContent: true,
    content: safeContent, paidContentHash: contentHash, paidContentVersion: version,
    eventId: '', eventName: '', encryptedContent: '', eventIv: '', encryption: '', magicLinkAccess: {},
    updatedAt: FieldValue.serverTimestamp()
  };
  if (!articleSnap.exists) articleFields.createdAt = FieldValue.serverTimestamp();
  const bodyFields = {
    articleId: ARTICLE_ID, title: payload.title, status: 'draft', active: true,
    content: privateContent, contentHash, contentVersion: version,
    source: `github-encrypted-paid-draft:${REVISION}`,
    updatedAt: FieldValue.serverTimestamp()
  };
  if (!bodySnap.exists) bodyFields.createdAt = FieldValue.serverTimestamp();
  if (bodySnap.exists && oldBody.contentHash !== contentHash) {
    Object.assign(bodyFields, {
      previousContentBackup: String(oldBody.content || ''),
      previousContentHashBackup: String(oldBody.contentHash || ''),
      previousContentVersionBackup: oldVersion,
      previousBackupAt: FieldValue.serverTimestamp()
    });
  }
  tx.set(articleRef, articleFields, { merge: true });
  tx.set(bodyRef, bodyFields, { merge: true });
});

// 寫入後回讀驗證
const [verifiedArticle, verifiedBody] = await Promise.all([articleRef.get(), bodyRef.get()]);
const a = verifiedArticle.data() || {};
const b = verifiedBody.data() || {};
if (!verifiedArticle.exists || !verifiedBody.exists) throw new Error('Post-write documents missing');
if (a.status !== 'draft' || a.accessType !== 'paid' || a.privatePaidContent !== true) throw new Error('Public shell contract failed');
if (a.content !== safeContent || a.content.includes(privateFirstLine)) throw new Error('Public content verification failed');
if (b.content !== privateContent || b.contentHash !== contentHash || a.paidContentHash !== b.contentHash) throw new Error('Private body verification failed');

// 未登入者不得讀到會員全文
const anonymous = await fetch(
  `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/paidArticleBodies/${ARTICLE_ID}`,
  { signal: AbortSignal.timeout(15000) }
);
if (anonymous.status !== 403) throw new Error(`Anonymous private read was not denied (HTTP ${anonymous.status})`);

console.log('SHENMING_PAID_DRAFT_CREATED', JSON.stringify({
  articleId: ARTICLE_ID, status: a.status, accessType: a.accessType, version: b.contentVersion,
  publicChars: a.content.length, privateChars: b.content.length, inlineImages: imageUrls.length,
  anonymousPrivateReadStatus: anonymous.status
}));
