// /turn/credential 两分支（占位 Secret）：有 key 走签发、无 key 走 fail-closed（用户规则5）。
// 占位 Secret 仅存在于测试进程内存，不写代码/git/真实凭据。
import { describe, expect, it } from "vitest";
import { handleTurnCredential, type LimiterLike } from "../src/turn";

const PLACEHOLDER_KEY = "test-placeholder-key-not-real";
const req = (body: unknown, ip = "203.0.113.7") =>
  new Request("https://farhand.test/turn/credential", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
    body: JSON.stringify(body),
  });

const allowLimiter: LimiterLike = { async check() { return { allowed: true, remaining: 5 }; } };
const denyLimiter: LimiterLike = { async check() { return { allowed: false, remaining: 0 }; } };

describe("TURN 凭据签发", () => {
  it("分支1 无 Secret → fail-closed 503 TURN_BLOCKED（绝不硬编码/绝不侥幸返回）", async () => {
    const res = await handleTurnCredential(req({ room_id: "r", device_id: "d" }), {}, allowLimiter);
    expect(res.status).toBe(503);
    const j = (await res.json()) as { error: { code: string } };
    expect(j.error.code).toBe("TURN_BLOCKED");
  });

  it("分支2 有 key（占位）→ 200 签发，12h TTL + ice_servers 含 TURN", async () => {
    const res = await handleTurnCredential(
      req({ room_id: "r", device_id: "d" }),
      { TURN_API_KEY: PLACEHOLDER_KEY },
      allowLimiter,
    );
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      username: string; credential: string; ttl: number;
      ice_servers: { urls: string[] }[];
    };
    expect(j.ttl).toBe(43200);
    expect(j.username).toMatch(/^\d{10}:/);
    expect(j.credential).not.toBe("");
    const urls = j.ice_servers.flatMap((s) => s.urls);
    expect(urls.some((u) => u.startsWith("turn:turn.cloudflare.com"))).toBe(true);
    expect(urls.some((u) => u.startsWith("stun:"))).toBe(true);
  });

  it("限流超限 → 降级为仅 STUN（HTTP 200 + warning）", async () => {
    const res = await handleTurnCredential(
      req({ room_id: "r", device_id: "d" }),
      { TURN_API_KEY: PLACEHOLDER_KEY },
      denyLimiter,
    );
    expect(res.status).toBe(200);
    const j = (await res.json()) as { ice_servers: { urls: string[] }[]; warning?: string };
    expect(j.warning).toBe("RATE_LIMITED_STUN_ONLY");
    for (const s of j.ice_servers) {
      for (const u of s.urls) expect(u.startsWith("stun:")).toBe(true);
    }
  });

  it("坏 JSON / 缺字段 → 400 INVALID_MESSAGE", async () => {
    const bad = await handleTurnCredential(
      new Request("https://x", { method: "POST", headers: { "CF-Connecting-IP": "1.1.1.1" }, body: "not-json" }),
      { TURN_API_KEY: PLACEHOLDER_KEY },
      allowLimiter,
    );
    expect(bad.status).toBe(400);
    const missing = await handleTurnCredential(req({ device_id: "d" }), { TURN_API_KEY: PLACEHOLDER_KEY }, allowLimiter);
    expect(missing.status).toBe(400);
  });
});
