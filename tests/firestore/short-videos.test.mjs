import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, updateDoc, collection, query, where, limit, increment, serverTimestamp } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-shorts', firestore: { rules: await readFile('firestore.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'shortVideos/pub'), { status: 'published', articleIds: ['a1'] });
    await setDoc(doc(db, 'shortVideos/draft'), { status: 'draft' });
  });
});
after(async () => env?.cleanup());
// 每種身分只建立一次 Firestore 實例（舊版測試工具重複建立會報錯）。
const cache = new Map();
const once = (key, make) => cache.get(key) || cache.set(key, make().firestore()).get(key);
const guest = () => once('guest', () => env.unauthenticatedContext());
const user = (email, email_verified = true) => once(`${email}-${email_verified}`, () => env.authenticatedContext(`u-${email}-${email_verified}`, { email, email_verified }));

test('訪客只讀得到已發布影片', async () => {
  await assertSucceeds(getDoc(doc(guest(), 'shortVideos/pub')));
  await assertFails(getDoc(doc(guest(), 'shortVideos/draft')));
  await assertFails(getDocs(collection(guest(), 'shortVideos')));
  await assertSucceeds(getDocs(query(collection(guest(), 'shortVideos'), where('status', '==', 'published'), where('articleIds', 'array-contains', 'a1'))));
});
test('只有管理員能寫入', async () => {
  await assertFails(setDoc(doc(guest(), 'shortVideos/x'), { status: 'published' }));
  await assertFails(setDoc(doc(user('someone@gmail.com'), 'shortVideos/x'), { status: 'published' }));
  await assertFails(setDoc(doc(user('lyyuan03@gmail.com', false), 'shortVideos/x'), { status: 'draft' }));
  await assertSucceeds(setDoc(doc(user('lyyuan03@gmail.com'), 'shortVideos/x'), { status: 'draft' }));
});
test('觀看數只能加 1 且限已發布影片', async () => {
  const ref = doc(guest(), 'shortVideoMetrics/pub');
  await assertFails(setDoc(ref, { views: 500, updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(ref, { views: 1, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(ref, { views: increment(1), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { views: increment(50), updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(guest(), 'shortVideoMetrics/draft'), { views: 1, updatedAt: serverTimestamp() }));
});
test('首頁查詢只取指定的已發布影片；取消發布後舊網址立即讀不到', async () => {
  const admin = user('lyyuan03@gmail.com');
  for (let i = 0; i < 6; i++) await setDoc(doc(admin, `shortVideos/home${i}`), { status: 'published', homeFeatured: true });
  const home = query(collection(guest(), 'shortVideos'), where('status', '==', 'published'), where('homeFeatured', '==', true), limit(4));
  assert.equal((await assertSucceeds(getDocs(home))).size, 4);
  await setDoc(doc(admin, 'shortVideos/home0'), { status: 'draft' });
  await assertFails(getDoc(doc(guest(), 'shortVideos/home0')));
  await assertFails(getDoc(doc(guest(), 'shortVideos/never-existed')));
});
test('成效資料只有管理員能讀寫', async () => {
  await assertSucceeds(setDoc(doc(user('lyyuan03@gmail.com'), 'shortVideoStats/pub'), { views: 1 }));
  await assertSucceeds(getDocs(collection(user('lyyuan03@gmail.com'), 'shortVideoStats')));
  await assertFails(getDoc(doc(guest(), 'shortVideoStats/pub')));
  await assertFails(getDoc(doc(user('someone@gmail.com'), 'shortVideoStats/pub')));
  await assertFails(setDoc(doc(user('someone@gmail.com'), 'shortVideoStats/pub'), { views: 9 }));
});
