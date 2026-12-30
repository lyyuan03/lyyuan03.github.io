import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  MARKER, PublishError, buildWrites, checkImagesOnDisk, decryptEnvelope, encryptPayload,
  imageDimensions, publishEnvelope, validatePayload
} from './lib.mjs';
import { readFileSync } from 'node:fs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = 'shenming-political-projection-2026';
const base = `https://lyyuan.tw/assets/articles/${ID}/`;
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const other = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});

const pub = '甲'.repeat(400);
const priv = '乙'.repeat(900);
const sample = (over = {}) => ({
  schema: 1, articleId: ID, revision: 'r1', visibility: 'paid', publishState: 'draft',
  title: '測試文章標題', category: 'spiritual',
  excerpt: '這是一段至少二十個字的測試摘要，用來通過摘要長度的檢查。',
  topics: ['信仰與人', '修行心性'], nextReadingId: 'another-article',
  coverImage: `${base}cover.webp`, thumbnailImage: `${base}thumbnail-450x800.webp`,
  content: `${pub}\n\n![圖一](${base}01-vessel.webp)\n\n${MARKER}\n\n${priv}\n\n![圖二](${base}02-projection.webp)`,
  ...over
});

/* 假的 Firestore：只實作上架流程用到的部分 */
function fakeDb(seed = {}) {
  const store = new Map(Object.entries(seed));
  const apply = (path, fields) => {
    const next = { ...(store.get(path) || {}) };
    for (const [k, v] of Object.entries(fields)) next[k] = v === 'TS' ? 'TS-SET' : v;
    store.set(path, next);
  };
  const ref = (path) => ({
    path,
    get: async () => ({ exists: store.has(path), data: () => store.get(path) })
  });
  return {
    store,
    doc: ref,
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      set: (r, fields) => apply(r.path, fields)
    })
  };
}
const fetchOk = (map = {}) => async (url) => {
  for (const [needle, status] of Object.entries(map)) if (url.includes(needle)) return { status, ok: status < 400, arrayBuffer: async () => new ArrayBuffer(0) };
  return { status: 403, ok: false };
};
const envelopeFor = (payload) => encryptPayload(payload, publicKey);
const run = (payload, extra = {}) => publishEnvelope({
  envelope: envelopeFor(payload), privateKeyPem: privateKey, db: extra.db || fakeDb(), serverTimestamp: 'TS',
  repoRoot, skipLive: true, fetchImpl: extra.fetchImpl || fetchOk({ '/paidArticleBodies/': 403, '/articles/': payload.publishState === 'published' ? 200 : 403 }), ...extra.opts
});

test('加密信封可往返，錯誤金鑰與竄改都會失敗', () => {
  const payload = sample();
  const envelope = envelopeFor(payload);
  assert.equal(JSON.stringify(envelope).includes('乙'), false, '信封內不得出現明文');
  assert.deepEqual(decryptEnvelope(envelope, privateKey), payload);
  assert.throws(() => decryptEnvelope(envelope, other.privateKey), PublishError);
  const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
  assert.throws(() => decryptEnvelope(tampered, privateKey), PublishError);
  assert.throws(() => decryptEnvelope({ ...envelope, articleId: 'other-id-here' }, privateKey), PublishError);
});

test('合格的贊助專屬文章通過驗證並正確拆分試讀與會員正文', () => {
  const doc = validatePayload(sample());
  assert.equal(doc.displayCategory, '靈修');
  assert.ok(doc.safeContent.endsWith(MARKER));
  assert.ok(!doc.safeContent.includes('乙'));
  assert.equal(doc.privateContent.startsWith('乙'), true);
  assert.equal(doc.images.length, 4);
});

test('格式錯誤都會被擋下並說明原因', () => {
  const bad = (over, pattern) => assert.throws(() => validatePayload(sample(over)), (e) => e instanceof PublishError && pattern.test(e.message));
  bad({ content: sample().content.replace(MARKER, '') }, /分隔記號/);
  bad({ content: sample().content + `\n${MARKER}` }, /分隔記號/);
  bad({ visibility: 'open' }, /不得含有/);
  bad({ visibility: 'members' }, /visibility/);
  bad({ publishState: 'live' }, /publishState/);
  bad({ category: 'misc' }, /category/);
  bad({ topics: [] }, /標籤/);
  bad({ nextReadingId: ID }, /延伸閱讀/);
  bad({ coverImage: 'https://example.com/a.webp' }, /網址必須是/);
  bad({ content: sample().content + `\n![封面](${base}cover.webp)` }, /封面不可在內文重複/);
  bad({ content: `${pub}\n\n${MARKER}\n\n${priv}` }, /內文圖片必須為/);
  bad({ content: `${pub}\n\n${MARKER}\n\n${priv}`.replace(pub, pub + [1, 2, 3, 4, 5, 6, 7].map((i) => `![x](${base}p${i}.webp)`).join('\n')) }, /內文圖片必須為/);
});

test('圖片數量例外需附理由才可超過 6 張', () => {
  const imgs = [1, 2, 3, 4, 5, 6, 7].map((i) => `![x](${base}p${i}.webp)`).join('\n\n');
  const content = `${pub}\n\n${imgs}\n\n${MARKER}\n\n${priv}`;
  assert.throws(() => validatePayload(sample({ content, imageCountException: { max: 8 } })), PublishError);
  assert.doesNotThrow(() => validatePayload(sample({ content, imageCountException: { max: 8, reason: '作者指定' } })));
});

test('圖片尺寸解析與 16:9／9:16 檢查（使用儲存庫內的實際圖片）', () => {
  const cover = imageDimensions(readFileSync(resolve(repoRoot, `assets/articles/${ID}/cover.webp`)));
  const thumb = imageDimensions(readFileSync(resolve(repoRoot, `assets/articles/${ID}/thumbnail-450x800.webp`)));
  assert.deepEqual(cover, { width: 1600, height: 900 });
  assert.deepEqual(thumb, { width: 450, height: 800 });
  assert.doesNotThrow(() => checkImagesOnDisk(validatePayload(sample()).images, repoRoot));
  // 封面與縮圖對調：比例不符
  const swapped = validatePayload(sample({ coverImage: `${base}thumbnail-450x800.webp`, thumbnailImage: `${base}cover.webp` }));
  assert.throws(() => checkImagesOnDisk(swapped.images, repoRoot), /16:9|9:16/);
  // 檔案不存在
  const missing = validatePayload(sample({ coverImage: `${base}nope.webp` }));
  assert.throws(() => checkImagesOnDisk(missing.images, repoRoot), /找不到圖片檔/);
});

test('贊助專屬草稿：寫入公開外殼與受保護正文，並回讀、確認未登入者被拒', async () => {
  const db = fakeDb();
  const report = await run(sample(), { db });
  const article = db.store.get(`articles/${ID}`);
  const body = db.store.get(`paidArticleBodies/${ID}`);
  assert.equal(article.status, 'draft');
  assert.equal(article.accessType, 'paid');
  assert.equal(article.privatePaidContent, true);
  assert.ok(!article.content.includes('乙'));
  assert.ok(article.content.endsWith(MARKER));
  assert.equal(body.content.startsWith('乙'), true);
  assert.equal(body.status, 'draft');
  assert.equal(article.publishedAt, undefined);
  assert.equal(report.guestPrivateBodyStatus, 403);
});

test('草稿轉發布：補上 publishedAt，內容未變時版本不增加', async () => {
  const db = fakeDb();
  await run(sample(), { db });
  const report = await run(sample({ revision: 'r2', publishState: 'published' }), { db });
  assert.equal(db.store.get(`articles/${ID}`).status, 'published');
  assert.ok(db.store.get(`articles/${ID}`).publishedAt);
  assert.equal(db.store.get(`paidArticleBodies/${ID}`).status, 'published');
  assert.equal(report.version, 1);
});

test('補登舊文章：沿用指定的發表日期，且不覆寫既有日期', async () => {
  const at = '2026-08-28T11:05:00.000Z';
  const db = fakeDb();
  await run(sample({ publishState: 'published', publishedAt: at }), { db });
  assert.equal(db.store.get(`articles/${ID}`).publishedAt.toISOString(), at);
  const existing = fakeDb({ [`articles/${ID}`]: { status: 'published', accessType: 'paid', publishedAt: 'x' } });
  await run(sample({ publishState: 'published', publishedAt: at }), { db: existing });
  assert.equal(existing.store.get(`articles/${ID}`).publishedAt, 'x');
  await assert.rejects(run(sample({ publishState: 'published', publishedAt: '2999-01-01T00:00:00Z' })), /不可晚於現在/);
  await assert.rejects(run(sample({ publishedAt: at })), /只有發布狀態/);
});

test('公開文章發布：不產生會員正文文件', async () => {
  const db = fakeDb();
  const content = `${pub}\n\n![a](${base}01-vessel.webp)\n\n${priv}`;
  const payload = sample({ visibility: 'open', publishState: 'published', content });
  const report = await run(payload, { db, fetchImpl: fetchOk({ '/articles/': 200 }) });
  assert.equal(db.store.has(`paidArticleBodies/${ID}`), false);
  assert.equal(db.store.get(`articles/${ID}`).accessType, 'open');
  assert.equal(report.guestPrivateBodyStatus, null);
});

test('保護既有資料：不退回草稿、不改可見性、不蓋活動文章', async () => {
  const published = { status: 'published', accessType: 'paid', publishedAt: 'x' };
  await assert.rejects(run(sample(), { db: fakeDb({ [`articles/${ID}`]: published }) }), /已發布，不可/);
  await assert.rejects(run(sample({ visibility: 'open', content: `${pub}\n![a](${base}01-vessel.webp)\n${priv}` }), { db: fakeDb({ [`articles/${ID}`]: { status: 'draft', accessType: 'paid' } }) }), /不可由上架系統改成/);
  await assert.rejects(run(sample(), { db: fakeDb({ [`articles/${ID}`]: { status: 'draft', accessType: 'event', requiredPermission: 'x' } }) }), /活動限定/);
});

test('未登入者能讀到會員正文時必須回報失敗', async () => {
  await assert.rejects(run(sample(), { fetchImpl: fetchOk({ '/paidArticleBodies/': 200, '/articles/': 403 }) }), /可以讀取會員正文/);
});

test('Firestore 寫入失敗要顯示錯誤碼，不可回報成功', async () => {
  const db = fakeDb();
  db.runTransaction = async () => { const e = new Error('Missing or insufficient permissions.'); e.code = 7; throw e; };
  await assert.rejects(run(sample(), { db }), /寫入 Firestore 失敗（Firestore 錯誤碼 7）/);
});

test('只做檢查（dry-run）不會寫入', async () => {
  const db = fakeDb();
  const report = await run(sample(), { db, opts: { dryRun: true } });
  assert.equal(report.dryRun, true);
  assert.equal(db.store.size, 0);
});

test('buildWrites 不會把會員正文放進 articles 文件', () => {
  const doc = validatePayload(sample());
  doc.payload = sample();
  const { articleFields, bodyFields } = buildWrites({ doc, existingArticle: null, existingBody: null, serverTimestamp: 'TS', source: 's' });
  assert.ok(!JSON.stringify(articleFields).includes('乙'));
  assert.ok(JSON.stringify(bodyFields).includes('乙'));
});

test('儲存庫內的加密檔不含任何明文且格式正確', async () => {
  const { readdirSync } = await import('node:fs');
  const dir = resolve(repoRoot, 'secure-imports/articles');
  let names = [];
  try { names = readdirSync(dir).filter((n) => n.endsWith('.enc.json')); } catch { /* 尚無文章 */ }
  for (const name of names) {
    const raw = readFileSync(resolve(dir, name), 'utf8');
    const envelope = JSON.parse(raw);
    assert.equal(envelope.schema, 'lyyuan-article-publish-v1', name);
    assert.deepEqual(Object.keys(envelope).sort(), ['articleId', 'ciphertext', 'format', 'iv', 'plaintextLength', 'plaintextSha256', 'revision', 'schema', 'wrappedAesKey'], name);
    assert.equal(name, `${envelope.articleId}.enc.json`);
    assert.ok(!/[一-鿿]/.test(raw), `${name} 不應含中文明文`);
  }
});
