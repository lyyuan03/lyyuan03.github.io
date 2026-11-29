#!/usr/bin/env node
// 把一篇文章加密成可放進公開儲存庫的信封（只有 GitHub Actions 的服務帳號能解開）。
// 用法：
//   node scripts/article-publisher/encrypt-article.mjs --meta meta.json --body body.md
//        [--pem secure-imports/jinmu-service-public-key.pem] [--out secure-imports/articles/<id>.enc.json]
// meta.json 與 body.md 是明文，請放在儲存庫以外的位置，不要提交。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PublishError, encryptPayload, validatePayload } from './lib.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};
try {
  const metaPath = arg('--meta');
  const bodyPath = arg('--body');
  if (!metaPath || !bodyPath) throw new PublishError('必須指定 --meta 與 --body。');
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const payload = { schema: 1, ...meta, content: readFileSync(bodyPath, 'utf8').trim() };
  payload.articleId = payload.articleId || payload.id || payload.slug;
  const doc = validatePayload(payload); // 先做格式檢查，不合格就不產生信封
  const pem = readFileSync(resolve(repoRoot, arg('--pem', 'secure-imports/jinmu-service-public-key.pem')));
  const envelope = encryptPayload(payload, pem);
  const out = resolve(repoRoot, arg('--out', `secure-imports/articles/${doc.id}.enc.json`));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(envelope, null, 2)}\n`);
  console.log(`已產生加密檔：${out}`);
  console.log(`文章 ${doc.id}｜${doc.visibility === 'paid' ? '贊助專屬' : '公開'}｜${doc.publishState === 'published' ? '發布' : '草稿'}｜內文圖片 ${doc.images.length - 2} 張`);
} catch (error) {
  console.error(error instanceof PublishError ? error.message : error);
  process.exit(1);
}
