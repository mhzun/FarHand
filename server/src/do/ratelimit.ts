// 全局限流 DO：两条独立滑动窗口（房间创建 10/min/IP、TURN 凭据 5/min/IP）。
// 键 = CF-Connecting-IP（禁信 X-Forwarded-For，红线）。
export class RateLimitDO {
  private windows = new Map<string, number[]>(); // key = `${category}:${ip}` → 时间戳数组

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/check") {
      return new Response("not found", { status: 404 });
    }
    const body = (await request.json()) as {
      category: string; ip: string; limit: number; windowSec: number;
    };
    if (!body?.category || !body?.ip || !body?.limit || !body?.windowSec) {
      return Response.json({ error: "bad request" }, { status: 400 });
    }
    const now = Date.now() / 1000;
    const key = `${body.category}:${body.ip}`;
    const arr = (this.windows.get(key) ?? []).filter((ts) => ts > now - body.windowSec);
    const allowed = arr.length < body.limit;
    if (allowed) arr.push(now);
    this.windows.set(key, arr);
    return Response.json({ allowed, remaining: Math.max(0, body.limit - arr.length) });
  }
}
