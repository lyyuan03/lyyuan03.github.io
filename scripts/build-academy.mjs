#!/usr/bin/env node
// 修習學院頁面產生器：academy/courses.json（資料）＋本檔（版型）→ academy/*.html
// 用法：node scripts/build-academy.mjs          產生頁面
//       node scripts/build-academy.mjs --check  只比對，不一致就以非 0 結束
// 導覽列取自 courses/index.html、頁尾取自 partials/site-footer.html，不另寫一份。
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 8);

export const STATUS = { building: '課程建構中' };
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (v) => Array.isArray(v) ? v.length > 0 : Boolean(v && String(v).trim());
const safeUrl = (u) => /^\/(?!\/)/.test(u || '') || /^https:\/\//.test(u || '') ? u : '';
const paras = (v) => [].concat(v).filter(has).map((t) => `<p>${esc(t)}</p>`).join('\n');
const list = (v) => `<ul>${v.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
const status = (c) => `<span class="ac-status">${esc(STATUS[c.status] || STATUS.building)}</span>`;
const href = (c) => `/academy/${c.slug}.html`;
const img = (i, extra = '') => `<img src="${esc(i.src)}" alt="${esc(i.alt)}" width="${Number(i.width) || 1600}" height="${Number(i.height) || 1066}"${i.position ? ` style="object-position:${esc(i.position)}"` : ''} ${extra}>`;

export function visibleCourses(data) {
  const out = data.courses.filter((c) => c.visible !== false).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const seen = new Set();
  for (const c of out) {
    if (!SLUG.test(c.slug || '') || c.slug === 'index' || c.slug === 'online' || seen.has(c.slug)) throw new Error(`課程 slug 不合法或重複：${c.slug}`);
    if (!has(c.name)) throw new Error(`課程缺少名稱：${c.slug}`);
    seen.add(c.slug);
  }
  return out;
}

function chrome() {
  const nav = read('courses/index.html').match(/<nav class="global-site-nav"[\s\S]*?<\/nav>/)?.[0];
  if (!nav) throw new Error('找不到 courses/index.html 的全站導覽列');
  const clean = nav.replace(/ is-active/g, '').replace(/ aria-current="page"/g, '');
  const footer = read('partials/site-footer.html').trim();
  return {
    nav: clean,
    footer,
    footerCss: `<link rel="stylesheet" href="/site-footer.css?v=${hash(Buffer.concat([readFileSync(new URL('site-footer.css', root)), Buffer.from(footer)]))}">`,
    rhythmCss: `<link rel="stylesheet" href="/course-rhythm.css?v=${hash(read('course-rhythm.css'))}">`,
    token: hash(read('academy/academy.css') + read('academy/academy.js')),
  };
}

const SITE = 'https://lyyuan.tw';
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

// index 預設 false：建構中的課程與學院首頁維持 noindex，只有明確開放的頁面可收錄。
function page({ title, description, path, body, ui, index = false, social = {}, schema }) {
  const image = social.image;
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${index ? 'index,follow,max-image-preview:large' : 'noindex'}">
<meta name="theme-color" content="#080d07">
<link rel="canonical" href="https://lyyuan.tw${path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="靈元院">
<meta property="og:locale" content="zh_TW">
<meta property="og:title" content="${esc(social.title || title)}">
<meta property="og:description" content="${esc(social.description || description)}">
<meta property="og:url" content="https://lyyuan.tw${path}">
<meta property="og:image" content="${SITE}${esc(image ? image.src : '/logo.png')}">${image ? `
<meta property="og:image:width" content="${Number(image.width)}">
<meta property="og:image:height" content="${Number(image.height)}">
<meta property="og:image:alt" content="${esc(image.alt)}">
<meta name="twitter:card" content="summary_large_image">` : ''}${schema ? `
${jsonLd(schema)}` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500;600&family=Noto+Sans+TC:wght@300;400;500&family=Noto+Serif+TC:wght@400;500;600&display=swap">
<script src="/analytics-config.js"></script>
<script src="/analytics.js" defer></script>
<link rel="stylesheet" href="/site-navigation.css?v=20261230-academy-1">
<link rel="stylesheet" href="/academy/academy.css?v=${ui.token}">
${ui.footerCss}
${ui.rhythmCss}
</head>
<body class="ac">
<a class="ac-skip" href="#main">跳到主要內容</a>
${ui.nav}
<script type="module" src="/site-auth-nav.js?v=20261115-zodiac-status-2"></script>
<main id="main">
${body}
</main>
${ui.footer}
<script src="/site-navigation.js?v=20261230-academy-1" defer></script>
<script src="/academy/academy.js?v=${ui.token}" defer></script>
</body>
</html>
`;
}

const teacherOf = (c) => {
  if (!c.teacher) return null;
  if (c.teacher === 'osel') {
    const t = JSON.parse(read('partials/course-instructor.config.json'));
    return { name: t.name, image: { src: t.image, alt: t.alt, width: 2560, height: 1440 }, bio: [t.paragraphs[0]] };
  }
  return c.teacher;
};

const teacherBlock = (t, heading) => `<section class="section ac-teacher" data-reveal>
<div class="ac-wrap ac-teacher-grid">
<figure>${img(t.image, 'loading="lazy"')}</figure>
<div><h2>${esc(heading)}</h2><p class="ac-teacher-name">${esc(t.name)}</p>${paras(t.bio)}</div>
</div>
</section>`;

const faqBlock = (faq, heading) => `<section class="section ac-faq" data-reveal>
<div class="ac-wrap ac-split"><h2>${esc(heading)}</h2>
<div>${faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n')}</div></div>
</section>`;

export function renderHome(data, ui = chrome()) {
  const a = data.academy;
  const courses = visibleCourses(data);
  const osel = teacherOf({ teacher: 'osel' });
  const entries = courses.map((c) => `<li class="ac-entry">
<a href="${href(c)}">
<figure>${img(c.cover, 'loading="lazy"')}${c.cover.placeholder ? '<figcaption>暫用圖片</figcaption>' : ''}</figure>
<div class="ac-entry-text"><h3>${esc(c.name)}</h3><p>${esc(c.summary)}</p>${status(c)}<span class="ac-more">閱讀課程介紹</span></div>
</a>
</li>`).join('\n');
  const body = `<header class="ac-hero">
<div class="ac-hero-grid">
<div class="ac-hero-copy">
<h1><span class="ac-house">靈元院<span aria-hidden="true">・</span></span>修習學院</h1>
<p class="ac-en" lang="en">${esc(a.nameEn)}</p>
<div class="ac-intro">${paras(a.intro)}</div>
<a class="ac-button" href="#courses">探索修習課程</a>
${data.online ? '<a class="ac-hero-link" href="/academy/online.html">觀看現有線上課程</a>' : ''}
</div>
<figure class="ac-hero-photo">${img(a.heroImage, 'fetchpriority="high"')}</figure>
</div>
</header>
<section class="section ac-concept" data-reveal>
<div class="ac-wrap ac-concept-grid">
<h2>${esc(a.concept.title)}</h2>
<figure>${img(a.concept.image, 'loading="lazy"')}</figure>
<blockquote><p>${esc(a.concept.quote)}</p><cite>${esc(a.concept.source)}</cite></blockquote>
</div>
</section>
${data.online ? `<section class="section ac-now" aria-labelledby="now-title" data-reveal>
<div class="ac-wrap ac-featured-grid">
<figure class="ac-cover">${img(data.online.entry.image, 'loading="lazy"')}</figure>
<div><h2 id="now-title">線上課程</h2><p>${esc(data.online.entry.text)}</p>
<ul class="ac-inline">${data.online.groups.map((g) => `<li><a href="/academy/online.html#${esc(g.id)}">${esc(g.title)}</a></li>`).join('')}</ul>
<a class="ac-button ac-button-quiet" href="/academy/online.html">${esc(data.online.entry.label)}</a></div>
</div>
</section>` : ''}
<section class="section ac-courses" id="courses" aria-labelledby="courses-title">
<div class="ac-wrap">
<div class="ac-heading"><h2 id="courses-title">課程總覽</h2><p class="section-intro">以下課程名稱與簡介為暫定內容。</p></div>
<ul class="ac-list">
${entries}
</ul>
</div>
</section>
${teacherBlock(osel, '授課老師')}
${has(a.faq) ? faqBlock(a.faq, '常見問題') : ''}
<nav class="ac-colophon" aria-label="靈元院其他入口">
<div class="ac-wrap">
<p>修習學院</p>
<ul>
<li><a href="/courses/">現有課程</a></li>
<li><a href="/articles.html">文選</a></li>
<li><a href="/books.html">宇色靈修著作</a></li>
<li><a href="/membership.html">會員</a></li>
<li><a href="https://t.me/lyyuan" target="_blank" rel="noopener noreferrer">行政聯絡</a></li>
</ul>
</div>
</nav>`;
  return page({ title: '修習學院｜靈元院', description: a.intro[0], path: '/academy/', body, ui });
}

const outLink = (url, label, name) => safeUrl(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${name}：${label}（另開分頁）`)}">${esc(label)} ↗</a>` : '';
const ANCHOR = /^[a-z]+-\d{2}$/;

export function onlineCourses(o) {
  const all = [o.featured, ...o.groups.flatMap((g) => g.courses)];
  const ids = new Set(); const anchors = new Set(o.groups.map((g) => g.id));
  for (const c of all) {
    if (!has(c.name) || ids.has(c.id)) throw new Error(`線上課程缺少名稱或編號重複：${c.id}`);
    if (!ANCHOR.test(c.anchor || '') || anchors.has(c.anchor)) throw new Error(`線上課程錨點不合法或重複：${c.anchor}`);
    if (has(c.closed) && has(c.url)) throw new Error(`暫不開放報名的課程不得填報名網址：${c.id}`);
    ids.add(c.id); anchors.add(c.anchor);
  }
  return all;
}

const infoLine = (c) => `<ul class="ac-inline">${[...c.facts, c.price].filter(has).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
const outline = (c) => has(c.chapters) ? `<h4>課程內容</h4><ol class="ac-outline${c.chapters.every((h) => has(h.nth)) ? ' ac-outline-named' : ''}">${c.chapters.map((h) => `<li>${has(h.nth) ? `<strong>${esc(h.nth)}｜${esc(h.title)}</strong>` : esc(h.title)}${has(h.official) ? `<p class="ac-official">課綱名稱：${esc(h.official)}</p>` : ''}${has(h.lessons) ? `<ul>${h.lessons.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ol>` : '';
// 報名前一定同時顯示綠界品名，七門課共用一張表單，學員要靠品名找課。
const courseDetails = (c) => `<details class="ac-more-info" id="${esc(c.anchor)}"><summary>${esc(c.label)}</summary>
<div>
<p>${esc(c.desc)}</p>
<h4>適合對象</h4><p>${esc(c.who)}</p>
${outline(c)}
${has(c.access) ? `<h4>觀看期限</h4><p>${esc(c.access)}</p>` : ''}
${[].concat(c.note).filter(has).map((t) => `<p class="ac-remark">${esc(t)}</p>`).join('')}
${has(c.formName) ? `<h4>綠界報名品名</h4><p class="ac-form-name">${esc(c.formName)}</p>` : ''}
${has(c.closed) ? `<p class="ac-closed">${esc(c.closed)}</p>` : `<p class="ac-actions">${outLink(c.url, c.linkLabel || '到綠界選課報名', c.name)}</p>`}
</div></details>`;

// 結構化資料只取頁面上看得到的內容；暫不開放報名的課程不標價格與上課方式。
export function onlineSchema(o) {
  const url = `${SITE}/academy/online.html`;
  const org = { '@id': `${SITE}/#organization` };
  const course = (c) => {
    const price = Number(String(c.price || '').replace(/[^\d]/g, ''));
    return {
      '@type': 'Course', '@id': `${url}#${c.anchor}`, url: `${url}#${c.anchor}`, name: c.name, description: c.desc,
      image: SITE + c.cover.src, inLanguage: 'zh-Hant', provider: org,
      ...(has(c.closed) ? {} : { hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'Online', ...(c.duration ? { courseWorkload: c.duration } : {}) } }),
      ...(price && safeUrl(c.url) ? { offers: { '@type': 'Offer', category: 'Paid', price, priceCurrency: 'TWD', url: c.url } } : {}),
    };
  };
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': `${SITE}/#organization`, name: '靈元院', alternateName: 'Ling Yuan Yuan', url: `${SITE}/`, logo: `${SITE}/logo.png`,
      sameAs: ['https://www.youtube.com/@lyyuan03', 'https://www.instagram.com/lyyuan03/', 'https://t.me/lyyuan_channel'] },
    { '@type': 'CollectionPage', '@id': `${url}#webpage`, url, name: o.seo.title, description: o.seo.description, inLanguage: 'zh-Hant', publisher: org,
      breadcrumb: { '@id': `${url}#breadcrumb` }, mainEntity: { '@id': `${url}#course-list` } },
    { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: [['首頁', `${SITE}/`], ['修習學院', `${SITE}/academy/`], [o.title, url]]
      .map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) },
    { '@type': 'ItemList', '@id': `${url}#course-list`, name: o.title, itemListElement: onlineCourses(o).map((c, i) => ({ '@type': 'ListItem', position: i + 1, item: course(c) })) },
    { '@type': 'FAQPage', '@id': `${url}#faq`, mainEntity: o.before.map((b) => ({ '@type': 'Question', name: b.t, acceptedAnswer: { '@type': 'Answer', text: b.d } })) },
  ] };
}

export function renderOnline(data, ui = chrome()) {
  const o = data.online;
  const f = o.featured;
  const byId = new Map(onlineCourses(o).map((c) => [c.id, c]));
  const guide = o.guide.map((g) => `<li><h3>${esc(g.q)}</h3><p>${esc(g.a)}</p><p class="ac-guide-links">${g.links.map(({ id }) => {
    const c = byId.get(id);
    if (!c) throw new Error(`選課導引找不到課程：${id}`);
    return `<a href="#${esc(c.anchor)}">${esc(c.name)}</a>`;
  }).join('')}</p></li>`).join('\n');
  const groups = o.groups.map((g) => `<section class="section ac-path" id="${esc(g.id)}" aria-labelledby="${esc(g.id)}-title">
<div class="ac-wrap">
<div class="ac-heading"><h2 id="${esc(g.id)}-title">${esc(g.title)}</h2><p>${esc(g.lead)}</p></div>
<ul class="ac-cards">${g.courses.map((c) => `<li class="ac-card">
<figure class="ac-cover">${img(c.cover, 'loading="lazy"')}</figure>
<div>${has(c.tag) ? `<p class="ac-tag">${esc(c.tag)}</p>` : ''}<h3>${esc(c.name)}</h3>
<p class="ac-question">${esc(c.question)}</p>
${infoLine(c)}
${courseDetails(c)}</div>
</li>`).join('\n')}</ul>
</div>
</section>`).join('\n');
  const body = `<header class="ac-online-hero">
${img(o.heroImage, 'fetchpriority="high"')}
<div class="ac-wrap">
<nav class="ac-crumb" aria-label="麵包屑"><a href="/">首頁</a>／<a href="/academy/">修習學院</a>／<span aria-current="page">${esc(o.title)}</span></nav>
<h1>${esc(o.title)}</h1>
<p class="ac-lead">${esc(o.lead)}</p>
<div class="ac-intro">${paras(o.intro)}</div>
<p class="ac-actions"><a class="ac-button" href="#guide">我適合哪一門？</a><a href="#courses">瀏覽八門課</a></p>
<ul>${o.groups.map((g) => `<li><a href="#${esc(g.id)}">${esc(g.title)}</a></li>`).join('')}</ul>
</div>
</header>
<section class="section ac-guide" id="guide" aria-labelledby="guide-title">
<div class="ac-wrap"><h2 id="guide-title">我適合哪一門？</h2>
<ul class="ac-rows">${guide}</ul></div>
</section>
<section class="section ac-featured" id="courses" aria-labelledby="featured-title">
<div class="ac-wrap ac-featured-grid">
<figure class="ac-cover">${img(f.cover)}</figure>
<div>
<h2 id="featured-title">${esc(f.name).replace('學靈修的', '學靈修的<br>')}</h2>
<p class="ac-question">${esc(f.question)}</p>
${infoLine(f)}
<p class="ac-actions">${outLink(f.preview, '先看課程介紹片', f.name)}<a href="${esc(safeUrl(f.detail))}">看兩堂課的完整介紹</a></p>
${courseDetails(f)}
</div>
</div>
</section>
${groups}
<section class="section ac-before" aria-labelledby="before-title">
<div class="ac-wrap"><h2 id="before-title">報名和上課</h2><p>${esc(o.note)}</p>
<dl>${o.before.map((b) => `<div><dt>${esc(b.t)}</dt><dd>${esc(b.d)}</dd></div>`).join('')}</dl></div>
</section>
${o.reading ? `<section class="section ac-related ac-reading" aria-labelledby="reading-title">
<div class="ac-wrap ac-split"><div><h2 id="reading-title">${esc(o.reading.title)}</h2><p class="section-intro">${esc(o.reading.lead)}</p></div>
<ul>${o.reading.items.map((r) => `<li><a href="${esc(safeUrl(r.url))}"><span>${esc(r.title)}</span></a></li>`).join('')}</ul></div>
</section>` : ''}
<div class="ac-back"><p>想面對面上課？<a href="/courses/">看實體課程與講座</a></p><a class="ac-button ac-button-quiet" href="/academy/">回到修習學院</a></div>`;
  return page({ title: o.seo.title, description: o.seo.description, path: '/academy/online.html', body, ui, index: true,
    social: { title: o.seo.socialTitle, description: o.seo.socialDescription, image: o.seo.image }, schema: onlineSchema(o) });
}

export function renderCourse(data, course, ui = chrome()) {
  const c = course;
  const sec = (title, html) => `<section class="section ac-block" data-reveal><div class="ac-wrap ac-split"><h2>${title}</h2><div>${html}</div></div></section>`;
  const facts = [['授課方式', c.format], ['課程時數', c.hours], ['課程費用', c.price], ['觀看期限', c.accessPeriod]].filter(([, v]) => has(v));
  const preview = c.preview && safeUrl(c.preview.url);
  const materials = (c.materials || []).filter(has);
  const teacher = teacherOf(c);
  const related = (c.related || visibleCourses(data).map((x) => x.slug))
    .filter((s) => s !== c.slug).map((s) => visibleCourses(data).find((x) => x.slug === s)).filter(Boolean);
  const blocks = [
    has(c.intro) && sec('課程核心介紹', paras(c.intro)),
    teacher && teacherBlock(teacher, '授課老師'),
    has(c.audience) && sec('適合修習對象', list(c.audience)),
    has(c.prerequisites) && sec('修習前置條件', list(c.prerequisites)),
    has(c.goals) && sec('學習目標', list(c.goals)),
    has(c.chapters) && sec('課程章節', `<ol class="ac-chapters">${c.chapters.map((h) => `<li><h3>${esc(h.title)}</h3>${has(h.lessons) ? list(h.lessons) : ''}</li>`).join('')}</ol>`),
    facts.length > 0 && sec('上課資訊', `<dl class="ac-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`),
    preview && sec('試閱內容', `<p><a href="${esc(preview)}">${esc(c.preview.title || '閱讀試閱')}</a></p>`),
    // 講義只列名稱；下載連結須等課程權限完成後由受保護儲存提供，不得放公開網址。
    materials.length > 0 && sec('課程講義', list(materials)),
    has(c.notices) && sec('修習注意事項', list(c.notices)),
    has(c.faq) && faqBlock(c.faq, '常見問題'),
  ].filter(Boolean).join('\n');
  const body = `<header class="ac-course-hero">
<div class="ac-wrap">
<p class="ac-crumb"><a href="/academy/">修習學院</a></p>
<h1>${esc(c.name)}</h1>
<p class="ac-lead">${esc(c.summary)}</p>
<p>${status(c)}</p>
</div>
${c.cover ? `<figure>${img(c.cover, 'fetchpriority="high"')}${c.cover.placeholder ? '<figcaption>暫用圖片</figcaption>' : ''}</figure>` : ''}
</header>
${blocks}
${related.length ? `<section class="section ac-related"><div class="ac-wrap ac-split"><h2>其他課程</h2><ul>${related.map((r) => `<li><a href="${href(r)}"><span>${esc(r.name)}</span>${status(r)}</a></li>`).join('')}</ul></div></section>` : ''}
<div class="ac-back"><a class="ac-button ac-button-quiet" href="/academy/#courses">回到課程總覽</a></div>`;
  return page({ title: `${c.name}｜靈元院・修習學院`, description: c.summary, path: href(c), body, ui });
}

export function build(data) {
  const ui = chrome();
  const pages = { 'academy/index.html': renderHome(data, ui) };
  if (data.online) pages['academy/online.html'] = renderOnline(data, ui);
  for (const c of visibleCourses(data)) pages[`academy/${c.slug}.html`] = renderCourse(data, c, ui);
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const pages = build(JSON.parse(read('academy/courses.json')));
  const bad = [];
  for (const [p, html] of Object.entries(pages)) {
    const url = new URL(p, root);
    if (!existsSync(url) || read(p) !== html) {
      if (check) bad.push(p); else writeFileSync(url, html);
    }
  }
  const stale = readdirSync(new URL('academy/', root)).filter((f) => f.endsWith('.html') && !pages[`academy/${f}`]);
  if (stale.length) console.warn(`下列頁面已無對應課程，請自行確認後移除：${stale.join('、')}`);
  if (bad.length) { console.error(`頁面與資料不一致：${bad.join('、')}`); process.exit(1); }
  console.log(check ? '修習學院頁面檢查通過' : `已產生 ${Object.keys(pages).length} 頁`);
}
