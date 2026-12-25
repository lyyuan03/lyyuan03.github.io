import { db } from "/firebase-config.js";
import { collection, doc, getDoc, getDocs, query, where, setDoc, updateDoc, increment, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const rows = (snap) => snap.docs.map((d) => ({ ...d.data(), slug: d.id }));
export async function publishedVideos(...extra) {
  return rows(await getDocs(query(collection(db, "shortVideos"), where("status", "==", "published"), ...extra)));
}
export async function categories() {
  const snap = await getDocs(collection(db, "shortVideoCategories"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => c.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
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
