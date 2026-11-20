// SessionSlot 纯状态机单测：假时钟注入，不真等（spec 要求）。
// T 用例对照 spec-防抢连接；S 用例对照 spec-防自连接 第一层。
import { describe, expect, it } from "vitest";
import { SessionSlot, type AuditEvent } from "../src/room-state";

function makeSlot(policy: "reject" | "queue" | "force" = "reject") {
  let t = 1000;
  let tok = 0;
  const audits: AuditEvent[] = [];
  const slot = new SessionSlot(
    () => t,
    () => `tok-${++tok}`,
    (e) => audits.push(e),
  );
  slot.policy = policy;
  const warp = (sec: number) => {
    t += sec;
  };
  const A = { deviceId: "a".repeat(24), fingerprint: "f".repeat(32) };
  const B = { deviceId: "b".repeat(24), fingerprint: "e".repeat(32) };
  const C = { deviceId: "c".repeat(24), fingerprint: "d".repeat(32) };
  return { slot, warp, audits, A, B, C };
}

describe("防抢连接 T 用例（Worker 侧状态机）", () => {
  it("T1 首连成功：IDLE→OCCUPIED，lease 签发", () => {
    const { slot, A, B } = makeSlot();
    expect(slot.join("agent", A).ok).toBe(true);
    const r = slot.join("controller", B);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.leaseToken).toMatch(/^tok-/);
    expect(slot.snapshot().state).toBe("occupied");
  });

  it("T2 默认拒绝：第二台收 SESSION_OCCUPIED，槽位不变", () => {
    const { slot, A, B, C } = makeSlot();
    slot.join("agent", A);
    slot.join("controller", B);
    const r2 = slot.join("controller", C);
    expect(r2).toEqual({ ok: false, code: "SESSION_OCCUPIED" });
    expect(slot.snapshot()).toMatchObject({ state: "occupied", controller: true });
    expect(slot.controllerPeer()?.deviceId).toBe(B.deviceId);
  });

  it("T3 排队处置：同意→接管流程；拒绝→回 OCCUPIED；超时→自动拒绝", () => {
    // 拒绝分支：清队回 OCCUPIED
    const a = makeSlot("queue");
    a.slot.join("agent", a.A);
    a.slot.join("controller", a.B);
    a.slot.join("controller", a.C);
    expect(a.slot.snapshot().pendingCount).toBe(1);
    expect(a.slot.denyPending()).toBe(true);
    expect(a.slot.snapshot()).toMatchObject({ state: "occupied", pendingCount: 0 });

    // 同意分支：进入接管流程（3s 宽限 → 旧清位 → 新建立）
    const b = makeSlot("queue");
    b.slot.join("agent", b.A);
    b.slot.join("controller", b.B);
    b.slot.join("controller", b.C);
    expect(b.slot.acceptPending()).toBe(true);
    b.warp(3);
    expect(b.slot.tick().takeoverGraceExpired).toBe(true);
    b.slot.tick();
    expect(b.slot.join("controller", b.C).ok).toBe(true);
    expect(b.slot.snapshot().state).toBe("occupied");

    // 超时分支：60s 无处置（心跳保活）→ 自动拒绝回 OCCUPIED
    const c = makeSlot("queue");
    c.slot.join("agent", c.A);
    const cj = c.slot.join("controller", c.B) as { ok: true; leaseToken: string };
    c.slot.join("controller", c.C);
    for (let i = 0; i < 6; i++) {
      c.warp(10);
      c.slot.heartbeat("controller", c.B, cj.leaseToken);
    }
    expect(c.slot.tick().pendingExpired).toBe(true);
    expect(c.slot.snapshot()).toMatchObject({ state: "occupied", pendingCount: 0 });
  });

  it("T4 强制接管（已预授权）：宽限→旧清位→新建立", () => {
    const { slot, warp, A, B, C } = makeSlot();
    slot.join("agent", A);
    slot.join("controller", B);
    const r = slot.takeoverRequest(C, true, "support_request");
    expect(r.ok).toBe(true);
    warp(3);
    const out = slot.tick();
    expect(out.takeoverGraceExpired).toBe(true);
    slot.tick(); // terminating → idle
    const fresh = slot.join("controller", C);
    expect(fresh.ok).toBe(true);
    expect(slot.snapshot().state).toBe("occupied");
  });

  it("T5 强制越权（未预授权）：按拒绝处理 + 审计", () => {
    const { slot, audits, A, B, C } = makeSlot();
    slot.join("agent", A);
    slot.join("controller", B);
    const r = slot.takeoverRequest(C, false, "support_request");
    expect(r).toEqual({ ok: false, code: "SESSION_OCCUPIED" });
    expect(slot.snapshot().state).toBe("occupied");
    expect(audits.some((a) => a.event === "session_takeover" && a.result === "deny")).toBe(true);
  });

  it("T6 心跳超时：45s 无心跳→判死→RECONNECTING，槽位保留", () => {
    const { slot, warp, A, B } = makeSlot();
    slot.join("agent", A);
    const j = slot.join("controller", B) as { ok: true; leaseToken: string };
    warp(45);
    const out = slot.tick();
    expect(out.deadDetected).toBe(true);
    expect(slot.snapshot().state).toBe("reconnecting");
  });

  it("T7 窗口内重连：15s 内凭 lease token 恢复→OCCUPIED，不触发新配对", () => {
    const { slot, warp, A, B } = makeSlot();
    slot.join("agent", A);
    const j = slot.join("controller", B) as { ok: true; leaseToken: string };
    warp(45);
    slot.tick();
    warp(5); // 死后 5s < 15s 窗口
    const r = slot.resumeController(B, j.leaseToken);
    expect(r.ok).toBe(true);
    expect(slot.snapshot().state).toBe("occupied");
  });

  it("T8 窗口过期：→TERMINATING→IDLE；排队者按序准入", () => {
    const { slot, warp, audits, A, B, C } = makeSlot("queue");
    slot.join("agent", A);
    slot.join("controller", B);
    const second = slot.join("controller", C); // 进排队
    expect(second).toEqual({ ok: false, code: "SESSION_OCCUPIED" });
    expect(slot.snapshot().pendingCount).toBe(1);
    warp(45);
    slot.tick(); // 判死 → reconnecting
    warp(15);
    slot.tick(); // 窗口过期 → terminating
    slot.tick(); // → idle + 排队者准入
    const snap = slot.snapshot();
    expect(snap.state).toBe("occupied");
    expect(snap.pendingCount).toBe(0);
    expect(slot.controllerPeer()?.deviceId).toBe(C.deviceId);
    expect(audits.some((a) => a.event === "connect" && a.detail && (a.detail as { admittedFromQueue?: boolean }).admittedFromQueue)).toBe(true);
  });

  it("T9 并发抢占：两台同时请求接管，仅一台成功", () => {
    const { slot, A, B, C, audits } = makeSlot();
    slot.join("agent", A);
    slot.join("controller", B);
    const r1 = slot.takeoverRequest(C, true, "support_request");
    const r2 = slot.takeoverRequest(B, true, "support_request");
    expect(r1.ok).toBe(true);
    expect(r2).toEqual({ ok: false, code: "TAKEOVER_CONFLICT" });
    expect(audits.some((a) => a.event === "takeover_conflict")).toBe(true);
  });

  it("T10 正常断开：close→TERMINATING→IDLE，lease 作废", () => {
    const { slot, warp, A, B } = makeSlot();
    slot.join("agent", A);
    const j = slot.join("controller", B) as { ok: true; leaseToken: string };
    slot.leave("controller", B);
    expect(slot.snapshot().state).toBe("terminating");
    slot.tick();
    expect(slot.snapshot().state).toBe("idle");
    // 旧 lease 作废：B 重入后旧 token 心跳被拒
    slot.join("controller", B);
    const hb = slot.heartbeat("controller", B, j.leaseToken);
    expect(hb.ok).toBe(false);
    expect(hb.code).toBe("UNAUTHORIZED");
  });

  it("T11 空闲清房：10min 无输入/画面请求→清房→IDLE，审计记录", () => {
    const { slot, warp, audits, A, B } = makeSlot();
    slot.join("agent", A);
    const j = slot.join("controller", B) as { ok: true; leaseToken: string };
    // 心跳维持连接活性 10 分钟（每 10s 一次），但无任何媒体活动 → 媒体空闲 600s 触发清房
    for (let i = 0; i < 60; i++) {
      warp(10);
      slot.heartbeat("controller", B, j.leaseToken);
    }
    const out = slot.tick();
    expect(out.idleCleared).toBe(true);
    slot.tick();
    expect(slot.snapshot().state).toBe("idle");
    expect(audits.some((a) => a.event === "idle_timeout")).toBe(true);
  });
});

describe("防自连接 S1–S4 协议层（Worker 侧状态机）", () => {
  it("S1/S2 指纹自比：同指纹（配对/设备）→ SELF_CONNECTION，连接未建立", () => {
    const { slot, A, B } = makeSlot();
    slot.join("agent", A);
    // S2：绕过配对层直接带相同设备指纹入房
    const r = slot.join("controller", { deviceId: B.deviceId, fingerprint: A.fingerprint });
    expect(r).toEqual({ ok: false, code: "SELF_CONNECTION" });
    expect(slot.snapshot().controller).toBe(false);
  });

  it("S3 角色冲突：同 deviceId 先占被控再请求控制（及反序）→ ROLE_CONFLICT", () => {
    const { slot, A } = makeSlot();
    slot.join("agent", A);
    const r1 = slot.join("controller", { deviceId: A.deviceId, fingerprint: "9".repeat(32) });
    expect(r1).toEqual({ ok: false, code: "ROLE_CONFLICT" });
    // 反序：先控制后被控
    const { slot: s2, A: A2 } = makeSlot();
    s2.join("controller", A2);
    const r2 = s2.join("agent", { deviceId: A2.deviceId, fingerprint: "8".repeat(32) });
    expect(r2).toEqual({ ok: false, code: "ROLE_CONFLICT" });
  });

  it("S4 ICE 回灌：ufrag 相同 SDP / 回灌自身候选 → ICE_LOOPBACK", () => {
    const { slot, A, B } = makeSlot(); // A=agent，B=controller
    slot.join("agent", A);
    slot.join("controller", B);
    // B(controller) 发 offer(ufrag=UA) 正常登记；A(agent) 回 offer(ufrag=UA) → 与 B 已登记 ufrag 相同 → 回灌
    expect(slot.checkSdp("controller", B, "UA")).toBeNull();
    expect(slot.checkSdp("agent", A, "UA")).toBe("ICE_LOOPBACK");
    // 回灌自身候选
    expect(slot.checkCandidate("controller", B, "candidate:1 udp 1 x.x:5 1 typ host")).toBeNull();
    expect(slot.checkCandidate("agent", A, "candidate:1 udp 1 x.x:5 1 typ host")).toBe("ICE_LOOPBACK");
  });

  it("每条 fail-fast 写审计日志", () => {
    const { slot, audits, A } = makeSlot();
    slot.join("agent", A);
    slot.join("controller", { deviceId: A.deviceId, fingerprint: "7".repeat(32) });
    expect(audits.some((a) => a.event === "role_conflict" && a.result === "deny")).toBe(true);
  });
});
