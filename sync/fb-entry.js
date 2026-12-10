// 闖關島的 Firebase 小包裝（Google 登入＋Firestore）。只有玩家按「用 Google 登入」或之前登入過才會載入。
// 建置：node build.js（esbuild 打包成 sync/firebase.js；改檔名可避開舊快取）
import { initializeApp } from "firebase/app";
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut as fbSignOut } from "firebase/auth";
import { getFirestore, doc, runTransaction, deleteDoc, serverTimestamp, setDoc, onSnapshot } from "firebase/firestore";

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
