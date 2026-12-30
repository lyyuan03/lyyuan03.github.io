const SIMPLE_GATE_SELECTOR = ".article-paid-gate";
const RESTORED_GATE_SELECTOR = "[data-paid-gate-restored]";

// 後台價格尚未載入時的預設值，須與後台「方案與付款設定」一致；
// 載入後由 sponsor-checkout-v3.js 依後台發布的價格同步更新。
const PLAN_PRICES = Object.freeze({
  1: { promo: 150, regular: 180 },
  3: { promo: 400, regular: 500 }
});

// 新加入者的閱讀範圍：開通日前 30 天起發表的贊助文章。僅供付款前提示，不參與權限判斷。
const JOIN_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
const LAST_DAY_MS = 24 * 60 * 60 * 1000;

function taipeiTime(ms, options) {
  return new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", ...options }).format(new Date(ms));
}

function gateWindow(gate, now = Date.now()) {
  const publishedAt = Number(gate?.dataset?.paidPublishedAt || 0);
  if (!publishedAt) return null;
  const closesAt = publishedAt + JOIN_LOOKBACK_MS;
  const published = taipeiTime(publishedAt, { year: "numeric", month: "2-digit", day: "2-digit" });
  if (closesAt < now) return { readable: false, published };
  const closing = closesAt - now < LAST_DAY_MS
    ? taipeiTime(closesAt, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
    : "";
  return { readable: true, published, closing };
}

function gateReadableArticles(gate) {
  try {
    const list = JSON.parse(gate.dataset.paidReadable || "[]");
    return Array.isArray(list) ? list.filter((item) => item?.id && item?.title) : [];
  } catch {
    return [];
  }
}

function insertGatePreview(section, gate) {
  let questions = [];
  try { questions = JSON.parse(gate.dataset.paidPreview || "[]"); } catch { return; }
  if (!Array.isArray(questions) || !questions.length) return;
  const box = document.createElement("div");
  box.className = "paid-next";
  const heading = document.createElement("h3");
  heading.textContent = "接下來，這篇文章還會談到……";
  const list = document.createElement("ul");
  list.append(...questions.map((question) => {
    const item = document.createElement("li");
    item.textContent = String(question);
    return item;
  }));
  box.append(heading, list);
  section.prepend(box);
}

function gateIntroMarkup(range) {
  if (!range) return `<h3>解鎖全文</h3>
        <p>本篇前段開放試閱。加入贊助專屬文章閱讀方案後，可閱讀開通日前 30 天起發表的贊助專屬文章，直到方案到期為止。</p>`;
  if (range.readable) return `<h3>解鎖全文</h3>
        <p class="paid-window-note" data-paid-window="readable">本篇於 ${range.published} 發表，<strong>今天加入可以讀這篇</strong>。${range.closing ? `請在 ${range.closing} 前完成付款開通，之後新加入就讀不到了。` : ""}</p>
        <p>加入贊助專屬文章閱讀方案後，可閱讀開通日前 30 天起發表的贊助專屬文章，直到方案到期為止。</p>`;
  return `<h3>今天加入讀不到這篇</h3>
        <p class="paid-window-note is-out" data-paid-window="out">本篇於 ${range.published} 發表。新加入者可閱讀開通日前 30 天起發表的贊助專屬文章，<strong>這篇已超出範圍</strong>。</p>
        <p>已經是會員，或到期未滿 7 天，請先登入確認自己的閱讀範圍。</p>
        <div class="paid-readable" data-paid-readable-list hidden><strong>今天加入，可以讀到</strong><ul></ul></div>`;
}

function fillReadableArticles(section, articles) {
  const box = section.querySelector("[data-paid-readable-list]");
  if (!box || !articles.length) return;
  box.querySelector("ul").append(...articles.map((article) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = `/articles.html?id=${encodeURIComponent(article.id)}`;
    link.textContent = article.title;
    item.append(link);
    return item;
  }));
  box.hidden = false;
}

function currentPlanPrices() {
  const live = window.LingYuanSponsorCheckout?.planDisplay?.();
  if (!live) return { promo: true, limit: 200, month1: { price: PLAN_PRICES[1].promo, regular: PLAN_PRICES[1].regular }, month3: { price: PLAN_PRICES[3].promo, regular: PLAN_PRICES[3].regular } };
  return { promo: live.promo, limit: live.promoLimit, month1: { price: live.price1, regular: live.regular1 }, month3: { price: live.price3, regular: live.regular3 } };
}

function regularPriceMarkup(plans, plan) {
  return plans.promo && plan.regular > plan.price ? `<del>原價 ${money(plan.regular)}</del>` : "<del hidden></del>";
}

function installStyles() {
  if (document.getElementById("paid-gate-restore-styles")) return;
  const style = document.createElement("style");
  style.id = "paid-gate-restore-styles";
  style.textContent = `
    [data-paid-gate-restored]{position:relative;margin:28px 0 18px;padding:26px 0 30px;overflow:visible}
    [data-paid-gate-restored] .paid-lock-stage{position:relative}
    [data-paid-gate-restored] .paid-next{margin:0 0 34px;padding:24px 0 0;border-top:1px solid rgba(118,85,45,.35);text-align:left}
    [data-paid-gate-restored] .paid-next h3{margin:0 0 8px;font-size:22px;line-height:1.55;letter-spacing:.02em}
    [data-paid-gate-restored] .paid-next ul{margin:0;padding:0;list-style:none}
    [data-paid-gate-restored] .paid-next li{position:relative;padding:11px 0 11px 22px;border-bottom:1px solid rgba(118,85,45,.18);color:#352a20;font-family:'Noto Serif TC',serif;font-size:18px;line-height:1.75}
    [data-paid-gate-restored] .paid-next li:last-child{border-bottom:0}
    [data-paid-gate-restored] .paid-next li::before{content:"";position:absolute;left:2px;top:1.55em;width:9px;height:1px;background:#A58254}
    [data-paid-gate-restored] .paid-lock-preview{position:absolute;inset:0;overflow:hidden;opacity:.16;filter:blur(3px);pointer-events:none}
    [data-paid-gate-restored] .paid-lock-preview span{display:block;width:88%;height:12px;margin:0 auto 18px;border-radius:999px;background:rgba(89,79,71,.22)}
    [data-paid-gate-restored] .paid-lock-preview span:nth-child(2n){width:74%}
    [data-paid-gate-restored] .paid-lock-preview span:nth-child(3n){width:82%}
    [data-paid-gate-restored] .paid-lock-card{position:relative;z-index:2;width:min(570px,94%);margin:0 auto;padding:28px 26px 24px;text-align:center;background:rgba(248,244,236,.985);border:1px solid rgba(165,130,84,.38);box-shadow:0 16px 38px rgba(42,34,26,.12);color:#3F3024}
    [data-paid-gate-restored] .member-lock-icon{margin-bottom:7px;color:#8B683F;font-size:18px;line-height:1}
    [data-paid-gate-restored] h3{margin:0 0 9px;color:#493724;font-family:'Noto Serif TC',serif;font-size:24px;font-weight:700;letter-spacing:.05em}
    [data-paid-gate-restored] .paid-lock-card>p{margin:0 auto 15px;max-width:470px;color:#665747;font-size:13px;line-height:1.9}
    [data-paid-gate-restored] .paid-lock-card>.paid-window-note{color:#3F3024;font-size:16px;line-height:1.8}
    [data-paid-gate-restored] .paid-window-note strong{color:#4F5228}
    [data-paid-gate-restored] .paid-window-note.is-out strong{color:#7A342D}
    [data-paid-gate-restored] .paid-readable{margin:0 auto 18px;max-width:470px;padding:14px 0 6px;border-top:1px solid rgba(89,79,71,.18);border-bottom:1px solid rgba(89,79,71,.18);text-align:left}
    [data-paid-gate-restored] .paid-readable[hidden]{display:none}
    [data-paid-gate-restored] .paid-readable>strong{font-size:15px;color:#493724}
    [data-paid-gate-restored] .paid-readable ul{margin:4px 0 0;padding:0;list-style:none}
    [data-paid-gate-restored] .paid-readable a{display:block;padding:9px 0;color:#5A4127;font-size:15px;line-height:1.65;text-underline-offset:4px}
    [data-paid-gate-restored] .paid-promo-note{margin:4px auto 12px;padding:7px 10px;max-width:470px;border:1px solid rgba(139,104,63,.24);background:rgba(165,130,84,.08);color:#684C2E;font-size:11px;line-height:1.6}
    [data-paid-gate-restored] .paid-plan-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:0 auto 13px;max-width:470px}
    [data-paid-gate-restored] .paid-plan{position:relative;display:flex;min-height:128px;padding:15px 12px;flex-direction:column;align-items:center;justify-content:center;border:1px solid rgba(125,94,55,.34);background:rgba(255,255,255,.58);color:#493724;cursor:pointer;font-family:'Noto Sans TC',sans-serif;transition:transform .18s ease,border-color .18s ease,background .18s ease}
    [data-paid-gate-restored] .paid-plan:hover{transform:translateY(-2px);border-color:rgba(125,94,55,.62);background:#fff}
    [data-paid-gate-restored] .paid-plan.is-featured{border-color:rgba(139,104,63,.52);box-shadow:inset 0 0 0 1px rgba(165,130,84,.14)}
    [data-paid-gate-restored] .paid-plan-badge{position:absolute;right:8px;top:8px;padding:2px 6px;background:#80623D;color:#fff;font-size:9px;letter-spacing:.08em}
    [data-paid-gate-restored] .paid-plan-term{font-size:12px;letter-spacing:.08em;color:#725D48}
    [data-paid-gate-restored] .paid-plan-price{margin:5px 0 1px;font-family:'Noto Serif TC',serif;font-size:24px;font-weight:700;color:#4E3821}
    [data-paid-gate-restored] .paid-plan del{font-size:10px;color:#9A8A78}
    [data-paid-gate-restored] .paid-plan small{margin-top:6px;color:#725D48;font-size:10px;line-height:1.5}
    [data-paid-gate-restored] .paid-value-note{margin:11px auto 0;max-width:470px;color:#765C40;font-size:11px;line-height:1.75}
    [data-paid-gate-restored] .paid-member-return{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:16px;padding-top:15px;border-top:1px solid rgba(89,79,71,.15);font-size:12px;color:#665747}
    [data-paid-gate-restored] .paid-inquiry-primary{min-height:38px;padding:8px 14px;border:1px solid rgba(125,94,55,.48);background:rgba(139,104,63,.12);color:#5A4127;font-family:'Noto Sans TC',sans-serif;font-size:12px;font-weight:600;cursor:pointer}
    [data-paid-gate-restored] .paid-inquiry-primary:hover{background:rgba(139,104,63,.2)}
    [data-paid-gate-restored] .paid-help-link{display:inline-block;margin-top:12px;color:#7A5A36;font-size:11px;text-decoration:underline;text-underline-offset:3px}
    [data-paid-gate-restored] .paid-login-note{display:block;margin-top:9px;color:#786B5E;font-size:10px;line-height:1.7}
    @media(max-width:560px){
      [data-paid-gate-restored] .paid-lock-card{width:94%;padding:22px 16px}
      [data-paid-gate-restored] h3{font-size:22px}
      [data-paid-gate-restored] .paid-plan-grid{grid-template-columns:1fr}
      [data-paid-gate-restored] .paid-plan{min-height:108px}
    }
  `;
  document.head.appendChild(style);
}

function money(value) {
  return `NT$${Number(value).toLocaleString("zh-TW")}`;
}

function isSponsorGate(node) {
  if (!(node instanceof Element)) return false;
  if (!node.matches(SIMPLE_GATE_SELECTOR)) return false;
  return (node.textContent || "").includes("贊助專屬文章");
}

function restoredGateMarkup(range) {
  const plans = currentPlanPrices();
  const month1 = plans.month1;
  const month3 = plans.month3;
  return `
    <section class="member-lock-zone paid-lock-zone" data-paid-gate-restored aria-label="解鎖贊助專屬全文">
      <div class="paid-lock-stage">
      <div class="paid-lock-preview" aria-hidden="true">
        <span></span><span></span><span></span><span></span><span></span><span></span>
      </div>
      <div class="member-lock-card paid-lock-card sponsor-join-card">
        <div class="member-lock-icon" aria-hidden="true">◇</div>
        ${gateIntroMarkup(range)}
        <div class="paid-promo-note">${plans.promo ? `前 ${plans.limit} 名優惠方案` : "目前適用一般方案價格"}</div>
        <div class="paid-plan-grid" role="group" aria-label="選擇閱讀方案">
          <button type="button" class="paid-plan" data-sponsor-plan="1">
            <span class="paid-plan-term">1 個月（30 天）</span>
            <strong class="paid-plan-price">${money(month1.price)}</strong>
            ${regularPriceMarkup(plans, month1)}
            <small>含開通日前 30 天起的文章</small>
          </button>
          <button type="button" class="paid-plan is-featured" data-sponsor-plan="3">
            <span class="paid-plan-badge">推薦</span>
            <span class="paid-plan-term">3 個月（90 天）</span>
            <strong class="paid-plan-price">${money(month3.price)}</strong>
            ${regularPriceMarkup(plans, month3)}
            <small>含開通日前 30 天起的文章</small>
          </button>
        </div>
        <div class="paid-value-note">點選方案後登入 Gmail，系統會帶你前往綠界安全付款；付款成功後自動開通閱讀資格。</div>
        <div class="paid-value-note">到期後 7 天內再次加入，沿用原本的閱讀範圍；超過 7 天重新加入，則從重新加入當天起算，可讀往前 30 天內發表的文章。</div>
        <div class="paid-member-return">
          <span>已經有閱讀資格？</span>
          <button class="paid-inquiry-primary" type="button" data-paid-member-login>會員登入／重新確認資格</button>
        </div>
        <a class="paid-help-link" href="https://t.me/lyyuan" target="_blank" rel="noopener noreferrer">付款完成仍未解鎖｜聯繫行政團隊</a>
        <small class="paid-login-note">請使用付款時登入的 Gmail 閱讀全文。</small>
      </div>
      </div>
    </section>`;
}

function upgradeSimpleGates(root = document) {
  const gates = [];
  if (root instanceof Element && isSponsorGate(root)) gates.push(root);
  root.querySelectorAll?.(SIMPLE_GATE_SELECTOR).forEach((gate) => {
    if (isSponsorGate(gate)) gates.push(gate);
  });
  gates.forEach((gate) => {
    if (!gate.isConnected) return;
    const wrapper = document.createElement("div");
    wrapper.innerHTML = restoredGateMarkup(gateWindow(gate)).trim();
    const replacement = wrapper.firstElementChild;
    if (!replacement) return;
    fillReadableArticles(replacement, gateReadableArticles(gate));
    insertGatePreview(replacement, gate);
    gate.replaceWith(replacement);
  });
  return gates.length;
}

async function handleMemberLogin(button) {
  const checkout = window.LingYuanSponsorCheckout;
  const state = checkout?.getState?.();
  const signedInEmail = state?.user?.email || state?.member?.email || "";
  if (signedInEmail) {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "正在重新確認閱讀資格…";
    try {
      await checkout?.refresh?.();
    } catch (error) {
      console.warn("重新確認贊助會員資格失敗。", error);
    } finally {
      location.reload();
      button.disabled = false;
      button.textContent = originalText;
    }
    return;
  }
  const loginButton = document.getElementById("member-login-button");
  if (loginButton) {
    loginButton.click();
    return;
  }
  location.href = "/member-dashboard.html";
}

installStyles();
upgradeSimpleGates();

const articleRoot = document.getElementById("article-root") || document.documentElement;
const observer = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (!(node instanceof Element)) continue;
      if (upgradeSimpleGates(node)) return;
    }
  }
  upgradeSimpleGates();
});
observer.observe(articleRoot, { childList: true, subtree: true });

document.addEventListener("click", (event) => {
  const button = event.target.closest(`${RESTORED_GATE_SELECTOR} [data-paid-member-login]`);
  if (!button) return;
  event.preventDefault();
  handleMemberLogin(button);
}, true);

window.addEventListener("pageshow", () => upgradeSimpleGates());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") upgradeSimpleGates();
});
