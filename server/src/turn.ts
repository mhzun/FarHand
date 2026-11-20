// /turn/credential 签发：账号级 TURN API Key 经 Secret 注入（wrangler secret put TURN_API_KEY）。
// 缺失/失败 → fail-closed 503 TURN_BLOCKED，绝不硬编码（红线）。凭据 TTL 12h（总纲）。
// 限流 5/min/IP：超限降级为仅 STUN（HTTP 200 + warning）。
import { audit } from "./audit";

const TURN_TTL_SEC = 12 * 3600;
const TURN_URLS = [
  "turn:turn.cloudflare.com:3478?transport=udp",
  "turn:turn.cloudflare.com:443?transport=udp",
];
const STUN_URLS = ["stun:stun.cloudflare.com:3478"];

export interface LimiterLike {
  check(category: string, ip: string, limit: number, windowSec: number): Promise<{ allowed: boolean; remaining: number }>;
}

async function hmacSha1Base64(apiKey: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(apiKey), { name: "HMAC", hash: "SHA-1" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  let bin = "";
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export async function handleTurnCredential(request: Request, env: { TURN_API_KEY?: string }, limiter: LimiterLike): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "0.0.0.0"; // 禁信 X-Forwarded-For（红线）
  let body: { room_id?: string; device_id?: string; fingerprint?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: { code: "INVALID_MESSAGE", message: "bad json" } }, { status: 400 });
  }
  if (!body?.room_id || !body?.device_id) {
    return Response.json({ error: { code: "INVALID_MESSAGE", message: "room_id/device_id required" } }, { status: 400 });
  }

  // 分支 1：Secret 缺失 → fail-closed
  if (!env.TURN_API_KEY) {
    audit("turn_issuance_failed", "deny", { reason: "secret_missing", device_id: body.device_id });
    return Response.json(
      { error: { code: "TURN_BLOCKED", message: "TURN credential issuance unavailable: secret not configured" } },
      { status: 503 },
    );
  }

  // 限流：TURN 凭据 5/min/IP；超限降级为仅 STUN
  const rl = await limiter.check("turn", ip, 5, 60);
  if (!rl.allowed) {
    audit("rate_limited_turn", "deny", { ip });
    return Response.json({
      username: "", credential: "", ttl: 0,
      ice_servers: [{ urls: STUN_URLS }],
      warning: "RATE_LIMITED_STUN_ONLY",
    });
  }

  // 分支 2：有 key → 签发
  const expiry = Math.floor(Date.now() / 1000) + TURN_TTL_SEC;
  const username = `${expiry}:${crypto.randomUUID().slice(0, 8)}`;
  const credential = await hmacSha1Base64(env.TURN_API_KEY, username);
  audit("turn_issuance", "allow", { device_id: body.device_id, room_id: body.room_id, ttl: TURN_TTL_SEC });
  return Response.json({
    username,
    credential,
    ttl: TURN_TTL_SEC,
    ice_servers: [{ urls: TURN_URLS, username, credential }, { urls: STUN_URLS }],
  });
}
