/* 上燈報名頁・過年氛圍：極小輔助腳本
   1. 依贊助項目名稱替卡片標記圖示種類（供 festive.css 換圖示）
   2. 在報名區上方放一排裝飾用的燈串（純裝飾，aria-hidden），其上方放「道場實景」真實照片畫廊
   3. 成功彈窗關閉時移除成功樣式
   只觀察 #sponsorChoices 的直接子節點新增，且只寫入屬性，不會觸發自己；無計時器、無輪詢。 */
(function () {
  'use strict';
  var MAP = [['景觀', 'landscape'], ['園藝', 'landscape'], ['供具', 'ritual'], ['神像', 'ritual'], ['硬體', 'hardware'], ['設備', 'hardware']];
  function kindOf(text) {
    for (var i = 0; i < MAP.length; i++) if (text.indexOf(MAP[i][0]) > -1) return MAP[i][1];
    return 'flame';
  }
  function decorate(box) {
    var cards = box.querySelectorAll('.sponsor-card');
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-yd-icon')) continue;
      var t = cards[i].querySelector('.lamp-name strong');
      cards[i].setAttribute('data-yd-icon', kindOf(t ? t.textContent : ''));
    }
  }
  /* 新春廳堂：高掛紅燈籠、梅枝，供桌上七盞蓮花燈一字排開（純裝飾） */
  function garland() {
    var hall = document.getElementById('sdHall');
    if (!hall || hall.querySelector('.sd-scene')) return;
    var img = function (cls, src, w, h) { return '<img class="' + cls + '" src="dream/' + src + '.webp" width="' + w + '" height="' + h + '" alt="" decoding="async">'; }, lamps = '';
    for (var i = 1; i <= 7; i++) lamps += '<span class="sd-lamp" style="--i:' + i + '">' + img('', 'lamp-' + i, 480, 400) + '</span>';
    hall.insertAdjacentHTML('afterbegin', '<div class="sd-scene" aria-hidden="true">' + img('sd-lantern n1', 'lantern', 360, 697) + img('sd-lantern n2', 'lantern', 360, 697) + img('sd-lantern n3', 'lantern', 360, 697) + img('sd-plum', 'plum-branch', 1000, 591) + '<div class="sd-altar"></div><div class="sd-lamps">' + lamps + '</div></div>');
    hall.insertAdjacentHTML('beforeend', '<canvas class="sd-motes" aria-hidden="true"></canvas>');
    motion(hall);
  }
  /* 金粉上揚、梅瓣飄落：只在畫面內執行；「減少動態效果」時不啟動 */
  function motion(hall) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var cv = hall.querySelector('.sd-motes'), c = cv.getContext('2d'), on = false, w = 0, h = 0, m = [], f = [], px = 0, tx = 0, last = 0, small = innerWidth < 741;
    function size() { w = cv.width = Math.round(hall.clientWidth / 1.5); h = cv.height = Math.round(hall.clientHeight / 1.5); }
    function mote(p, any) { p.x = Math.random() * w; p.y = h * (.1 + Math.random() * .5); p.r = .6 + Math.random() * 1.6; p.v = .06 + Math.random() * .16; p.s = Math.random() * 6.3; p.life = any ? Math.random() : 0; return p; }
    function petal(p, any) { p.x = w * (.35 + Math.random() * .7); p.y = any ? Math.random() * h * .6 : h * (Math.random() * .2); p.r = 3 + Math.random() * 3.4; p.v = .35 + Math.random() * .4; p.s = Math.random() * 6.3; p.c = Math.random() < .5 ? '201,84,74' : '224,142,128'; return p; }
    size(); for (var i = 0; i < (small ? 18 : 40); i++) m.push(mote({}, true)); for (i = 0; i < (small ? 7 : 14); i++) f.push(petal({}, true));
    addEventListener('resize', size, { passive: true });
    if (matchMedia('(hover:hover) and (pointer:fine)').matches) hall.addEventListener('pointermove', function (e) { tx = e.clientX / innerWidth - .5; }, { passive: true });
    function frame(t) {
      if (!on) return; requestAnimationFrame(frame);
      if (t - last < 30) return; last = t;
      px += (tx - px) * .05; hall.style.setProperty('--px', px.toFixed(4));
      c.clearRect(0, 0, w, h);
      m.forEach(function (p) {
        p.life += .0035; p.y -= p.v; p.x += Math.sin(t / 1900 + p.s) * .14; if (p.life > 1) mote(p);
        var a = Math.sin(Math.PI * p.life) * (.5 + .3 * Math.sin(t / 430 + p.s)), R = p.r * 4.5, g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
        g.addColorStop(0, 'rgba(255,238,196,' + a + ')'); g.addColorStop(.25, 'rgba(236,198,122,' + a * .5 + ')'); g.addColorStop(1, 'rgba(214,170,99,0)');
        c.fillStyle = g; c.fillRect(p.x - R, p.y - R, R * 2, R * 2);
      });
      f.forEach(function (p) {
        p.y += p.v; p.x += Math.sin(t / 1300 + p.s) * .5 - .22; if (p.y > h * .64) petal(p);
        var a = Math.min(1, (h * .64 - p.y) / (h * .1)) * .85;
        c.save(); c.translate(p.x, p.y); c.rotate(t / 1700 + p.s); c.scale(1, .45 + .4 * Math.abs(Math.sin(t / 900 + p.s)));
        c.fillStyle = 'rgba(' + p.c + ',' + a + ')'; c.beginPath(); c.moveTo(0, p.r); c.bezierCurveTo(p.r * 1.3, p.r * .2, p.r * .8, -p.r, 0, -p.r * .75); c.bezierCurveTo(-p.r * .8, -p.r, -p.r * 1.3, p.r * .2, 0, p.r); c.fill(); c.restore();
      });
    }
    new IntersectionObserver(function (es) { var v = es[0].isIntersecting; if (v && !on) { on = true; requestAnimationFrame(frame); } else on = v; }).observe(hall);
  }
  /* 照片分散在報名流程各處，各自配合所在區塊的文案 */
  function fig(cls, src, w, h, alt, title, text) {
    return '<figure class="yd-ph ' + cls + '"><img src="' + src + '" width="' + w + '" height="' + h + '" alt="' + alt + '" loading="lazy" decoding="async"><figcaption><strong>' + title + '</strong><span>' + text + '</span></figcaption></figure>';
  }
  function put(el, where, html, tag) {
    if (!el || !el.parentNode) return;
    var n = document.createElement(tag || 'div'); n.innerHTML = html;
    var node = n.firstChild;
    if (where === 'before') el.parentNode.insertBefore(node, el);
    else el.parentNode.insertBefore(node, el.nextSibling);
  }
  function photos() {
    if (document.querySelector('.yd-ph')) return;
    var h2 = document.querySelector('h2[data-cfg="page.formTitle"]');
    var head = h2 && h2.closest('.heading');
    /* A. 報名表開頭：春滿福（直幅，維持原比例，旁邊配文字） */
    put(head || document.querySelector('section.panel.reveal'), 'before',
      '<section class="yd-feature" aria-label="點亮心燈"><div class="yd-feature__txt"><h2>點亮心燈</h2><p>新春伊始，金光遍照，道場點起新年第一盞光明。</p><p>邀請您以一盞燈祈福迎新，為自己與家人點亮平安、接引新年吉祥。</p></div>' +
      fig('sd-a sd-real', 'img/lighting-lamp.webp', 1100, 941, '法師於法儀中點燃供燈', '靈元院歷年實景拍攝', '目前閉院期間，暫不對外開放參訪') + '</section>', 'div');
    /* B. 登記人資料之後：法儀現場，與欄位左右切齊 */
    var name = document.getElementById('name'), first = name && name.closest('.panel');
    put(first, 'after', fig('sd-line sd-real', 'img/ceremony.webp', 1390, 941, '法師持香主持法儀', '靈元院歷年實景拍攝', '目前閉院期間，暫不對外開放參訪'));
    /* C. 選擇燈別：靈元院門面與花藝（在欄位內，不加框）；02 與 03 之間穿插金燭與供花 */
    put(document.querySelector('#lanterns .sectionline'), 'after', fig('yd-ph--band sd-real', 'img/entrance.webp', 1000, 750, '靈元院門面與新春花藝', '靈元院歷年實景拍攝', '目前閉院期間，暫不對外開放參訪'));
    put(document.getElementById('lanterns'), 'after', fig('sd-line', 'img/candle-flowers.webp', 1300, 975, '供桌上的金色蠟燭與供花', '', ''));
    /* D. 建院隨喜功德：建院工程現場 */
    put(document.querySelector('#donationSection > h3'), 'after', fig('yd-ph--band sd-real', '/assets/photos/09-site-crane.webp', 1200, 754, '靈元院建院工程，模板與吊裝施工現場', '靈元院建院工程實景拍攝', '目前閉院期間，暫不對外開放參訪'));
    /* E. 明細之前：梅花特寫 */
    var review = document.getElementById('review');
    put(review, 'before', fig('yd-ph--wide', 'img/plum.webp', 1536, 1024, '梅花特寫', '', ''));
    /* F. 匯款確認之前：道場新春布置 */
    put(review, 'after', fig('sd-room sd-real', 'img/spring-room.webp', 1300, 975, '靈元院道場新春布置', '靈元院歷年實景拍攝', '目前閉院期間，暫不對外開放參訪'));
  }
  /* 燈別按鈕配色（同功德項目表：紅、金、藍、綠）：依燈名標記，不受後台排序影響 */
  var TONES = [['無極老母', 'red'], ['瑤池金母', 'gold'], ['觀音', 'blue'], ['太歲', 'green']];
  function toneTabs() {
    document.querySelectorAll('#lampFamilies [data-yd-tab]').forEach(function (b) {
      TONES.forEach(function (t) { if (b.textContent.indexOf(t[0]) < 0) return; b.setAttribute('data-tone', t[1]); var f = document.getElementById(b.getAttribute('aria-controls')); if (f) f.setAttribute('data-tone', t[1]); });
    });
  }
  /* 每個區塊邊角停一盞燈 */
  function perch() {
    [['#name', '7'], ['#lanterns', '3'], ['#donationSection', '4'], ['#review', '1'], ['#last5', '5']].forEach(function (x) {
      var el = document.querySelector(x[0]), p = el && el.closest('.panel');
      if (p && !p.querySelector('.sd-perch')) p.insertAdjacentHTML('beforeend', '<img class="sd-perch" src="dream/lamp-' + x[1] + '.webp" width="480" height="400" alt="" aria-hidden="true" loading="lazy" decoding="async">');
    });
  }
  function init() {
    perch();
    document.addEventListener('lyyuan-config', toneTabs); toneTabs();
    garland();
    photos();
    var box = document.getElementById('sponsorChoices');
    if (box) {
      decorate(box);
      if ('MutationObserver' in window) new MutationObserver(function () { decorate(box); }).observe(box, { childList: true });
    }
    var res = document.getElementById('result');
    if (res) res.addEventListener('close', function () { res.classList.remove('yd-ok'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
