// FarHand Worker 入口：信令路由 / 房间创建限流 / TURN 凭据 / 审计 / 管理面占位。
// /admin 与 /api/admin 由 Cloudflare Access 边缘策略按路径圈定（边缘配置，不写进代码——红线）。
import { RoomDO } from "./do/room";
import { RateLimitDO } from "./do/ratelimit";
import { handleTurnCredential, type LimiterLike } from "./turn";
import { verifyAdminLogin } from "./admin-auth";
import { audit } from "./audit";

export { RoomDO, RateLimitDO };

interface Env {
  ROOM_DO: DurableObjectNamespace;
  LIMITER_DO: DurableObjectNamespace;
  TURN_API_KEY?: string;
  PBKDF2_PEPPER?: string;
  ADMIN_PASSWORD_HASH?: string;
}

const LIMITS = { roomPerMin: 10, turnPerMin: 5 };

function clientIp(request: Request): string {
  // 红线：以 CF-Connecting-IP 为键，禁信 X-Forwarded-For
  return request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
}

function limiterFor(env: Env, ip: string): LimiterLike {
  return {
    async check(category, _ip, limit, windowSec) {
      const id = env.LIMITER_DO.idFromName("global");
      const stub = env.LIMITER_DO.get(id);
      const res = await stub.fetch("https://do/check", {
        method: "POST",
        body: JSON.stringify({ category, ip, limit, windowSec }),
      });
      return (await res.json()) as { allowed: boolean; remaining: number };
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const ip = clientIp(request);

    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "farhand-server" });
    }

    if (url.pathname === "/api/room" && request.method === "POST") {
      const limiter = limiterFor(env, ip);
      const rl = await limiter.check("room", ip, LIMITS.roomPerMin, 60);
      if (!rl.allowed) {
        audit("rate_limited_room", "deny", { ip });
        return Response.json({ error: { code: "RATE_LIMITED", message: "room creation rate limited" } }, { status: 429 });
      }
      const room_id = crypto.randomUUID();
      audit("connect", "allow", { kind: "room_created", room_id, ip });
      return Response.json({ room_id, expires_in: 3600 });
    }

    if (url.pathname === "/ws" && request.method === "GET") {
      const roomId = url.searchParams.get("room") ?? "";
      if (!roomId) {
        return Response.json({ error: { code: "INVALID_MESSAGE", message: "room required" } }, { status: 400 });
      }
      const id = env.ROOM_DO.idFromName(roomId);
      const stub = env.ROOM_DO.get(id);
      const forward = new Request(`https://do/join?${url.searchParams.toString()}`, request);
      return stub.fetch(forward);
    }

    if (url.pathname === "/turn/credential" && request.method === "POST") {
      const limiter = limiterFor(env, ip);
      // 限流在 handler 内做（需要区分 超限→仅STUN 与 正常签发 两分支）
      const id = env.LIMITER_DO.idFromName("global");
      const stub = env.LIMITER_DO.get(id);
      const precheck = await stub.fetch("https://do/check", {
        method: "POST",
        body: JSON.stringify({ category: "turn_precheck", ip, limit: LIMITS.turnPerMin, windowSec: 60 }),
      });
      const pre = (await precheck.json()) as { allowed: boolean };
      const limiterWithPrecheck: LimiterLike = {
        async check(category, ip2, limit, windowSec) {
          if (category === "turn" && !pre.allowed) return { allowed: false, remaining: 0 };
          return limiter.check(category, ip2, limit, windowSec);
        },
      };
      return handleTurnCredential(request, env, limiterWithPrecheck);
    }

    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      // 边缘由 Cloudflare Access 圈定（部署前置项）；此登录为其后兜底，走总纲密码红线。
      let body: { password?: string };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return Response.json({ error: { code: "INVALID_MESSAGE", message: "bad json" } }, { status: 400 });
      }
      const r = await verifyAdminLogin(String(body?.password ?? ""), env);
      return Response.json(
        { ok: r.ok },
        { status: r.ok ? 200 : 401, headers: r.ok ? { "Set-Cookie": "__Host-farhand_admin=1; HttpOnly; Secure; SameSite=Lax; Path=/" } : {} },
      );
    }

    if (url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/admin")) {
      // 边缘策略已由 Cloudflare Access 圈定（部署前置项，无账号 BLOCKED）；Worker 不做鉴权。
      return Response.json({
        ok: true,
        note: "protected by Cloudflare Access at the edge; configure Access policy for this path (see docs)",
      });
    }

    return Response.json({ error: { code: "INVALID_MESSAGE", message: "not found" } }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
