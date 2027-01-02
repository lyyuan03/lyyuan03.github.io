// 捲動淡入：僅作裝飾。停用 JavaScript 或啟用減少動態時，內容一律直接顯示。
(() => {
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.remove('is-waiting');
    io.unobserve(e.target);
  }), { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('[data-reveal]').forEach((el) => {
    if (el.getBoundingClientRect().top < innerHeight) return;
    el.classList.add('is-waiting');
    io.observe(el);
  });
})();

// 由錨點（含選課導引）進來時，展開對應的課程說明。
(() => {
  const openTarget = () => {
    const el = /^#[a-z]+-\d{2}$/.test(location.hash) && document.getElementById(location.hash.slice(1));
    if (!el || el.tagName !== 'DETAILS') return;
    el.open = true;
    el.parentElement.scrollIntoView(); // 從課名開始看
    el.querySelector('summary')?.focus({ preventScroll: true });
  };
  addEventListener('hashchange', openTarget);
  // 同一個錨點重複點擊不會觸發 hashchange
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (a && a.getAttribute('href') === location.hash) openTarget();
  });
  openTarget();
})();
