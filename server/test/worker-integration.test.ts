// Worker 集成（vitest + miniflare 编程式，加载 wrangler dry-run 真实 bundle）：
// 房间创建限流、WS join 前置校验（409 码族）、管理面占位、TURN 无 Secret fail-closed 真分支。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Miniflare } from "miniflare";

let mf: Miniflare;

beforeAll(async () => {
  mf = new Miniflare({
    // 加载 wrangler deploy --dry-run --outdir dist-bundle 的真实构建产物（卡2 断言① 的产物复用）。
    modules: true,
    scriptPath: "./dist-bundle/index.js",
    durableObjects: { ROOM_DO: "RoomDO", LIMITER_DO: "RateLimitDO" },
    // 集成层不注入 TURN_API_KEY：验证"无 Secret → fail-closed"真实分支（wrangler.toml 也无 Secret）。
  });
});

afterAll(async () => {
  await mf?.dispose();
});

const ip = "198.51.100.9";
// Miniflare 的 worker.fetch 用 (url, init) 形式（其 Request 包装对 undici Request 不兼容）。
function req(url: string, init?: RequestInit): [string, RequestInit] {
  return [`https://farhand.test${url}`, { ...init, headers: { "CF-Connecting-IP": ip, ...(init?.headers ?? {}) } }];
}

describe("Worker 集成（miniflare）", () => {
  it("health", async () => {
    const worker = await mf.getWorker();
    const res = await worker.fetch(...req("/health"));
    expect(res.status).toBe(200);
    const j = (await res.json()) as { ok: boolean };
    expect(j.ok).toBe(true);
  });

  it("房间创建限流：第 11 次 → 429 RATE_LIMITED（10/min/IP）", async () => {
    const worker = await mf.getWorker();
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await worker.fetch(...req("/api/room", { method: "POST" }));
      codes.push(res.status);
      if (res.status === 200) await res.json();
    }
    expect(codes.filter((c) => c === 200).length).toBe(10);
    expect(codes[10]).toBe(429);
  });

  it("管理面路径由 Access 边缘圈定（Worker 仅占位，不做鉴权）", async () => {
    const worker = await mf.getWorker();
    const res = await worker.fetch(...req("/admin"));
    expect(res.status).toBe(200);
    const j = (await res.json()) as { note: string };
    expect(j.note).toContain("Cloudflare Access");
  });

  it("TURN 无 Secret → 集成层 fail-closed 503 TURN_BLOCKED", async () => {
    const worker = await mf.getWorker();
    const res = await worker.fetch(
      ...req("/turn/credential", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room_id: "r1", device_id: "d1" }),
      }),
    );
    expect(res.status).toBe(503);
    const j = (await res.json()) as { error: { code: string } };
    expect(j.error.code).toBe("TURN_BLOCKED");
  });

  it("WS join：有效 join → 101+joined；S5 同设备二次 → 409 DUPLICATE_JOIN；T2 异设备第二台 → 409 SESSION_OCCUPIED", async () => {
    const worker = await mf.getWorker();
    const u = (did: string, fp: string, role: string) =>
      `/ws?room=wsroom&role=${role}&device_id=${did}&fingerprint=${fp}`;
    const A = "a".repeat(24), FA = "f".repeat(32);
    const B = "b".repeat(24), FB = "e".repeat(32);

    const acceptSocket = async (resp: Response): Promise<{ ws: WebSocket; joined: Record<string, unknown> }> => {
      const ws = (resp as Response & { webSocket?: WebSocket }).webSocket;
      if (!ws) throw new Error("no webSocket on 101 response");
      ws.accept();
      const joined = await new Promise<Record<string, unknown>>((resolve) => {
        ws.addEventListener("message", (ev) => {
          resolve(JSON.parse(String((ev as MessageEvent).data)));
        }, { once: true });
      });
      return { ws, joined };
    };

    const r1 = await worker.fetch(...req(u(A, FA, "agent"), { headers: { Upgrade: "websocket" } }));
    expect(r1.status).toBe(101);
    const agentSock = await acceptSocket(r1);
    expect((agentSock.joined as { t: string }).t).toBe("joined");

    const r2 = await worker.fetch(...req(u(B, FB, "controller"), { headers: { Upgrade: "websocket" } }));
    expect(r2.status).toBe(101);
    const ctrlSock = await acceptSocket(r2);
    expect((ctrlSock.joined as { lease_token: string }).lease_token).toBeTruthy();

    // S5：同设备同角色二次 join（此时槽位仍被存活连接占用）→ 409 DUPLICATE_JOIN
    const r3 = await worker.fetch(...req(u(A, FA, "agent"), { headers: { Upgrade: "websocket" } }));
    expect(r3.status).toBe(409);
    expect(((await r3.json()) as { error: { code: string } }).error.code).toBe("DUPLICATE_JOIN");

    // T2：不同设备（C）请求控制 → 409 SESSION_OCCUPIED（默认拒绝策略）
    const r4 = await worker.fetch(...req(u("c".repeat(24), "d".repeat(32), "controller"), { headers: { Upgrade: "websocket" } }));
    expect(r4.status).toBe(409);
    expect(((await r4.json()) as { error: { code: string } }).error.code).toBe("SESSION_OCCUPIED");

    agentSock.ws.close(1000, "test done");
    ctrlSock.ws.close(1000, "test done");
    await new Promise((r) => setTimeout(r, 50)); // 等待 close 帧落定，避免 ECONNRESET 泄漏
  });

  it("WS join：S2 同指纹绕过配对直接入房 → 409 SELF_CONNECTION", async () => {
    const worker = await mf.getWorker();
    const A = "a".repeat(24), FA = "f".repeat(32);
    const r1 = await worker.fetch(...req(`/ws?room=wsroom2&role=agent&device_id=${A}&fingerprint=${FA}`, { headers: { Upgrade: "websocket" } }));
    expect(r1.status).toBe(101);
    const sock = (r1 as Response & { webSocket?: WebSocket }).webSocket;
    sock?.accept();
    const r2 = await worker.fetch(...req(`/ws?room=wsroom2&role=controller&device_id=${"b".repeat(24)}&fingerprint=${FA}`, { headers: { Upgrade: "websocket" } }));
    expect(r2.status).toBe(409);
    expect(((await r2.json()) as { error: { code: string } }).error.code).toBe("SELF_CONNECTION");
    sock?.close(1000, "test done");
  });
});
