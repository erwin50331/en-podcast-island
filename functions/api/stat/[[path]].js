// 匿名使用統計：把 /api/stat/* 轉給同一個 Cloudflare Worker「podcast-island-push」（Pages 設定裡的服務綁定 PUSH）
export async function onRequest({ request, env }) {
  if (!env.PUSH) return new Response(JSON.stringify({ error: "nobind" }), { status: 503, headers: { "Content-Type": "application/json" } });
  return env.PUSH.fetch(request);
}
