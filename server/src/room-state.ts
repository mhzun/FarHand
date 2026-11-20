// 纯会话单槽状态机（无 DO 依赖，时钟可注入）。
// spec-防抢连接 / spec-防自连接 的 Worker 侧真做核心；Rust 侧 src/protocol 同构实现。
// 语义对齐（spec 场景枚举）：
//   S5 重复加入 = 同设备对同房间同角色的二次 join（含并发双发）→ DUPLICATE_JOIN（HTTP 409）。
//   T2 第二台（不同设备）请求控制 → 按"第二台策略" → SESSION_OCCUPIED（默认拒绝）。
//   T11 空闲清房看"媒体空闲"（无输入/画面请求），心跳只维持连接活性，不续媒体活跃。
// 参数唯一来源（与 spec 参数表一致；四处同步：spec / 本文件 / Rust / 卡3 用例）。
export const SESSION_PARAMS = {
  heartbeatIntervalSec: 10,
  leaseTtlSec: 30,
  deadThresholdSec: 45,
  reconnectWindowSec: 15,
  idleClearSec: 600,
  takeoverGraceSec: 3,
  pendingDecisionTtlSec: 60, // T3 排队处置超时（spec 参数表未列，A-34 保守默认：60s 自动拒绝，待确认）
} as const;

export type Role = "controller" | "agent";

export type SlotState =
  | "idle"
  | "occupied"
  | "occupied_pending"
  | "reconnecting"
  | "terminating";

export type ErrorCode =
  | "SELF_CONNECTION"
  | "ROLE_CONFLICT"
  | "ICE_LOOPBACK"
  | "DUPLICATE_JOIN"
  | "SESSION_OCCUPIED"
  | "TAKEOVER_CONFLICT"
  | "PAIR_EXPIRED"
  | "INVALID_MESSAGE"
  | "UNAUTHORIZED";

export type SecondControllerPolicy = "reject" | "queue" | "force";

export interface PeerIdentity {
  deviceId: string; // 24 hex
  fingerprint: string; // 32 hex（SHA-256(公钥) 前 16 字节）
  deviceNameHash?: string; // 脱敏占用信息
}

export interface AuditEvent {
  event:
    | "connect"
    | "self_connection"
    | "role_conflict"
    | "ice_loopback"
    | "duplicate_join"
    | "session_occupied"
    | "session_takeover"
    | "takeover_conflict"
    | "idle_timeout"
    | "invalid_message";
  result: "allow" | "deny";
  detail?: Record<string, unknown>;
}

export type JoinResult =
  | { ok: true; leaseToken?: string; leaseTtlSec?: number }
  | { ok: false; code: ErrorCode };

export type TickOutcome = {
  deadDetected?: boolean;
  reconnectedExpired?: boolean;
  takeoverGraceExpired?: boolean;
  idleCleared?: boolean;
  pendingExpired?: boolean;
};

interface SlotPeer extends PeerIdentity {
  leaseToken: string;
  leaseExpiry: number;
  lastHeartbeat: number;
  sentUfrag?: string;
  sentCandidates: Set<string>;
}

function randomToken(): string {
  return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

export class SessionSlot {
  state: SlotState = "idle";
  policy: SecondControllerPolicy = "reject";
  private controller: SlotPeer | null = null;
  private agent: SlotPeer | null = null;
  private pending: SlotPeer[] = [];
  private pendingSince = 0;
  private pendingTakeoverFrom: SlotPeer | null = null;
  private takeoverDeadline = 0;
  private lastMediaActivity = 0;
  private disposed = false;

  constructor(
    private now: () => number = () => Date.now() / 1000,
    private tokenGen: () => string = randomToken,
    private audit: (e: AuditEvent) => void = () => {},
  ) {}

  private t(): number {
    return this.now();
  }

  private a(event: AuditEvent["event"], result: AuditEvent["result"], detail?: Record<string, unknown>): void {
    this.audit({ event, result, detail });
  }

  // ---- spec 第一层身份判定（交叉角色）见 classifyAgainst；同角色重复加入（S5）在 join 内优先处理 ----

  join(role: Role, identity: PeerIdentity): JoinResult {
    if (this.disposed) return { ok: false, code: "INVALID_MESSAGE" };
    const t = this.t();

    if (role === "agent") {
      // S5：同房间同角色二次 join（含并发双发）→ DUPLICATE_JOIN（优先于自连判定）
      if (this.agent) {
        this.a("duplicate_join", "deny", { role });
        return { ok: false, code: "DUPLICATE_JOIN" };
      }
      // 交叉角色身份校验（S1/S2/S3）：与 controller 比对
      if (this.controller) {
        const err = this.classifyAgainst(identity, this.controller);
        if (err) {
          this.a(err === "ROLE_CONFLICT" ? "role_conflict" : "self_connection", "deny", { role });
          return { ok: false, code: err };
        }
      }
      this.agent = { ...identity, leaseToken: "", leaseExpiry: 0, lastHeartbeat: t, sentCandidates: new Set() };
      this.lastMediaActivity = t;
      if (this.state === "idle") this.state = "occupied"; // 被控端在线即可被控
      this.a("connect", "allow", { role });
      return { ok: true };
    }

    // controller
    if (this.controller) {
      if (identity.deviceId === this.controller.deviceId) {
        // S5：同设备同角色二次 join（含并发双发）
        this.a("duplicate_join", "deny", { role });
        return { ok: false, code: "DUPLICATE_JOIN" };
      }
      // T2/T3：不同设备的第二台 → 第二台策略
      return this.secondController(identity, t);
    }
    // 交叉角色身份校验（S1/S2/S3）：与 agent 比对
    if (this.agent) {
      const err = this.classifyAgainst(identity, this.agent);
      if (err) {
        this.a(err === "ROLE_CONFLICT" ? "role_conflict" : "self_connection", "deny", { role });
        return { ok: false, code: err };
      }
    }
    if (this.pendingTakeoverFrom) {
      // 接管协商中：新控制端不得直接占用
      this.a("session_occupied", "deny", { takeover_pending: true });
      return { ok: false, code: "SESSION_OCCUPIED" };
    }

    const token = this.tokenGen();
    this.controller = { ...identity, leaseToken: token, leaseExpiry: t + SESSION_PARAMS.leaseTtlSec, lastHeartbeat: t, sentCandidates: new Set() };
    this.state = "occupied";
    this.lastMediaActivity = t;
    this.a("connect", "allow", { role });
    return { ok: true, leaseToken: token, leaseTtlSec: SESSION_PARAMS.leaseTtlSec };
  }

  // spec 第一层身份判定（交叉角色）：指纹相同 → SELF_CONNECTION；deviceId 相同 → 指纹缺失兜底自连 / 指纹不符 → ROLE_CONFLICT
  private classifyAgainst(p: PeerIdentity, other: SlotPeer): ErrorCode | null {
    if (p.fingerprint && other.fingerprint && p.fingerprint === other.fingerprint) {
      return "SELF_CONNECTION";
    }
    if (p.deviceId && other.deviceId && p.deviceId === other.deviceId) {
      if (!p.fingerprint || p.fingerprint === other.fingerprint) return "SELF_CONNECTION";
      return "ROLE_CONFLICT";
    }
    return null;
  }

  private secondController(identity: PeerIdentity, t: number): JoinResult {
    switch (this.policy) {
      case "reject":
      default:
        this.a("session_occupied", "deny", { occupant: this.controller?.deviceNameHash ?? "hash:unknown" });
        return { ok: false, code: "SESSION_OCCUPIED" };
      case "queue":
        this.pending.push({ ...identity, leaseToken: "", leaseExpiry: 0, lastHeartbeat: t, sentCandidates: new Set() });
        this.pendingSince = t;
        this.state = "occupied_pending";
        this.a("session_occupied", "deny", { queued: true });
        return { ok: false, code: "SESSION_OCCUPIED" };
      case "force":
        // 仅后台预授权可触发（T5 越权按拒绝处理）
        this.a("session_occupied", "deny", { preauthorized: false });
        return { ok: false, code: "SESSION_OCCUPIED" };
    }
  }

  // ---- lease / 心跳 ----
  heartbeat(role: Role, identity: PeerIdentity, leaseToken: string): { ok: boolean; leaseTtlSec?: number; code?: ErrorCode } {
    const t = this.t();
    if (role !== "controller" || !this.controller) return { ok: false, code: "INVALID_MESSAGE" };
    if (this.controller.leaseToken !== leaseToken) return { ok: false, code: "UNAUTHORIZED" };
    this.controller.lastHeartbeat = t;
    this.controller.leaseExpiry = t + SESSION_PARAMS.leaseTtlSec;
    return { ok: true, leaseTtlSec: SESSION_PARAMS.leaseTtlSec };
  }

  resumeController(identity: PeerIdentity, leaseToken: string): JoinResult {
    const t = this.t();
    if (this.state !== "reconnecting" || !this.controller) {
      this.a("connect", "deny", { reason: "no_reconnect_window" });
      return { ok: false, code: "SESSION_OCCUPIED" };
    }
    const c = this.controller;
    const sinceDead = t - (c.lastHeartbeat + SESSION_PARAMS.deadThresholdSec);
    if (sinceDead > SESSION_PARAMS.reconnectWindowSec) {
      return { ok: false, code: "SESSION_OCCUPIED" };
    }
    if (c.leaseToken !== leaseToken || c.deviceId !== identity.deviceId) {
      this.a("connect", "deny", { reason: "bad_lease_token" });
      return { ok: false, code: "UNAUTHORIZED" };
    }
    const t2 = this.t();
    c.leaseExpiry = t2 + SESSION_PARAMS.leaseTtlSec;
    c.lastHeartbeat = t2;
    this.state = "occupied";
    this.a("connect", "allow", { resumed: true });
    return { ok: true, leaseToken: c.leaseToken, leaseTtlSec: SESSION_PARAMS.leaseTtlSec };
  }

  // ---- ufrag / ICE 回灌（第一层 1-4）----
  registerUfrag(role: Role, identity: PeerIdentity, ufrag: string): void {
    const peer = role === "controller" ? this.controller : this.agent;
    if (peer && peer.deviceId === identity.deviceId) peer.sentUfrag = ufrag;
  }

  /** A 向 B 发 SDP：若 ufrag 与 B 已登记 ufrag 相同 → 回灌/自连 */
  checkSdp(from: Role, fromIdentity: PeerIdentity, ufrag: string): ErrorCode | null {
    this.registerUfrag(from, fromIdentity, ufrag);
    this.lastMediaActivity = this.t();
    const toPeer = from === "controller" ? this.agent : this.controller;
    if (toPeer && toPeer.sentUfrag && toPeer.sentUfrag === ufrag) {
      this.a("ice_loopback", "deny", { kind: "ufrag_match" });
      return "ICE_LOOPBACK";
    }
    return null;
  }

  checkCandidate(from: Role, fromIdentity: PeerIdentity, candidate: string): ErrorCode | null {
    const fromPeer = from === "controller" ? this.controller : this.agent;
    if (fromPeer && fromIdentity.deviceId === fromPeer.deviceId) fromPeer.sentCandidates.add(candidate);
    this.lastMediaActivity = this.t();
    const toPeer = from === "controller" ? this.agent : this.controller;
    if (toPeer && toPeer.sentCandidates.has(candidate)) {
      this.a("ice_loopback", "deny", { kind: "candidate_echo" });
      return "ICE_LOOPBACK";
    }
    return null;
  }

  // ---- T3 排队处置（托盘三按钮）：同意→接管流程；拒绝→回 OCCUPIED；超时→自动拒绝 ----
  acceptPending(): boolean {
    if (this.pending.length === 0 || !this.agent || !this.controller) return false;
    const first = this.pending.shift()!;
    // 走接管流程（被控端同意 = 授予本次接管权限）
    this.pendingTakeoverFrom = { ...first, leaseToken: "", leaseExpiry: 0, lastHeartbeat: this.t(), sentCandidates: new Set() };
    this.takeoverDeadline = this.t() + SESSION_PARAMS.takeoverGraceSec;
    this.a("session_takeover", "allow", { kind: "queue_accept", graceSec: SESSION_PARAMS.takeoverGraceSec });
    return true;
  }

  denyPending(): boolean {
    if (this.pending.length === 0) return false;
    this.pending = [];
    if (this.state === "occupied_pending") this.state = "occupied"; // 回 OCCUPIED（原会话不受影响）
    this.a("session_occupied", "allow", { kind: "queue_deny" });
    return true;
  }

  expirePending(): boolean {
    const t = this.t();
    // 仅原会话仍存活（occupied_pending）时超时自动拒绝；会话已判死/收尾（reconnecting/terminating）时
    // 不抢在空位准入前清队（T8 排队者按序准入优先）。
    if (
      this.state === "occupied_pending" &&
      this.pending.length > 0 &&
      t - this.pendingSince >= SESSION_PARAMS.pendingDecisionTtlSec
    ) {
      this.pending = [];
      if (this.state === "occupied_pending") this.state = "occupied";
      this.a("session_occupied", "deny", { kind: "queue_timeout", ttlSec: SESSION_PARAMS.pendingDecisionTtlSec });
      return true;
    }
    return false;
  }

  // ---- 接管（T4/T5/T9）----
  takeoverRequest(by: PeerIdentity, preauthorized: boolean, reason: string):
    | { ok: true; oldDeviceNameHash?: string; graceSec: number }
    | { ok: false; code: ErrorCode } {
    if (!this.controller || this.state !== "occupied") {
      if (this.pendingTakeoverFrom) {
        this.a("takeover_conflict", "deny");
        return { ok: false, code: "TAKEOVER_CONFLICT" };
      }
      return { ok: false, code: "SESSION_OCCUPIED" };
    }
    if (this.pendingTakeoverFrom) {
      // T9：已有一台在接管流程中，仅一台成功
      this.a("takeover_conflict", "deny");
      return { ok: false, code: "TAKEOVER_CONFLICT" };
    }
    if (!preauthorized) {
      // T5 越权：按拒绝处理 + 审计
      this.a("session_takeover", "deny", { preauthorized: false, reason });
      return { ok: false, code: "SESSION_OCCUPIED" };
    }
    const t = this.t();
    this.pendingTakeoverFrom = { ...by, leaseToken: "", leaseExpiry: 0, lastHeartbeat: t, sentCandidates: new Set() };
    this.takeoverDeadline = t + SESSION_PARAMS.takeoverGraceSec;
    this.a("session_takeover", "allow", { reason, graceSec: SESSION_PARAMS.takeoverGraceSec });
    return { ok: true, oldDeviceNameHash: this.controller.deviceNameHash, graceSec: SESSION_PARAMS.takeoverGraceSec };
  }

  /** 接管宽限到期/原端确认退出后由 DO 调用：清旧占位，等待新端 join */
  finalizeTakeover(): void {
    this.controller = null;
    this.pendingTakeoverFrom = null;
    this.state = "terminating";
  }

  // ---- 断开 / 空闲 ----
  leave(role: Role, identity: PeerIdentity): { stateAfter: SlotState } {
    const t = this.t();
    if (role === "controller" && this.controller && this.controller.deviceId === identity.deviceId) {
      this.controller = null;
      this.state = "terminating";
    } else if (role === "agent" && this.agent && this.agent.deviceId === identity.deviceId) {
      this.agent = null;
      this.controller = null;
      this.state = "terminating";
    }
    return { stateAfter: this.state };
  }

  /** T11：被控端报告空闲（10min 无输入/画面请求）→ 清房 */
  idleReport(): { cleared: boolean } {
    if (this.state === "occupied" && this.agent) {
      this.a("idle_timeout", "allow", { idleSec: SESSION_PARAMS.idleClearSec });
      this.controller = null;
      this.state = "terminating";
      return { cleared: true };
    }
    return { cleared: false };
  }

  /** TERMINATING → IDLE（清理完成，queue 按序准入） */
  finishTermination(): void {
    if (this.state !== "terminating") return;
    this.state = "idle";
    const next = this.pending.shift();
    if (next && this.agent) {
      const t = this.t();
      const token = this.tokenGen();
      this.controller = { ...next, leaseToken: token, leaseExpiry: t + SESSION_PARAMS.leaseTtlSec, lastHeartbeat: t, sentCandidates: new Set() };
      this.state = "occupied";
      this.a("connect", "allow", { admittedFromQueue: true });
    }
  }

  // ---- 时钟驱动（DO alarm 调用；卡3 用假时钟直接调 tick）----
  tick(): TickOutcome {
    const t = this.t();
    const out: TickOutcome = {};
    // 判死检测在 occupied / occupied_pending 都有效（原会话仍存活，排队/接管协商不阻断判死）
    if ((this.state === "occupied" || this.state === "occupied_pending") && this.controller) {
      const silentFor = t - this.controller.lastHeartbeat;
      if (silentFor >= SESSION_PARAMS.deadThresholdSec) {
        out.deadDetected = true;
        this.state = "reconnecting"; // T6：判死，槽位保留
      }
    }
    if (this.state === "reconnecting" && this.controller) {
      const sinceDead = t - (this.controller.lastHeartbeat + SESSION_PARAMS.deadThresholdSec);
      if (sinceDead >= SESSION_PARAMS.reconnectWindowSec) {
        out.reconnectedExpired = true;
        this.controller = null;
        this.state = "terminating"; // T8：窗口过期
      }
    }
    if (this.pendingTakeoverFrom && this.takeoverDeadline > 0 && t >= this.takeoverDeadline) {
      out.takeoverGraceExpired = true;
      this.finalizeTakeover(); // T4：宽限到期清位
    }
    // T11：媒体空闲清房（心跳不续媒体活跃；连接存活由心跳保证——dead 分支已先行处理死连接）
    if (this.state === "occupied" && this.agent && t - this.lastMediaActivity >= SESSION_PARAMS.idleClearSec) {
      out.idleCleared = this.idleReport().cleared;
    }
    // T3：排队处置超时自动拒绝
    if (this.expirePending()) out.pendingExpired = true;
    if (this.state === "terminating") this.finishTermination();
    return out;
  }

  // ---- 测试/调试视图 ----
  snapshot(): { state: SlotState; controller: boolean; agent: boolean; pendingCount: number; leaseToken?: string } {
    return {
      state: this.state,
      controller: !!this.controller,
      agent: !!this.agent,
      pendingCount: this.pending.length,
      leaseToken: this.controller?.leaseToken,
    };
  }
  controllerPeer(): { deviceId: string; leaseToken: string } | null {
    return this.controller ? { deviceId: this.controller.deviceId, leaseToken: this.controller.leaseToken } : null;
  }
}
