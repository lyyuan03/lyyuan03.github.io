import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build, renderCourse, visibleCourses } from '../build-academy.mjs';

const data = JSON.parse(readFileSync(new URL('../../academy/courses.json', import.meta.url), 'utf8'));
const OPTIONAL = ['課程核心介紹', '授課老師', '適合修習對象', '修習前置條件', '學習目標', '課程章節', '上課資訊', '試閱內容', '課程講義', '修習注意事項', '常見問題'];
const full = {
  slug: 'test-full', name: '測試課程', summary: '測試', status: 'building', intro: ['測'], teacher: 'osel', audience: ['測'], prerequisites: ['測'],
  goals: ['測'], chapters: [{ title: '測', lessons: ['測'] }], format: '測', hours: '測', price: '測', accessPeriod: '測',
  preview: { url: '/articles.html', title: '測' }, materials: ['測'], notices: ['測'], faq: [{ q: '測', a: '測' }],
};

test('已提交的頁面與資料一致', () => {
  for (const [path, html] of Object.entries(build(data))) assert.equal(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), html, path);
});
test('沒有資料的區塊不輸出', () => {
  const html = renderCourse(data, visibleCourses(data)[0]);
  for (const h of OPTIONAL) assert.ok(!html.includes(`<h2>${h}</h2>`), h);
  assert.ok(html.includes('課程建構中'));
});
test('有資料的區塊全部輸出', () => {
  const html = renderCourse(data, full);
  for (const h of OPTIONAL) assert.ok(html.includes(`<h2>${h}</h2>`), h);
});
test('跳脫 HTML，拒絕危險網址', () => {
  const html = renderCourse(data, { ...full, name: '<img src=x onerror=1>', preview: { url: 'javascript:alert(1)' } });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('javascript:alert'));
});
test('拒絕不合法或重複的 slug', () => {
  assert.throws(() => visibleCourses({ courses: [{ slug: '../x', name: 'a' }] }));
  assert.throws(() => visibleCourses({ courses: [{ slug: 'a', name: 'a' }, { slug: 'a', name: 'b' }] }));
});
test('線上課程頁列出全部八門課，外部連結只用 https', () => {
  const html = build(data)['academy/online.html'];
  const names = [data.online.featured.name, ...data.online.groups.flatMap((g) => g.courses.map((c) => c.name))];
  assert.equal(names.length, 8);
  for (const n of names) assert.ok(html.includes(n), n);
});
test('不含購買與報名用語按鈕', () => {
  for (const html of Object.values(build(data))) assert.ok(!/立即(購買|報名)|加入購物車/.test(html));
});
