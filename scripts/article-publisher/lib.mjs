// 靈元院「永久安全文章上架系統」核心函式。
// 全文與欄位以既有發布服務帳號的公鑰加密，只在 GitHub Actions 內以 FIREBASE_SERVICE_ACCOUNT 解密。
// 本檔不含任何文章明文、金鑰或憑證，也不修改 firestore.rules 或任何會員權限。
import { createCipheriv, createDecipheriv, createHash, constants, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

export const PROJECT = 'lyyuan03-membership';
export const MARKER = '<!-- paid-only -->';
export const ENVELOPE_FORMAT = 'RSA-OAEP-SHA256+AES-256-GCM+gzip';
export const ENVELOPE_SCHEMA = 'lyyuan-article-publish-v1';
export const SITE_ORIGIN = 'https://lyyuan.tw';
export const CATEGORIES = {
  spiritual: '靈修',
  worldly: '人生',
  'spirit-world': '靈界',
  reading: '宇色書房'
};
export const VISIBILITIES = ['open', 'paid'];
export const PUBLISH_STATES = ['draft', 'published'];
export const MAX_INLINE_IMAGES = 6;

export class PublishError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'PublishError';
    this.details = details;
  }
}

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const b64u = (value) => Buffer.from(String(value), 'base64url');

/* ---------- 加密信封 ---------- */

export function encryptPayload(payload, publicKeyPem) {
  const articleId = String(payload?.articleId || '');
  const revision = String(payload?.revision || '');
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const aesKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', aesKey, iv);
  cipher.setAAD(Buffer.from(articleId));
  const encrypted = Buffer.concat([cipher.update(gzipSync(plaintext)), cipher.final()]);
  const ciphertext = Buffer.concat([encrypted, cipher.getAuthTag()]);
  const wrapped = publicEncrypt(
    { key: publicKeyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    aesKey
  );
  aesKey.fill(0);
  return {
    schema: ENVELOPE_SCHEMA,
    format: ENVELOPE_FORMAT,
    articleId,
    revision,
    wrappedAesKey: wrapped.toString('base64url'),
    iv: iv.toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
    plaintextLength: plaintext.length,
    plaintextSha256: sha256(plaintext)
  };
}

export function decryptEnvelope(envelope, privateKeyPem) {
  if (envelope?.schema !== ENVELOPE_SCHEMA || envelope?.format !== ENVELOPE_FORMAT) {
    throw new PublishError('加密檔格式不符，無法解密。');
  }
  let aesKey;
  try {
    aesKey = privateDecrypt(
      { key: privateKeyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      b64u(envelope.wrappedAesKey)
    );
  } catch {
    throw new PublishError('加密檔無法用目前的發布服務帳號金鑰解密（公鑰與服務帳號不一致）。');
  }
  try {
    if (aesKey.length !== 32) throw new PublishError('加密檔的對稱金鑰長度不正確。');
    const cipherText = b64u(envelope.ciphertext);
    const decipher = createDecipheriv('aes-256-gcm', aesKey, b64u(envelope.iv));
    decipher.setAAD(Buffer.from(String(envelope.articleId)));
    decipher.setAuthTag(cipherText.subarray(-16));
    const plaintext = gunzipSync(Buffer.concat([decipher.update(cipherText.subarray(0, -16)), decipher.final()]));
    if (plaintext.length !== envelope.plaintextLength || sha256(plaintext) !== envelope.plaintextSha256) {
      throw new PublishError('解密後內容的長度或雜湊與加密檔記錄不符。');
    }
    return JSON.parse(plaintext.toString('utf8'));
  } catch (error) {
    if (error instanceof PublishError) throw error;
    throw new PublishError('加密檔內容驗證失敗（資料遭竄改或損毀）。');
  } finally {
    aesKey.fill(0);
  }
}

/* ---------- 圖片 ---------- */

export function imageDimensions(buffer) {
  if (buffer.length > 30 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const type = buffer.toString('ascii', 12, 16);
    if (type === 'VP8 ') {
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    }
    if (type === 'VP8L') {
      const b = buffer;
      return {
        width: 1 + (((b[22] & 0x3f) << 8) | b[21]),
        height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6))
      };
    }
    if (type === 'VP8X') {
      return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    }
  }
  if (buffer.length > 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset += 1; continue; }
      const marker = buffer[offset + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      offset += 2 + buffer.readUInt16BE(offset + 2);
    }
  }
  return null;
}

export function imageRepoPath(url, articleId) {
  const prefix = `${SITE_ORIGIN}/assets/articles/${articleId}/`;
  if (typeof url !== 'string' || !url.startsWith(prefix)) return null;
  const file = url.slice(prefix.length).split(/[?#]/)[0];
  if (!file || file.includes('/') || file.includes('..') || !/\.(webp|png|jpe?g)$/i.test(file)) return null;
  return `assets/articles/${articleId}/${file}`;
}

export function inlineImageUrls(content) {
  return [...String(content || '').matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map((match) => match[1]);
}

/* ---------- 驗證 ---------- */

const text = (value) => (typeof value === 'string' ? value.trim() : '');

export function validatePayload(payload, envelope = {}) {
  const errors = [];
  const fail = (message) => errors.push(message);
  if (!payload || typeof payload !== 'object') throw new PublishError('文章資料不是有效的物件。');
  const id = text(payload.articleId);
  if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(id)) fail('articleId 只能包含小寫英數字與連字號，長度 3–81。');
  if (envelope.articleId && envelope.articleId !== id) fail('加密檔的 articleId 與文章資料不一致。');
  if (envelope.revision && envelope.revision !== payload.revision) fail('加密檔的 revision 與文章資料不一致。');
  if (!text(payload.revision)) fail('缺少 revision。');
  if (payload.schema !== 1) fail('文章資料 schema 必須為 1。');
  if (!VISIBILITIES.includes(payload.visibility)) fail('visibility 必須是 open（公開）或 paid（贊助專屬）。');
  if (!PUBLISH_STATES.includes(payload.publishState)) fail('publishState 必須是 draft（草稿）或 published（發布）。');
  if (!Object.hasOwn(CATEGORIES, payload.category)) fail('category 必須是 spiritual、worldly、spirit-world、reading 之一。');
  const title = text(payload.title);
  if (!title || title.length > 120) fail('標題必須為 1–120 字。');
  const excerpt = text(payload.excerpt);
  if (excerpt.length < 20 || excerpt.length > 400) fail('摘要必須為 20–400 字。');
  const topics = Array.isArray(payload.topics) ? payload.topics.map(text).filter(Boolean) : [];
  if (topics.length < 1 || topics.length > 8) fail('文章主題標籤必須為 1–8 個。');
  if (payload.nextReadingId && payload.nextReadingId === id) fail('延伸閱讀不可指向本篇自己。');
  // 補登已公開過的舊文章時，可指定原本的發表日期；只在資料庫尚無發表日期時採用。
  const publishedAt = text(payload.publishedAt);
  if (publishedAt) {
    if (payload.publishState !== 'published') fail('只有發布狀態的文章可以指定 publishedAt。');
    const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(publishedAt) ? Date.parse(publishedAt) : NaN;
    if (Number.isNaN(time)) fail('publishedAt 必須是 ISO 格式的 UTC 時間。');
    else if (time > Date.now()) fail('publishedAt 不可晚於現在。');
  }
  const content = text(payload.content);
  if (!content) fail('缺少文章內文。');

  let publicContent = content;
  let privateContent = '';
  const parts = content.split(MARKER);
  if (payload.visibility === 'paid') {
    if (parts.length !== 2) fail(`贊助專屬文章的內文必須剛好有一個 ${MARKER} 分隔記號（目前 ${parts.length - 1} 個）。`);
    else {
      publicContent = parts[0].trim();
      privateContent = parts[1].trim();
      if (publicContent.length < 300) fail('公開試讀段太短（至少 300 字）。');
      if (privateContent.length < 500) fail('會員正文太短（至少 500 字）。');
      const firstLine = privateContent.split('\n')[0].trim();
      if (firstLine && publicContent.includes(firstLine)) fail('會員正文的內容出現在公開試讀段。');
    }
  } else if (parts.length !== 1) {
    fail(`公開文章不得含有 ${MARKER} 分隔記號。`);
  }

  const urls = {
    cover: text(payload.coverImage),
    thumbnail: text(payload.thumbnailImage)
  };
  const inline = inlineImageUrls(content);
  const maxInline = Number(payload.imageCountException?.max) > MAX_INLINE_IMAGES && text(payload.imageCountException?.reason)
    ? Number(payload.imageCountException.max)
    : MAX_INLINE_IMAGES;
  if (inline.length < 1 || inline.length > maxInline) fail(`內文圖片必須為 1–${maxInline} 張（目前 ${inline.length} 張）。`);
  if (new Set(inline).size !== inline.length) fail('內文圖片網址有重複。');
  if (inline.includes(urls.cover)) fail('封面不可在內文重複出現。');
  if (inline.includes(urls.thumbnail)) fail('9:16 縮圖不可放進內文。');
  if (urls.cover === urls.thumbnail) fail('封面與縮圖不可是同一個檔案。');
  const images = [
    { role: 'cover', url: urls.cover, ratio: 16 / 9 },
    { role: 'thumbnail', url: urls.thumbnail, ratio: 9 / 16 },
    ...inline.map((url, index) => ({ role: `inline-${index + 1}`, url, ratio: null }))
  ];
  for (const image of images) {
    image.path = imageRepoPath(image.url, id);
    if (!image.path) fail(`圖片 ${image.role} 的網址必須是 ${SITE_ORIGIN}/assets/articles/${id}/ 底下的 webp／png／jpg。`);
  }

  if (errors.length) throw new PublishError(`文章格式檢查未通過：\n- ${errors.join('\n- ')}`, { errors });
  return {
    id,
    title,
    excerpt,
    topics,
    visibility: payload.visibility,
    publishState: payload.publishState,
    category: payload.category,
    displayCategory: text(payload.displayCategory) || CATEGORIES[payload.category],
    publicContent,
    privateContent,
    safeContent: payload.visibility === 'paid' ? `${publicContent}\n\n${MARKER}` : content,
    contentHash: payload.visibility === 'paid' ? sha256(Buffer.from(privateContent, 'utf8')) : '',
    images
  };
}

export function checkImagesOnDisk(images, repoRoot) {
  const errors = [];
  const checked = [];
  for (const image of images) {
    const file = join(repoRoot, image.path);
    if (!existsSync(file)) { errors.push(`找不到圖片檔 ${image.path}（請先把圖片放進儲存庫並合併）。`); continue; }
    const bytes = readFileSync(file);
    const size = imageDimensions(bytes);
    if (!size) { errors.push(`無法讀取圖片尺寸：${image.path}`); continue; }
    if (bytes.length < 5000) errors.push(`圖片檔過小，疑似損毀：${image.path}`);
    if (image.ratio && Math.abs(size.width / size.height - image.ratio) / image.ratio > 0.03) {
      errors.push(`${image.role === 'cover' ? '封面需為 16:9' : '縮圖需為 9:16'}，但 ${image.path} 是 ${size.width}×${size.height}。`);
    }
    checked.push({ ...image, bytes, size, sha256: sha256(bytes) });
  }
  if (errors.length) throw new PublishError(`圖片檢查未通過：\n- ${errors.join('\n- ')}`, { errors });
  return checked;
}

export async function waitForImagesLive(checked, { fetchImpl = fetch, attempts = 72, delayMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let pending = checked;
  for (let attempt = 0; attempt < attempts && pending.length; attempt += 1) {
    const results = await Promise.all(pending.map(async (image) => {
      try {
        const response = await fetchImpl(image.url, { signal: AbortSignal.timeout(10000), cache: 'no-store' });
        if (!response.ok) return false;
        return sha256(Buffer.from(await response.arrayBuffer())) === image.sha256;
      } catch { return false; }
    }));
    pending = pending.filter((_, index) => !results[index]);
    if (pending.length && attempt < attempts - 1) await sleep(delayMs);
  }
  if (pending.length) {
    throw new PublishError(`以下圖片尚未在 ${SITE_ORIGIN} 正常載入或內容與儲存庫不一致：\n- ${pending.map((p) => p.url).join('\n- ')}`);
  }
}

/* ---------- 寫入內容 ---------- */

export function buildWrites({ doc, existingArticle, existingBody, serverTimestamp, source }) {
  const errors = [];
  const accessType = doc.visibility === 'paid' ? 'paid' : 'open';
  if (existingArticle) {
    if (existingArticle.requiredPermission || existingArticle.accessType === 'event') {
      errors.push('同一個 ID 已是活動限定文章，不可覆寫。');
    }
    const existingAccess = existingArticle.accessType || 'open';
    if (existingAccess !== accessType) {
      errors.push(`既有文章的可見性是「${existingAccess}」，不可由上架系統改成「${accessType}」（避免意外公開或鎖住內容）。`);
    }
    if (existingArticle.status === 'published' && doc.publishState === 'draft') {
      errors.push('既有文章已發布，不可由上架系統退回草稿。');
    }
  }
  if (accessType === 'open' && existingBody) {
    errors.push('這篇文章是公開文章，但 paidArticleBodies 已有同 ID 的會員全文，請先人工處理。');
  }
  if (errors.length) throw new PublishError(`既有資料檢查未通過：\n- ${errors.join('\n- ')}`, { errors });

  const payload = doc.payload;
  const oldBody = existingBody || {};
  const oldVersion = Number(oldBody.contentVersion || 0);
  const version = accessType === 'paid'
    ? (oldBody.contentHash === doc.contentHash ? Math.max(1, oldVersion) : oldVersion + 1)
    : 0;
  const articleFields = {
    id: doc.id,
    slug: doc.id,
    title: doc.title,
    category: doc.category,
    displayCategory: doc.displayCategory,
    excerpt: doc.excerpt,
    topics: doc.topics,
    coverImage: payload.coverImage,
    thumbnailImage: payload.thumbnailImage,
    status: doc.publishState,
    accessType,
    privatePaidContent: accessType === 'paid',
    hidden: false,
    systemRecord: false,
    content: doc.safeContent,
    eventId: '',
    eventName: '',
    encryptedContent: '',
    eventIv: '',
    encryption: '',
    magicLinkAccess: {},
    updatedAt: serverTimestamp
  };
  for (const key of ['nextReadingId', 'thumbnailTitle', 'series', 'readingLevel', 'sharePath', 'bookTitle', 'bookAuthor', 'bookPublisher', 'bookPurchaseUrl', 'bookCoverImage']) {
    const value = text(payload[key]);
    if (value) articleFields[key] = value;
  }
  if (accessType === 'paid') {
    articleFields.paidContentHash = doc.contentHash;
    articleFields.paidContentVersion = version;
  }
  if (!existingArticle) articleFields.createdAt = serverTimestamp;
  if (doc.publishState === 'published' && !existingArticle?.publishedAt) {
    articleFields.publishedAt = text(payload.publishedAt) ? new Date(text(payload.publishedAt)) : serverTimestamp;
  }

  let bodyFields = null;
  if (accessType === 'paid') {
    bodyFields = {
      articleId: doc.id,
      title: doc.title,
      status: doc.publishState,
      active: true,
      content: doc.privateContent,
      contentHash: doc.contentHash,
      contentVersion: version,
      source,
      updatedAt: serverTimestamp
    };
    if (!existingBody) bodyFields.createdAt = serverTimestamp;
    if (existingBody && oldBody.contentHash !== doc.contentHash) {
      Object.assign(bodyFields, {
        previousContentBackup: String(oldBody.content || ''),
        previousContentHashBackup: String(oldBody.contentHash || ''),
        previousContentVersionBackup: oldVersion,
        previousBackupAt: serverTimestamp
      });
    }
  }
  return { articleFields, bodyFields, version };
}

/* ---------- 單篇上架流程 ---------- */

export async function publishEnvelope({
  envelope,
  privateKeyPem,
  db,
  serverTimestamp,
  repoRoot,
  fetchImpl = fetch,
  skipLive = false,
  dryRun = false,
  liveOptions = {}
}) {
  const payload = decryptEnvelope(envelope, privateKeyPem);
  const doc = validatePayload(payload, envelope);
  doc.payload = payload;
  const checked = checkImagesOnDisk(doc.images, repoRoot);
  if (dryRun) {
    return { dryRun: true, articleId: doc.id, visibility: doc.visibility, publishState: doc.publishState, imageCount: checked.length };
  }
  if (!skipLive) await waitForImagesLive(checked, { fetchImpl, ...liveOptions });

  const articleRef = db.doc(`articles/${doc.id}`);
  const bodyRef = db.doc(`paidArticleBodies/${doc.id}`);
  const source = `github-article-publisher:${payload.revision}`;
  let version = 0;
  try {
    await db.runTransaction(async (tx) => {
      const [articleSnap, bodySnap] = await Promise.all([tx.get(articleRef), tx.get(bodyRef)]);
      const writes = buildWrites({
        doc,
        existingArticle: articleSnap.exists ? articleSnap.data() : null,
        existingBody: bodySnap.exists ? bodySnap.data() : null,
        serverTimestamp,
        source
      });
      version = writes.version;
      tx.set(articleRef, writes.articleFields, { merge: true });
      if (writes.bodyFields) tx.set(bodyRef, writes.bodyFields, { merge: true });
    });
  } catch (error) {
    if (error instanceof PublishError) throw error;
    const code = error?.code ? `（Firestore 錯誤碼 ${error.code}）` : '';
    throw new PublishError(`寫入 Firestore 失敗${code}：${error?.message || error}`);
  }

  // 寫入後從 Firestore 回讀驗證
  const [articleSnap, bodySnap] = await Promise.all([articleRef.get(), bodyRef.get()]);
  const a = articleSnap.exists ? articleSnap.data() : null;
  const b = bodySnap.exists ? bodySnap.data() : null;
  const problems = [];
  if (!a) problems.push('回讀不到 articles 文件。');
  else {
    if (a.status !== doc.publishState) problems.push('articles.status 與預期不符。');
    if (a.accessType !== (doc.visibility === 'paid' ? 'paid' : 'open')) problems.push('articles.accessType 與預期不符。');
    if (a.content !== doc.safeContent) problems.push('articles.content 與預期不符。');
    if (doc.visibility === 'paid') {
      if (a.privatePaidContent !== true) problems.push('articles.privatePaidContent 不是 true。');
      if (a.content.includes(doc.privateContent.slice(0, 40))) problems.push('articles.content 含有會員正文。');
      if ((a.content.split(MARKER).length - 1) !== 1) problems.push('articles.content 的分隔記號數量不是 1。');
    }
    for (const key of ['coverImage', 'thumbnailImage']) {
      if (a[key] !== payload[key]) problems.push(`articles.${key} 與預期不符。`);
    }
    if (doc.publishState === 'published' && !a.publishedAt) problems.push('已發布文章缺少 publishedAt。');
  }
  if (doc.visibility === 'paid') {
    if (!b) problems.push('回讀不到 paidArticleBodies 文件。');
    else {
      if (b.content !== doc.privateContent) problems.push('paidArticleBodies.content 與預期不符。');
      if (b.contentHash !== doc.contentHash || a?.paidContentHash !== b.contentHash) problems.push('會員正文雜湊不一致。');
      if (b.status !== doc.publishState || b.active !== true) problems.push('paidArticleBodies 的 status 或 active 與預期不符。');
    }
  } else if (b) {
    problems.push('公開文章不應有 paidArticleBodies 文件。');
  }
  if (problems.length) throw new PublishError(`寫入後回讀驗證未通過：\n- ${problems.join('\n- ')}`, { problems });

  // 未登入者的存取檢查
  const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
  const guestArticle = await fetchImpl(`${base}/articles/${doc.id}`, { signal: AbortSignal.timeout(15000) });
  const wantArticle = doc.publishState === 'published' ? 200 : 403;
  if (guestArticle.status !== wantArticle) {
    throw new PublishError(`未登入者讀取 articles 的結果是 HTTP ${guestArticle.status}，預期 ${wantArticle}。`);
  }
  let guestBodyStatus = null;
  if (doc.visibility === 'paid') {
    const guestBody = await fetchImpl(`${base}/paidArticleBodies/${doc.id}`, { signal: AbortSignal.timeout(15000) });
    guestBodyStatus = guestBody.status;
    if (guestBody.status !== 403) {
      throw new PublishError(`未登入者可以讀取會員正文（HTTP ${guestBody.status}），預期 403，請立即檢查安全規則。`);
    }
  }
  return {
    articleId: doc.id,
    visibility: doc.visibility,
    publishState: doc.publishState,
    version,
    publicChars: doc.safeContent.length,
    privateChars: doc.privateContent.length,
    inlineImages: doc.images.filter((i) => i.role.startsWith('inline-')).length,
    guestArticleStatus: guestArticle.status,
    guestPrivateBodyStatus: guestBodyStatus
  };
}
