// 每日蓋島提醒：把 /api/push/* 轉給 Cloudflare Worker「podcast-island-push」（Pages 設定裡的服務綁定 PUSH）
export async function onRequest({ request, env }) {
  if (!env.PUSH) return new Response(JSON.stringify({ error: "nobind" }), { status: 503, headers: { "Content-Type": "application/json" } });
  return env.PUSH.fetch(request);
}
