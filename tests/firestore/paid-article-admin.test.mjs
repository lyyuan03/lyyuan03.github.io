import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';

// 後台新增付費文章時，必須先讀取「尚不存在」的 paidArticleBodies 文件。
// 這個測試確認管理員做得到，且一般人、非會員、未驗證信箱仍然讀不到也寫不了。
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-paid-admin', firestore: { rules: await readFile('firestore.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'paidArticleBodies/pub'), { status: 'published', active: true, content: 'SECRET' });
    await setDoc(doc(db, 'paidArticleBodies/draft'), { status: 'draft', active: true, content: 'SECRET' });
    await setDoc(doc(db, 'articles/pub'), { status: 'published', accessType: 'paid', content: '試讀\n\n<!-- paid-only -->' });
    await setDoc(doc(db, 'articles/draft'), { status: 'draft', accessType: 'paid', content: '試讀' });
  });
});
after(async () => env?.cleanup());
const cache = new Map();
const once = (key, make) => cache.get(key) || cache.set(key, make().firestore()).get(key);
const guest = () => once('guest', () => env.unauthenticatedContext());
const user = (email, email_verified = true) => once(`${email}-${email_verified}`, () => env.authenticatedContext(`u-${email}-${email_verified}`, { email, email_verified }));
const admin = () => user('lyyuan03@gmail.com');

test('管理員可讀取尚不存在的付費正文（後台新增付費文章的第一步）', async () => {
  await assertSucceeds(getDoc(doc(admin(), 'paidArticleBodies/not-yet')));
});
test('管理員可新建並讀回付費正文，含草稿', async () => {
  await assertSucceeds(setDoc(doc(admin(), 'paidArticleBodies/new-draft'), { status: 'draft', active: true, content: 'x' }));
  await assertSucceeds(getDoc(doc(admin(), 'paidArticleBodies/new-draft')));
  await assertSucceeds(getDoc(doc(admin(), 'paidArticleBodies/draft')));
});
for (const [name, db] of [
  ['未登入', () => guest()],
  ['登入但非會員', () => user('someone@gmail.com')],
  ['冒用管理員信箱但信箱未驗證', () => user('lyyuan03@gmail.com', false)]
]) {
  test(`${name}：讀不到也寫不了付費正文`, async () => {
    await assertFails(getDoc(doc(db(), 'paidArticleBodies/pub')));
    await assertFails(getDoc(doc(db(), 'paidArticleBodies/draft')));
    await assertFails(getDoc(doc(db(), 'paidArticleBodies/not-yet')));
    await assertFails(getDocs(collection(db(), 'paidArticleBodies')));
    await assertFails(setDoc(doc(db(), 'paidArticleBodies/x'), { status: 'published', active: true, content: 'x' }));
  });
}
test('未登入者只讀得到已發布付費文章的試讀，讀不到草稿', async () => {
  await assertSucceeds(getDoc(doc(guest(), 'articles/pub')));
  await assertFails(getDoc(doc(guest(), 'articles/draft')));
});
