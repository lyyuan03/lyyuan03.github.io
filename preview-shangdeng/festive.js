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
  /* 霧湖放燈：七盞立體蓮花燈浮在湖面（位置與大小依透視，純裝飾） */
  function garland() {
    var lake = document.getElementById('sdLake');
    if (!lake || lake.querySelector('.sd-lamps')) return;
    var g = document.createElement('div');
    g.className = 'sd-lamps'; g.setAttribute('aria-hidden', 'true');
    for (var i = 1; i <= 7; i++) g.insertAdjacentHTML('beforeend', '<span class="sd-lamp l' + i + '"><img src="dream/lamp-' + i + '.webp" width="480" height="400" alt="" decoding="async"><img class="rf" src="dream/lamp-' + i + '.webp" width="480" height="400" alt="" decoding="async"></span>');
    lake.insertBefore(g, lake.firstChild);
    lake.insertAdjacentHTML('afterbegin', '<div class="sd-scene" aria-hidden="true"></div>');
    lake.insertAdjacentHTML('beforeend', '<div class="sd-mist" aria-hidden="true"><i></i><i></i></div><canvas class="sd-motes" aria-hidden="true"></canvas>');
    motion(lake);
  }
  /* 景深與飄光：只在湖面可見時執行；「減少動態效果」時不啟動 */
  function motion(lake) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var cv = lake.querySelector('.sd-motes'), c = cv.getContext('2d'), on = false, w = 0, h = 0, m = [], px = 0, tx = 0, last = 0;
    function size() { w = cv.width = Math.round(lake.clientWidth / 2); h = cv.height = Math.round(lake.clientHeight / 2); }
    function mote(p, any) { p.x = Math.random() * w; p.y = any ? h * (.3 + Math.random() * .6) : h * (.55 + Math.random() * .35); p.r = .5 + Math.random() * 1.7; p.v = .08 + Math.random() * .2; p.s = Math.random() * 6.3; p.life = any ? Math.random() : 0; return p; }
    size(); for (var i = 0; i < (innerWidth < 741 ? 26 : 54); i++) m.push(mote({}, true));
    addEventListener('resize', size, { passive: true });
    if (matchMedia('(hover:hover) and (pointer:fine)').matches) lake.addEventListener('pointermove', function (e) { tx = e.clientX / innerWidth - .5; }, { passive: true });
    function frame(t) {
      if (!on) return; requestAnimationFrame(frame);
      if (t - last < 30) return; last = t;
      px += (tx - px) * .05;
      lake.style.setProperty('--px', px.toFixed(4));
      lake.style.setProperty('--py', Math.max(-1, Math.min(1, -lake.getBoundingClientRect().top / innerHeight)).toFixed(4));
      c.clearRect(0, 0, w, h);
      m.forEach(function (p) {
        p.life += .0035; p.y -= p.v; p.x += Math.sin(t / 1900 + p.s) * .16;
        if (p.life > 1) mote(p);
        var a = Math.sin(Math.PI * p.life) * (.5 + .3 * Math.sin(t / 430 + p.s)), R = p.r * 5, g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
        g.addColorStop(0, 'rgba(255,238,196,' + a + ')'); g.addColorStop(.25, 'rgba(226,186,112,' + a * .5 + ')'); g.addColorStop(1, 'rgba(201,160,99,0)');
        c.fillStyle = g; c.fillRect(p.x - R, p.y - R, R * 2, R * 2);
      });
    }
    new IntersectionObserver(function (es) { var v = es[0].isIntersecting; if (v && !on) { on = true; requestAnimationFrame(frame); } else on = v; }).observe(lake);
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
      fig('sd-a', 'img/lighting-lamp.webp', 1100, 941, '法師於法儀中點燃供燈', '', '') + fig('sd-b', 'img/entrance.webp', 1000, 750, '靈元院門面與新春花藝', '', '') + '</section>', 'div');
    /* B. 登記人資料之後：法儀現場，與欄位左右切齊 */
    var name = document.getElementById('name'), first = name && name.closest('.panel');
    put(first, 'after', fig('sd-line', 'img/ceremony.webp', 1390, 941, '法師持香主持法儀', '', ''));
    /* C. 選擇燈別：紅燈籠與梅枝 */
    put(document.querySelector('#lanterns .sectionline'), 'after', fig('yd-ph--band', 'img/lantern-plum.webp', 1300, 975, '新春紅燈籠與梅花', '', ''));
    /* D. 建院隨喜功德：金燭與供花 */
    put(document.querySelector('#donationSection > h3'), 'after', fig('yd-ph--band', 'img/candle-flowers.webp', 1300, 975, '供桌上的金色蠟燭與供花', '', ''));
    /* E. 明細之前：梅花特寫 */
    var review = document.getElementById('review');
    put(review, 'before', fig('yd-ph--wide', 'img/plum.webp', 1536, 1024, '梅花特寫', '', ''));
    /* F. 匯款確認之前：道場新春布置 */
    put(review, 'after', fig('sd-room', 'img/spring-room.webp', 1300, 975, '靈元院道場新春布置', '', ''));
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
