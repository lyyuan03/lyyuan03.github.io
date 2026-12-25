import { auth, db, storage, provider, isAdminEmail } from "/firebase-config.js";
import { onAuthStateChanged, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDocs, setDoc, deleteDoc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { esc, SLUG_RE, bySort, HOME_LIMIT } from "/shorts/util.mjs";
import { toCsv, parseCsv } from "/shorts/csv.mjs";
import { planImport, hashtagsOf, rate, sortBy, SORTS, METRIC_FIELDS } from "/shorts/import.mjs";

const $ = (id) => document.getElementById(id);
const form = $("form"), F = form.elements;
const WITHDRAWN = "已下架，影片與全文立即無法讀取。分享頁原始碼中的標題、摘要（150 字內）與封面網址，最晚在下次排程部署（約 3 小時，GitHub 可能延後）後移除；需要立即移除時，請到 GitHub Actions 的「Deploy to GitHub Pages」按「Run workflow」。";
const TEXT = ["title", "category", "summary", "originalPost", "transcript", "youtubeUrl", "facebookUrl", "instagramUrl", "videoFile", "primarySource", "coverUrl", "duration", "originalDate", "originalYear", "publishDate", "seoTitle", "seoDescription"];
const DEFAULT_CATEGORIES = [["yuanshen", "元神與啟靈"], ["lingdong", "靈動與靈語"], ["lingji", "靈乩與通靈"], ["practice", "靈修觀念與實務"], ["deities", "神明與民間信仰"], ["spirits", "鬼神與無形世界"], ["karma", "因果與輪迴"], ["fortune", "財富與命運"], ["philosophy", "身心靈與生命哲學"], ["media", "宇色媒體專訪"], ["dojo", "宗教文化與道場紀實"], ["books", "著作與閱讀"]];
let videos = [], cats = [], articles = [], chosen = [], editing = null, stats = {}, pending = null;
const picked = new Set();
const say = (t) => { $("msg").textContent = t; };
const playable = (v) => v.youtubeUrl || v.facebookUrl || v.instagramUrl || v.videoFile;
const MAX_VIDEO = 60 * 1024 * 1024;
const lines = (v) => v.split("\n").map((x) => x.trim()).filter(Boolean);
const words = (v) => String(v).split(/[,，、]/).map((x) => x.trim()).filter(Boolean);

async function load() {
  const [v, c, a, s] = await Promise.all(["shortVideos", "shortVideoCategories", "articles", "shortVideoStats"].map((n) => getDocs(collection(db, n))));
  stats = Object.fromEntries(s.docs.map((d) => [d.id, d.data()]));
  videos = v.docs.map((d) => ({ ...d.data(), slug: d.id })).sort(bySort);
  cats = c.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => (x.order || 0) - (y.order || 0));
  articles = a.docs.filter((d) => !d.id.startsWith("__") && d.data().status === "published" && d.data().title)
    .map((d) => ({ id: d.id, title: d.data().title, paid: d.data().accessType === "paid" }));
  $("article-list").innerHTML = articles.map((x) => `<option value="${esc(x.title)}">`).join("");
  const options = cats.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
  const keep = [F.category.value, $("filter").value];
  F.category.innerHTML = `<option value="">未分類</option>${options}`; $("filter").innerHTML = `<option value="">全部分類</option>${options}`;
  [F.category.value, $("filter").value] = keep;
  $("cats").innerHTML = cats.map((x) => `<button type="button" data-cat="${esc(x.id)}">${x.order ?? ""} ${esc(x.name)}${x.active === false ? "（停用）" : ""}</button>`).join("");
  list();
}
function shownVideos() {
  const q = $("search").value.trim(), c = $("filter").value, st = $("status-filter").value;
  const found = videos.filter((v) => (!q || v.title.includes(q) || (v.originalPost || "").includes(q)) && (!c || v.category === c) && (!st || v.status === st));
  return sortBy(found, stats, $("sort").value);
}
const percent = (n) => (n === null ? "未取得" : `${n.toFixed(2)}%`);
function list() {
  const rows = shownVideos();
  $("count").textContent = `顯示 ${rows.length}／${videos.length} 支，已勾選 ${picked.size} 支`;
  $("list").innerHTML = rows.map((v) => {
    const s = stats[v.slug] || {};
    return `<div class="row"><input type="checkbox" data-pick="${esc(v.slug)}" aria-label="勾選"${picked.has(v.slug) ? " checked" : ""}><button type="button" data-slug="${esc(v.slug)}">${esc(v.title)}<br><small>${v.status === "published" ? "已發布" : "草稿"}${v.homeFeatured ? "｜首頁" : ""}${v.featured ? "｜精選" : ""}｜觀看 ${esc(s.views ?? "未取得")}｜分享率 ${percent(rate(s.shares, s.views))}｜收藏率 ${percent(rate(s.saves, s.views))}</small></button></div>`;
  }).join("") || "<p>目前沒有影片。</p>";
}
function chips() { $("article-chosen").innerHTML = chosen.map((a, i) => `<button type="button" data-remove="${i}">${esc(a.title)} ×</button>`).join(""); }
function edit(v) {
  editing = v; form.reset();
  for (const k of TEXT) if (v?.[k] !== undefined) F[k].value = v[k];
  F.slug.value = v?.slug || ""; F.slug.readOnly = Boolean(v);
  F.keywords.value = (v?.keywords || []).join("，");
  F.courseLinks.value = (v?.courseLinks || []).join("\n"); F.bookLinks.value = (v?.bookLinks || []).join("\n");
  F.sortOrder.value = v?.sortOrder ?? ""; F.coverPosition.value = v?.coverPosition ?? 50;
  F.originalPost.value = v?.originalPost || "";
  F.valueScore.value = v?.valueScore ?? ""; F.transcriptAuto.checked = !!v?.transcriptAuto;
  for (const k of METRIC_FIELDS) F[`stat-${k}`].value = stats[v?.slug]?.[k] ?? "";
  F.homeFeatured.checked = !!v?.homeFeatured; F.featured.checked = !!v?.featured;
  chosen = [...(v?.relatedArticles || [])]; chips(); $("cover-preview").src = v?.coverUrl || ""; $("video-state").textContent = v?.videoFile ? "已有影片檔。" : "未取得"; say("");
}
async function save(status) {
  const slug = F.slug.value.trim();
  if (!F.title.value.trim()) return say("請填寫影片標題。");
  if (!SLUG_RE.test(slug)) return say("網址代稱須為 3 至 81 個小寫英數或連字號。");
  if (!editing && videos.some((v) => v.slug === slug)) return say("這個網址代稱已經有人使用。");
  const data = Object.fromEntries(TEXT.map((k) => [k, F[k].value.trim()]));
  data.originalPost = F.originalPost.value; // 原始貼文逐字保存
  data.hashtags = hashtagsOf(data.originalPost);
  if (status === "published") {
    if (!playable(data)) return say("發布前至少要有一個影片網址或影片檔。");
    if (!data.publishDate) data.publishDate = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  }
  if (status === "published" && F.homeFeatured.checked && videos.filter((v) => v.slug !== slug && v.status === "published" && v.homeFeatured).length >= HOME_LIMIT)
    return say(`首頁最多顯示 ${HOME_LIMIT} 支，請先取消另一支的「首頁精選」。`);
  const withdrawn = editing?.status === "published" && status !== "published";
  Object.assign(data, { slug, status, keywords: words(F.keywords.value), courseLinks: lines(F.courseLinks.value), bookLinks: lines(F.bookLinks.value),
    sortOrder: F.sortOrder.value === "" ? null : Number(F.sortOrder.value), coverPosition: Number(F.coverPosition.value),
    homeFeatured: F.homeFeatured.checked, featured: F.featured.checked, relatedArticles: chosen, articleIds: chosen.map((a) => a.id), valueScore: F.valueScore.value === "" ? null : Number(F.valueScore.value), transcriptAuto: F.transcriptAuto.checked, updatedAt: serverTimestamp() });
  const { slug: _old, ...kept } = editing || {}; // 保留平台影片 ID、資料來源等表單沒有的欄位
  await setDoc(doc(db, "shortVideos", slug), { ...kept, ...data });
  const metrics = Object.fromEntries(METRIC_FIELDS.map((k) => [k, F[`stat-${k}`].value]).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)]));
  if (Object.keys(metrics).length || stats[slug]) await setDoc(doc(db, "shortVideoStats", slug), { ...metrics, updatedAt: serverTimestamp() });
  await load(); edit(videos.find((v) => v.slug === slug));
  say(status === "published" ? "已發布。獨立網址的搜尋與分享資訊會在下次網站部署後產生。" : withdrawn ? WITHDRAWN : "已儲存為草稿。");
}
async function webp(file) {
  const bmp = await createImageBitmap(file), scale = Math.min(1, 720 / bmp.width);
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((ok) => canvas.toBlob(ok, "image/webp", 0.85));
}
async function uploadCover(slug, blob) {
  const target = ref(storage, `shorts/covers/${slug}-${Date.now()}.webp`);
  await uploadBytes(target, blob, { contentType: "image/webp" });
  return getDownloadURL(target);
}
async function uploadVideo(slug, file) {
  if (file.type !== "video/mp4" || file.size >= MAX_VIDEO) throw new Error(`${file.name} 須為 60 MB 以內的 MP4`);
  const target = ref(storage, `shortVideoFiles/${slug}-${Date.now()}.mp4`);
  await uploadBytes(target, file, { contentType: "video/mp4" });
  return getDownloadURL(target);
}
function download(name, text, type = "text/csv") {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click(); URL.revokeObjectURL(a.href);
}
const guard = (fn) => async (e) => { try { await fn(e); } catch (err) { console.error(err); say(`操作失敗：${err.code || err.message}`); } };

document.querySelectorAll("[data-save]").forEach((b) => b.addEventListener("click", guard(() => save(b.dataset.save))));
form.addEventListener("submit", (e) => e.preventDefault());
$("new").onclick = () => edit(null);
$("search").oninput = list; $("filter").onchange = list; $("status-filter").onchange = list; $("sort").onchange = list;
$("sort").innerHTML = `<option value="">預設排序</option>${Object.entries(SORTS).map(([k, [label]]) => `<option value="${k}">${label}（高到低）</option>`).join("")}`;
$("list").onclick = (e) => { const b = e.target.closest("[data-slug]"); if (b) edit(videos.find((v) => v.slug === b.dataset.slug)); };
$("article-add").onclick = () => { const a = articles.find((x) => x.title === $("article-search").value); if (a && !chosen.some((c) => c.id === a.id)) chosen.push(a); $("article-search").value = ""; chips(); };
$("article-chosen").onclick = (e) => { const b = e.target.closest("[data-remove]"); if (b) { chosen.splice(Number(b.dataset.remove), 1); chips(); } };
$("preview").onclick = () => editing ? window.open(`/shorts/video.html?preview=1&v=${editing.slug}`, "_blank") : say("請先儲存草稿再預覽。");
$("delete").onclick = guard(async () => {
  if (!editing || !confirm(`確定刪除「${editing.title}」？`) || !confirm("刪除後無法復原，再確認一次。")) return;
  await deleteDoc(doc(db, "shortVideos", editing.slug)); await deleteDoc(doc(db, "shortVideoStats", editing.slug)); const wasPublic = editing.status === "published"; edit(null); await load(); say(wasPublic ? WITHDRAWN : "已刪除。");
});
$("cover-file").onchange = guard(async () => {
  const file = $("cover-file").files[0], slug = F.slug.value.trim();
  if (!file) return;
  if (!SLUG_RE.test(slug)) return say("請先填寫網址代稱再上傳封面。");
  say("封面上傳中…");
  F.coverUrl.value = $("cover-preview").src = await uploadCover(slug, await webp(file));
  say("封面已上傳，請記得儲存。");
});
$("video-file").onchange = guard(async () => {
  const file = $("video-file").files[0], slug = F.slug.value.trim();
  if (!file) return;
  if (!SLUG_RE.test(slug)) return say("請先填寫網址代稱再上傳影片。");
  say("影片上傳中，請勿關閉頁面…");
  F.videoFile.value = await uploadVideo(slug, file);
  $("video-state").textContent = "已有影片檔。"; say("影片已上傳，請記得儲存。");
});
const exportRows = () => videos.map((v) => ({ ...v, ...stats[v.slug] }));
$("export").onclick = () => download("short-videos.csv", toCsv(exportRows()));
$("export-json").onclick = () => download("short-videos.json", JSON.stringify(exportRows(), (k, v) => (k === "updatedAt" ? undefined : v), 2), "application/json");
$("template").onclick = () => download("short-videos-template.csv", toCsv([]));
function clearImport() { pending = null; $("import").value = ""; $("preview-box").hidden = true; }
$("import").onchange = guard(async () => {
  const files = [...$("import").files], file = files.find((f) => /\.(json|csv)$/i.test(f.name));
  if (!files.length) return clearImport();
  if (!file) throw new Error("請同時選取 CSV 或 JSON 資料檔");
  const text = await file.text();
  const rows = /\.json$/i.test(file.name) ? JSON.parse(text.replace(/^\ufeff/, "")) : parseCsv(text);
  if (!Array.isArray(rows)) throw new Error("JSON 最外層必須是陣列");
  pending = planImport(videos, rows);
  // JSON 可用 videoFileName 指定同時選取的 MP4，用 coverData 附帶 WebP 封面；兩者都不寫入影片文件。
  const byName = new Map(files.map((f) => [f.name, f])), missing = [];
  for (const x of pending.add) {
    const row = rows[x.line - 1];
    if (/^data:image\/webp;base64,/.test(row.coverData || "")) x.cover = row.coverData;
    if (row.videoFileName && !(x.video = byName.get(row.videoFileName))) missing.push(`第 ${x.line} 筆：未選取影片檔 ${row.videoFileName}，仍可匯入，之後再補傳`);
  }
  const updates = pending.existing.filter((x) => Object.keys(x.metrics).length).length;
  $("preview-text").textContent = [`共 ${rows.length} 筆：新增 ${pending.add.length} 支草稿、已存在 ${pending.existing.length} 支（其中 ${updates} 支更新成效，內容不覆蓋）、錯誤 ${pending.errors.length} 筆。`,
    ...missing, ...pending.errors.map((e) => `第 ${e.line} 筆：${e.reason}`), ...pending.add.slice(0, 20).map((x) => `新增：${x.content.title}`),
    pending.add.length > 20 ? `其餘 ${pending.add.length - 20} 支未列出` : ""].filter(Boolean).join("\n");
  $("preview-box").hidden = false;
});
$("import-cancel").onclick = clearImport;
$("import-run").onclick = guard(async () => {
  if (!pending) return;
  const plan = pending; pending = null;
  const writes = [];
  for (const [i, x] of plan.add.entries()) {
    if (x.cover || x.video) say(`上傳檔案中（${i + 1}／${plan.add.length}），請勿關閉頁面…`);
    if (x.cover) x.content.coverUrl = await uploadCover(x.slug, await (await fetch(x.cover)).blob());
    if (x.video) Object.assign(x.content, { videoFile: await uploadVideo(x.slug, x.video), primarySource: "file" });
  }
  for (const x of plan.add) writes.push(["shortVideos", x.slug, { ...x.content, slug: x.slug, status: "draft", keywords: x.content.keywords || [], articleIds: [], relatedArticles: [], updatedAt: serverTimestamp() }]);
  for (const x of [...plan.add, ...plan.existing]) if (Object.keys(x.metrics).length) writes.push(["shortVideoStats", x.slug, { ...stats[x.slug], ...x.metrics, updatedAt: serverTimestamp() }]);
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    for (const [name, id, data] of writes.slice(i, i + 400)) batch.set(doc(db, name, id), data);
    await batch.commit();
  }
  clearImport(); await load(); say(`匯入完成：新增 ${plan.add.length} 支草稿。`);
});
async function setStatus(status) {
  const chosenVideos = videos.filter((v) => picked.has(v.slug) && v.status !== status);
  if (!chosenVideos.length) return say("沒有需要變更的勾選影片。");
  const ready = status === "published" ? chosenVideos.filter(playable) : chosenVideos;
  if (status === "published" && ready.filter((v) => v.homeFeatured).length + videos.filter((v) => v.status === "published" && v.homeFeatured).length > HOME_LIMIT)
    return say(`首頁最多顯示 ${HOME_LIMIT} 支，請先調整「首頁精選」。`);
  if (!confirm(`確定${status === "published" ? "發布" : "取消發布"} ${ready.length} 支影片？`)) return;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  for (let i = 0; i < ready.length; i += 400) {
    const batch = writeBatch(db);
    for (const v of ready.slice(i, i + 400)) batch.update(doc(db, "shortVideos", v.slug), { status, updatedAt: serverTimestamp(), ...(status === "published" && !v.publishDate ? { publishDate: today } : {}) });
    await batch.commit();
  }
  picked.clear(); edit(null); await load();
  say(status === "published" ? `已發布 ${ready.length} 支。${chosenVideos.length - ready.length ? `另有 ${chosenVideos.length - ready.length} 支缺影片網址或影片檔，未發布。` : ""}` : WITHDRAWN);
}
$("batch-publish").onclick = guard(() => setStatus("published"));
$("batch-draft").onclick = guard(() => setStatus("draft"));
$("pick-all").onclick = () => { shownVideos().forEach((v) => picked.add(v.slug)); list(); };
$("pick-none").onclick = () => { picked.clear(); list(); };
$("list").onchange = (e) => { const c = e.target.closest("[data-pick]"); if (!c) return; picked[c.checked ? "add" : "delete"](c.dataset.pick); $("count").textContent = `顯示 ${shownVideos().length}／${videos.length} 支，已勾選 ${picked.size} 支`; };
$("cats").onclick = (e) => { const c = cats.find((x) => x.id === e.target.closest("[data-cat]")?.dataset.cat); if (c) { $("cat-id").value = c.id; $("cat-name").value = c.name; $("cat-order").value = c.order ?? ""; $("cat-active").checked = c.active !== false; } };
$("cat-save").onclick = guard(async () => {
  const id = $("cat-id").value.trim(), name = $("cat-name").value.trim();
  if (!/^[a-z0-9-]{2,40}$/.test(id) || !name) return say("分類需要英文代稱與名稱。");
  await setDoc(doc(db, "shortVideoCategories", id), { name, order: Number($("cat-order").value) || 0, active: $("cat-active").checked }); await load();
});
$("cat-seed").onclick = guard(async () => {
  for (const [i, [id, name]] of DEFAULT_CATEGORIES.entries()) if (!cats.some((c) => c.id === id)) await setDoc(doc(db, "shortVideoCategories", id), { name, order: i + 1, active: true });
  await load();
});
onAuthStateChanged(auth, async (user) => {
  const ok = Boolean(user && isAdminEmail(user.email));
  $("app").hidden = !ok; $("gate").hidden = ok;
  if (ok) return guard(load)();
  $("gate").innerHTML = '此頁僅限官網管理員。<button type="button" id="login">以 Google 登入</button>';
  $("login").onclick = () => signInWithPopup(auth, provider);
});
