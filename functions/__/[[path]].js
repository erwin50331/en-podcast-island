// Cloudflare Pages Function：把 /__/auth/* 和 /__/firebase/* 原封不動轉給 Firebase 的登入網域。
// 這樣登入頁和闖關島同一個網域，加到主畫面的 App（iPhone／Android）用整頁跳轉登入時才不會被瀏覽器擋第三方儲存。
// 參考：https://firebase.google.com/docs/auth/web/redirect-best-practices （選項 3）
const FIREBASE_HOST = "podcast-island.firebaseapp.com"; // 換成 Firebase 專案的 authDomain

export async function onRequest({ request }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/__/auth/") && !url.pathname.startsWith("/__/firebase/")) return new Response("Not found", { status: 404 });
  const target = "https://" + FIREBASE_HOST + url.pathname + url.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
  const res = await fetch(target, {
    method: request.method,
    headers,
    body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
    redirect: "manual",
  });
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
}
