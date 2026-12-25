import { db } from "/firebase-config.js";
import { HOME_LIMIT, createImpressionObserver } from "./util.mjs";
import { collection, doc, getDoc, getDocs, query, where, limit, setDoc, updateDoc, increment, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const rows = (snap) => snap.docs.map((d) => ({ ...d.data(), slug: d.id }));
export async function publishedVideos(...extra) {
  return rows(await getDocs(query(collection(db, "shortVideos"), where("status", "==", "published"), ...extra)));
}
// 首頁只讀取指定的精選影片（最多 4 支），讀取量不隨影片總數增加。
export const homeVideos = () => publishedVideos(where("homeFeatured", "==", true), limit(HOME_LIMIT));
// 分類很少變動，同一分頁快取 10 分鐘。影片本身不快取，取消發布後立即不再顯示。
export async function categories() {
  try {
    const hit = JSON.parse(sessionStorage.getItem("sv-cats") || "null");
    if (hit && Date.now() - hit.at < 600000) return hit.list;
  } catch { /* 私密瀏覽 */ }
  const snap = await getDocs(collection(db, "shortVideoCategories"));
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => c.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
  try { sessionStorage.setItem("sv-cats", JSON.stringify({ at: Date.now(), list })); } catch { /* 私密瀏覽 */ }
  return list;
}
export async function getVideo(slug) {
  const snap = await getDoc(doc(db, "shortVideos", slug));
  return snap.exists() ? { ...snap.data(), slug } : null;
}
export async function viewCounts() {
  const snap = await getDocs(collection(db, "shortVideoMetrics"));
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data().views || 0]));
}
// 同一瀏覽器同一支影片一天只計一次。
export async function recordView(slug) {
  const key = `sv-view-${slug}`, today = new Date().toDateString();
  try { if (localStorage.getItem(key) === today) return; localStorage.setItem(key, today); } catch { /* 私密瀏覽 */ }
  const ref = doc(db, "shortVideoMetrics", slug);
  try { await updateDoc(ref, { views: increment(1), updatedAt: serverTimestamp() }); }
  catch { try { await setDoc(ref, { views: 1, updatedAt: serverTimestamp() }); } catch (e) { console.warn("觀看數未記錄", e); } }
}
// 網站目前直接載入 gtag（未用 GTM），自訂事件須以 gtag("event") 送出，GA4 才收得到。
export const track = (event, params = {}) => (window.gtag ? window.gtag("event", event, params) : window.lyyuanTrack?.(event, params));
// 曝光：卡片有一半以上進入畫面才計算；同一次瀏覽同一支影片只送一次（重新排序、篩選、重複區塊都不重送）。
export const impressionObserver = createImpressionObserver(track);
