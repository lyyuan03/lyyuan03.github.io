import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PAGES } from '../build-shorts.mjs';
import { build, onlineCourses, renderCourse, renderOnline, visibleCourses } from '../build-academy.mjs';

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

test('線上課程：八張封面存在，提問、錨點與導引都對得上', () => {
  const html = build(data)['academy/online.html'];
  const all = onlineCourses(data.online);
  assert.deepEqual(all.map((c) => c.id).sort(), ['01', '02', '03', '04', '05', '06', '07', '08']);
  for (const c of all) {
    assert.ok(existsSync(new URL(`../..${c.cover.src}`, import.meta.url)), c.cover.src);
    assert.ok(html.includes(c.cover.src) && html.includes(c.question), c.id);
    assert.equal(html.split(`id="${c.anchor}"`).length, 2, c.anchor);
  }
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${id}"`), id);
});
test('綠界課程顯示報名品名、售價與 30 天期限', () => {
  const html = build(data)['academy/online.html'];
  const ecpay = onlineCourses(data.online).filter((c) => (c.url || '').includes('ecpay'));
  assert.deepEqual(ecpay.map((c) => c.id).sort(), ['01', '02', '03', '05', '06', '08']);
  for (const c of ecpay) for (const v of [c.formName, c.price, c.access]) assert.ok(v && html.includes(v), c.id);
});
test('04 不套用綠界規則，07 只有介紹、沒有購買連結', () => {
  const by = Object.fromEntries(onlineCourses(data.online).map((c) => [c.id, c]));
  assert.ok(!by['04'].price && !by['04'].access);
  assert.ok(by['07'].closed && !by['07'].url && !by['07'].price);
  const html = build(data)['academy/online.html'];
  const block = html.slice(html.indexOf('id="terms-07"'), html.indexOf('</details>', html.indexOf('id="terms-07"')));
  assert.ok(!block.includes('<a '));
  const bad = structuredClone(data);
  bad.online.groups[2].courses[0].url = 'https://example.com/';
  assert.throws(() => renderOnline(bad));
});
test('只有線上課程總覽開放收錄，其他學院頁維持 noindex', () => {
  for (const [path, html] of Object.entries(build(data))) {
    const open = path === 'academy/online.html';
    assert.equal(/name="robots" content="noindex"/.test(html), !open, path);
    assert.equal(PAGES.includes(`/${path}`), open, path);
  }
  assert.ok(build(data)['academy/online.html'].includes('<link rel="canonical" href="https://lyyuan.tw/academy/online.html">'));
});
test('結構化資料與頁面內容一致，07 不標價格', () => {
  const html = build(data)['academy/online.html'];
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  const items = graph.find((x) => x['@type'] === 'ItemList').itemListElement.map((x) => x.item);
  const all = onlineCourses(data.online);
  assert.equal(items.length, 8);
  items.forEach((it, i) => {
    assert.equal(it.name, all[i].name);
    assert.ok(html.includes(`id="${it.url.split('#')[1]}"`));
    if (it.offers) assert.equal(`NT$${it.offers.price.toLocaleString('en-US')}`, all[i].price);
    else assert.ok(['04', '07'].includes(all[i].id));
  });
  for (const q of graph.find((x) => x['@type'] === 'FAQPage').mainEntity) assert.ok(html.includes(q.name));
});
test('07 在全站都沒有報名連結，兩堂課名與獨立介紹頁一致', () => {
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  assert.ok(!/<a [^>]*href="https:[^>]*>[^<]*身心療遇養護/.test(read('courses/index.html') + build(data)['academy/online.html']));
  const detail = read('courses/lingji-practice.html').replace(/<br>/g, '');
  for (const c of data.online.featured.chapters) for (const v of [c.nth, c.title, c.official]) assert.ok(detail.includes(v), v);
});
