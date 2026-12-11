// 闖關島的 Firebase 小包裝（Google 登入＋Firestore）。只有玩家按「用 Google 登入」或之前登入過才會載入。
// 建置：node build.js（esbuild 打包成 sync/firebase.js；改檔名可避開舊快取）
import { initializeApp } from "firebase/app";
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut as fbSignOut } from "firebase/auth";
import { getFirestore, doc, collection, getDoc, getDocs, writeBatch, runTransaction, deleteDoc, serverTimestamp, setDoc, onSnapshot, query, where, orderBy, limitToLast } from "firebase/firestore";

let auth = null, db = null;
export function start(config) {
  if (auth) return;
  const app = initializeApp(config);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  auth.languageCode = "zh-TW";
  db = getFirestore(app);
}
export const redirectResult = () => getRedirectResult(auth);
export const onUser = (cb) => onAuthStateChanged(auth, cb);
export async function signIn(preferRedirect) {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account" });
  if (preferRedirect) return signInWithRedirect(auth, p);
  try { return await signInWithPopup(auth, p); }
  catch (e) {
    const c = e && e.code;
    if (c === "auth/popup-blocked" || c === "auth/operation-not-supported-in-this-environment" || c === "auth/web-storage-unsupported") return signInWithRedirect(auth, p);
    throw e;
  }
}
export const signOut = () => fbSignOut(auth);
// 登入憑證：呼叫通知服務時用來證明「我是誰」（Worker 用 Google 公鑰驗證）
export const idToken = () => (auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(""));
/** 在交易裡讀雲端進度 → fn(雲端進度或 null) 算出合併結果 → 寫回。回傳合併結果。 */
export function sync(uid, fn, dev) {
  const ref = doc(db, "users", uid);
  return runTransaction(db, async (t) => {
    const snap = await t.get(ref);
    let remote = null;
    if (snap.exists()) { try { remote = JSON.parse(snap.data().state); } catch (e) { remote = null; } }
    const out = fn(remote);
    if (out) {
      const str = JSON.stringify(out);
      if (!snap.exists() || snap.data().state !== str) t.set(ref, { state: str, updatedAt: serverTimestamp(), dev: dev || "", v: 1 });
    }
    return out;
  });
}
/** 只讀雲端（第一次連結時用來比較兩邊） */
export const peekRaw = (uid) => { let got = null; return sync(uid, (r) => { got = r; return null; }).then(() => got); };
export const removeCloud = (uid) => deleteDoc(doc(db, "users", uid)).then(() => deleteDoc(doc(db, "users", uid, "live", "now")).catch(() => {}));
/** 正在播放（跨裝置接著聽）：users/{uid}/live/now，播放中的裝置每幾秒寫一次 */
export const putLive = (uid, data) => setDoc(doc(db, "users", uid, "live", "now"), Object.assign({}, data, { at: serverTimestamp() }));
/** 即時訂閱別台裝置的播放狀態。回傳取消訂閱函式 */
export const watchLive = (uid, cb, onErr) => onSnapshot(doc(db, "users", uid, "live", "now"), (s) => cb(s.exists() ? s.data() : null), onErr);
/* 島友（v2）：通用的小工具，路徑規則見 firestore.rules。p 是像 "pub/abc" 這樣的路徑 */
export const getP = (p) => getDoc(doc(db, p)).then((s) => (s.exists() ? s.data() : null));
export const listP = (p) => getDocs(collection(db, p)).then((q) => q.docs.map((d) => Object.assign({ id: d.id }, d.data())));
export const setP = (p, data, merge) => setDoc(doc(db, p), data, merge ? { merge: true } : undefined);
export const delP = (p) => deleteDoc(doc(db, p));
/** 一次寫多筆：ops = [["set", 路徑, 資料] 或 ["del", 路徑]] */
export function batchP(ops) {
  const b = writeBatch(db);
  for (const o of ops) o[0] === "del" ? b.delete(doc(db, o[1])) : b.set(doc(db, o[1]), now(o[2]));
  return b.commit();
}
/* at: "$now" 會換成伺服器時間（私訊用，免得裝置時鐘不準）；讀回來時再轉成毫秒 */
const now = (d) => (d && d.at === "$now" ? Object.assign({}, d, { at: serverTimestamp() }) : d);
const ms = (o) => { if (o.at && typeof o.at.toMillis === "function") o.at = o.at.toMillis(); return o; };
/* 島友私訊：即時訂閱一個集合。o.has=[欄位, 值]（陣列包含）、o.by=排序欄位、o.last=只要最後幾筆。回傳取消訂閱函式 */
export function watchList(p, o, cb, onErr) {
  const c = [];
  if (o && o.has) c.push(where(o.has[0], "array-contains", o.has[1]));
  if (o && o.by) c.push(orderBy(o.by));
  if (o && o.last) c.push(limitToLast(o.last));
  return onSnapshot(query(collection(db, p), ...c), (s) => cb(s.docs.map((d) => ms(Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" }))))), onErr);
}
