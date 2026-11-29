#!/usr/bin/env node
// 用法：
//   node scripts/article-publisher/publish-article.mjs secure-imports/articles/<id>.enc.json [...更多加密檔]
//   選項：--dry-run（只解密與驗證，不寫入）  --skip-live（略過圖片線上載入檢查）
// 需要環境變數 FIREBASE_SERVICE_ACCOUNT_JSON（GitHub Actions 由 secrets.FIREBASE_SERVICE_ACCOUNT 提供）。
import { appendFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, PublishError, publishEnvelope } from './lib.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const files = args.filter((a) => !a.startsWith('--'));
const dryRun = flags.has('--dry-run');
const summaryPath = process.env.GITHUB_STEP_SUMMARY;
const summary = (line) => { if (summaryPath) appendFileSync(summaryPath, `${line}\n`); };
const fail = (title, message) => {
  console.error(`::error title=${title}::${String(message).replace(/\r?\n/g, '%0A')}`);
  console.error(`\n${title}\n${message}`);
  summary(`### ❌ ${title}\n\n\`\`\`\n${message}\n\`\`\``);
};

async function main() {
  if (!files.length) throw new PublishError('沒有指定要上架的加密檔。');
  if (!dryRun && process.env.GITHUB_REF !== 'refs/heads/main') {
    throw new PublishError('只有合併到 main 之後的 GitHub Actions 才能寫入正式資料庫。');
  }
  let credentials;
  try { credentials = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '{}'); } catch { credentials = {}; }
  if (!credentials.private_key) throw new PublishError('缺少 FIREBASE_SERVICE_ACCOUNT 憑證（GitHub Actions secret）。');
  if (credentials.project_id !== PROJECT) throw new PublishError(`服務帳號不屬於預期的 Firebase 專案 ${PROJECT}。`);

  let db = null;
  let serverTimestamp = null;
  if (!dryRun) {
    const requireFromFunctions = createRequire(join(repoRoot, 'functions', 'package.json'));
    const { initializeApp, cert } = requireFromFunctions('firebase-admin/app');
    const { getFirestore, FieldValue } = requireFromFunctions('firebase-admin/firestore');
    db = getFirestore(initializeApp({ credential: cert(credentials), projectId: PROJECT }));
    serverTimestamp = FieldValue.serverTimestamp();
  }

  const reports = [];
  for (const file of files) {
    const envelope = JSON.parse(readFileSync(resolve(repoRoot, file), 'utf8'));
    const report = await publishEnvelope({
      envelope,
      privateKeyPem: credentials.private_key,
      db,
      serverTimestamp,
      repoRoot,
      skipLive: flags.has('--skip-live'),
      dryRun
    });
    reports.push(report);
    console.log(dryRun ? 'ARTICLE_VALIDATED' : 'ARTICLE_PUBLISHED', JSON.stringify(report));
    summary(`### ✅ ${dryRun ? '檢查通過（未寫入）' : '已寫入並回讀驗證'}：${report.articleId}\n\n` +
      `- 可見性：${report.visibility === 'paid' ? '贊助專屬' : '公開'}\n- 狀態：${report.publishState === 'published' ? '已發布' : '草稿'}`);
  }
  return reports;
}

main().catch((error) => {
  if (error instanceof PublishError) fail('文章上架失敗', error.message);
  else fail('文章上架失敗（未預期的錯誤）', `${error?.code ? `[${error.code}] ` : ''}${error?.message || error}`);
  process.exit(1);
});
