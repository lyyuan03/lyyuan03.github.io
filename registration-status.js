/* 報名入口到期自動改為「報名已截止」。
   用法：在連結加上 data-registration-closes="2027-01-29T23:59:59+08:00"。
   只改入口顯示；實際收件與否仍由報名系統判斷。 */
(() => {
  "use strict";
  document.querySelectorAll("a[data-registration-closes]").forEach((link) => {
    const closes = Date.parse(link.dataset.registrationCloses);
    if (Number.isNaN(closes) || Date.now() <= closes) return;
    link.removeAttribute("href");
    link.dataset.registrationState = "closed";
    link.setAttribute("aria-disabled", "true");
    link.removeAttribute("aria-label");
    link.textContent = "報名已截止";
    const meta = link.closest(".announcement-item")?.querySelector(".announcement-meta");
    if (meta) meta.textContent = meta.textContent.replace("現正開放報名", "報名已截止");
  });
})();
