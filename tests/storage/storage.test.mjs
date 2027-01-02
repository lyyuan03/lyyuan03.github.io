import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, uploadString } from 'firebase/storage';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-storage', storage: { rules: await readFile('storage.rules', 'utf8') } });
});
after(async () => env?.cleanup());
const upload = (ctx, path, contentType = 'image/webp') => uploadString(ref(ctx.storage(), path), 'x', 'raw', { contentType });
const as = (email, email_verified) => env.authenticatedContext(`${email}-${email_verified}`, { email, email_verified });

test('文章圖片只有已驗證的管理員能寫入', async () => {
  await assertFails(upload(env.unauthenticatedContext(), 'articles/a/1.webp'));
  await assertFails(upload(as('someone@gmail.com', true), 'articles/a/2.webp'));
  await assertFails(upload(as('lyyuan03@gmail.com', false), 'articles/a/3.webp'));
  await assertFails(upload(as('lyyuan03@gmail.com', true), 'articles/a/4.txt', 'text/plain'));
  await assertSucceeds(upload(as('lyyuan03@gmail.com', true), 'articles/a/5.webp'));
});
test('其他路徑一律拒絕', async () => {
  await assertFails(upload(as('lyyuan03@gmail.com', true), 'private/x.webp'));
});
