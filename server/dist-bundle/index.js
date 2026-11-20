var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/room-state.ts
var SESSION_PARAMS = {
  heartbeatIntervalSec: 10,
  leaseTtlSec: 30,
  deadThresholdSec: 45,
  reconnectWindowSec: 15,
  idleClearSec: 600,
  takeoverGraceSec: 3,
  pendingDecisionTtlSec: 60
  // T3 排队处置超时（spec 参数表未列，A-34 保守默认：60s 自动拒绝，待确认）
};
function randomToken() {
  return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}
__name(randomToken, "randomToken");
var SessionSlot = class {
  constructor(now = () => Date.now() / 1e3, tokenGen = randomToken, audit2 = () => {
  }) {
    this.now = now;
    this.tokenGen = tokenGen;
    this.audit = audit2;
  }
  static {
    __name(this, "SessionSlot");
  }
  state = "idle";
  policy = "reject";
  controller = null;
  agent = null;
  pending = [];
  pendingSince = 0;
  pendingTakeoverFrom = null;
  takeoverDeadline = 0;
  lastMediaActivity = 0;
  disposed = false;
  t() {
    return this.now();
  }
  a(event, result, detail) {
    this.audit({ event, result, detail });
  }
  // ---- spec 第一层身份判定（交叉角色）见 classifyAgainst；同角色重复加入（S5）在 join 内优先处理 ----
  join(role, identity) {
    if (this.disposed) return { ok: false, code: "INVALID_MESSAGE" };
    const t = this.t();
    if (role === "agent") {
      if (this.agent) {
        this.a("duplicate_join", "deny", { role });
        return { ok: false, code: "DUPLICATE_JOIN" };
      }
      if (this.controller) {
        const err = this.classifyAgainst(identity, this.controller);
        if (err) {
          this.a(err === "ROLE_CONFLICT" ? "role_conflict" : "self_connection", "deny", { role });
          return { ok: false, code: err };
        }
      }
      this.agent = { ...identity, leaseToken: "", leaseExpiry: 0, lastHeartbeat: t, sentCandidates: /* @__PURE__ */ new Set() };
      this.lastMediaActivity = t;
      if (this.state === "idle") this.state = "occupied";
      this.a("connect", "allow", { role });
      return { ok: true };
    }
    if (this.controller) {
      if (identity.deviceId === this.controller.deviceId) {
        this.a("duplicate_join", "deny", { role });
        return { ok: false, code: "DUPLICATE_JOIN" };
      }
      return this.secondController(identity, t);
    }
    if (this.agent) {
      const err = this.classifyAgainst(identity, this.agent);
      if (err) {
        this.a(err === "ROLE_CONFLICT" ? "role_conflict" : "self_connection", "deny", { role });
        return { ok: false, code: err };
      }
    }
    if (this.pendingTakeoverFrom) {
      this.a("session_occupied", "deny", { takeover_pending: true });
      return { ok: false, code: "SESSION_OCCUPIED" };
    }
    const token = this.tokenGen();
    this.controller = { ...identity, leaseToken: token, leaseExpiry: t + SESSION_PARAMS.leaseTtlSec, lastHeartbeat: t, sentCandidates: /* @__PURE__ */ new Set() };
    this.state = "occupied";
    this.lastMediaActivity = t;
    this.a("connect", "allow", { role });
    return { ok: true, leaseToken: token, leaseTtlSec: SESSION_PARAMS.leaseTtlSec };
  }
  // spec 第一层身份判定（交叉角色）：指纹相同 → SELF_CONNECTION；deviceId 相同 → 指纹缺失兜底自连 / 指纹不符 → ROLE_CONFLICT
  classifyAgainst(p, other) {
    if (p.fingerprint && other.fingerprint && p.fingerprint === other.fingerprint) {
      return "SELF_CONNECTION";
    }
    if (p.deviceId && other.deviceId && p.deviceId === other.deviceId) {
      if (!p.fingerprint || p.fingerprint === other.fingerprint) return "SELF_CONNECTION";
      return "ROLE_CONFLICT";
    }
    return null;
  }
  secondController(identity, t) {
    switch (this.policy) {
      case "reject":
      default:
        this.a("session_occupied", "deny", { occupant: this.controller?.deviceNameHash ?? "hash:unknown" });
        return { ok: false, code: "SESSION_OCCUPIED" };
      case "queue":
        this.pending.push({ ...identity, leaseToken: "", leaseExpiry: 0, lastHeartbeat: t, sentCandidates: /* @__PURE__ */ new Set() });
        this.pendingSince = t;
        this.state = "occupied_pending";
        this.a("session_occupied", "deny", { queued: true });
        return { ok: false, code: "SESSION_OCCUPIED" };
      case "force":
        this.a("session_occupied", "deny", { preauthorized: false });
        return { ok: false, code: "SESSION_OCCUPIED" };
    }
  }
  // ---- lease / 心跳 ----
  heartbeat(role, identity, leaseToken) {
    const t = this.t();
    if (role !== "controller" || !this.controller) return { ok: false, code: "INVALID_MESSAGE" };
    if (this.controller.leaseToken !== leaseToken) return { ok: false, code: "UNAUTHORIZED" };
    this.controller.lastHeartbeat = t;
    this.controller.leaseExpiry = t + SESSION_PARAMS.leaseTtlSec;
    return { ok: true, leaseTtlSec: SESSION_PARAMS.leaseTtlSec };
  }
  resumeController(identity, leaseToken) {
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
  registerUfrag(role, identity, ufrag) {
    const peer = role === "controller" ? this.controller : this.agent;
    if (peer && peer.deviceId === identity.deviceId) peer.sentUfrag = ufrag;
  }
  /** A 向 B 发 SDP：若 ufrag 与 B 已登记 ufrag 相同 → 回灌/自连 */
  checkSdp(from, fromIdentity, ufrag) {
    this.registerUfrag(from, fromIdentity, ufrag);
    this.lastMediaActivity = this.t();
    const toPeer = from === "controller" ? this.agent : this.controller;
    if (toPeer && toPeer.sentUfrag && toPeer.sentUfrag === ufrag) {
      this.a("ice_loopback", "deny", { kind: "ufrag_match" });
      return "ICE_LOOPBACK";
    }
    return null;
  }
  checkCandidate(from, fromIdentity, candidate) {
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
  acceptPending() {
    if (this.pending.length === 0 || !this.agent || !this.controller) return false;
    const first = this.pending.shift();
    this.pendingTakeoverFrom = { ...first, leaseToken: "", leaseExpiry: 0, lastHeartbeat: this.t(), sentCandidates: /* @__PURE__ */ new Set() };
    this.takeoverDeadline = this.t() + SESSION_PARAMS.takeoverGraceSec;
    this.a("session_takeover", "allow", { kind: "queue_accept", graceSec: SESSION_PARAMS.takeoverGraceSec });
    return true;
  }
  denyPending() {
    if (this.pending.length === 0) return false;
    this.pending = [];
    if (this.state === "occupied_pending") this.state = "occupied";
    this.a("session_occupied", "allow", { kind: "queue_deny" });
    return true;
  }
  expirePending() {
    const t = this.t();
    if (this.state === "occupied_pending" && this.pending.length > 0 && t - this.pendingSince >= SESSION_PARAMS.pendingDecisionTtlSec) {
      this.pending = [];
      if (this.state === "occupied_pending") this.state = "occupied";
      this.a("session_occupied", "deny", { kind: "queue_timeout", ttlSec: SESSION_PARAMS.pendingDecisionTtlSec });
      return true;
    }
    return false;
  }
  // ---- 接管（T4/T5/T9）----
  takeoverRequest(by, preauthorized, reason) {
    if (!this.controller || this.state !== "occupied") {
      if (this.pendingTakeoverFrom) {
        this.a("takeover_conflict", "deny");
        return { ok: false, code: "TAKEOVER_CONFLICT" };
      }
      return { ok: false, code: "SESSION_OCCUPIED" };
    }
    if (this.pendingTakeoverFrom) {
      this.a("takeover_conflict", "deny");
      return { ok: false, code: "TAKEOVER_CONFLICT" };
    }
    if (!preauthorized) {
      this.a("session_takeover", "deny", { preauthorized: false, reason });
      return { ok: false, code: "SESSION_OCCUPIED" };
    }
    const t = this.t();
    this.pendingTakeoverFrom = { ...by, leaseToken: "", leaseExpiry: 0, lastHeartbeat: t, sentCandidates: /* @__PURE__ */ new Set() };
    this.takeoverDeadline = t + SESSION_PARAMS.takeoverGraceSec;
    this.a("session_takeover", "allow", { reason, graceSec: SESSION_PARAMS.takeoverGraceSec });
    return { ok: true, oldDeviceNameHash: this.controller.deviceNameHash, graceSec: SESSION_PARAMS.takeoverGraceSec };
  }
  /** 接管宽限到期/原端确认退出后由 DO 调用：清旧占位，等待新端 join */
  finalizeTakeover() {
    this.controller = null;
    this.pendingTakeoverFrom = null;
    this.state = "terminating";
  }
  // ---- 断开 / 空闲 ----
  leave(role, identity) {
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
  idleReport() {
    if (this.state === "occupied" && this.agent) {
      this.a("idle_timeout", "allow", { idleSec: SESSION_PARAMS.idleClearSec });
      this.controller = null;
      this.state = "terminating";
      return { cleared: true };
    }
    return { cleared: false };
  }
  /** TERMINATING → IDLE（清理完成，queue 按序准入） */
  finishTermination() {
    if (this.state !== "terminating") return;
    this.state = "idle";
    const next = this.pending.shift();
    if (next && this.agent) {
      const t = this.t();
      const token = this.tokenGen();
      this.controller = { ...next, leaseToken: token, leaseExpiry: t + SESSION_PARAMS.leaseTtlSec, lastHeartbeat: t, sentCandidates: /* @__PURE__ */ new Set() };
      this.state = "occupied";
      this.a("connect", "allow", { admittedFromQueue: true });
    }
  }
  // ---- 时钟驱动（DO alarm 调用；卡3 用假时钟直接调 tick）----
  tick() {
    const t = this.t();
    const out = {};
    if ((this.state === "occupied" || this.state === "occupied_pending") && this.controller) {
      const silentFor = t - this.controller.lastHeartbeat;
      if (silentFor >= SESSION_PARAMS.deadThresholdSec) {
        out.deadDetected = true;
        this.state = "reconnecting";
      }
    }
    if (this.state === "reconnecting" && this.controller) {
      const sinceDead = t - (this.controller.lastHeartbeat + SESSION_PARAMS.deadThresholdSec);
      if (sinceDead >= SESSION_PARAMS.reconnectWindowSec) {
        out.reconnectedExpired = true;
        this.controller = null;
        this.state = "terminating";
      }
    }
    if (this.pendingTakeoverFrom && this.takeoverDeadline > 0 && t >= this.takeoverDeadline) {
      out.takeoverGraceExpired = true;
      this.finalizeTakeover();
    }
    if (this.state === "occupied" && this.agent && t - this.lastMediaActivity >= SESSION_PARAMS.idleClearSec) {
      out.idleCleared = this.idleReport().cleared;
    }
    if (this.expirePending()) out.pendingExpired = true;
    if (this.state === "terminating") this.finishTermination();
    return out;
  }
  // ---- 测试/调试视图 ----
  snapshot() {
    return {
      state: this.state,
      controller: !!this.controller,
      agent: !!this.agent,
      pendingCount: this.pending.length,
      leaseToken: this.controller?.leaseToken
    };
  }
  controllerPeer() {
    return this.controller ? { deviceId: this.controller.deviceId, leaseToken: this.controller.leaseToken } : null;
  }
};

// src/audit.ts
function audit(category, result, detail) {
  const line = JSON.stringify({
    ts: (/* @__PURE__ */ new Date()).toISOString(),
    category,
    result,
    ...detail
  });
  console.log(`AUDIT ${line}`);
}
__name(audit, "audit");

// src/do/room.ts
var STATE_AFTER = /* @__PURE__ */ new Map([
  ["SELF_CONNECTION", 409],
  ["ROLE_CONFLICT", 409],
  ["ICE_LOOPBACK", 409],
  ["DUPLICATE_JOIN", 409],
  ["SESSION_OCCUPIED", 409],
  ["TAKEOVER_CONFLICT", 409],
  ["PAIR_EXPIRED", 403],
  ["UNAUTHORIZED", 401],
  ["INVALID_MESSAGE", 400]
]);
var RoomDO = class {
  static {
    __name(this, "RoomDO");
  }
  slot;
  sockets = /* @__PURE__ */ new Map();
  // key = `${role}:${deviceId}`
  constructor() {
    this.slot = new SessionSlot(
      () => Date.now() / 1e3,
      () => crypto.randomUUID().replace(/-/g, ""),
      (e) => audit(e.event, e.result, e.detail)
    );
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/join" && request.headers.get("Upgrade") === "websocket") {
      return this.handleJoin(request, url);
    }
    if (url.pathname === "/message" && request.method === "POST") {
      return this.handleMessage(request);
    }
    if (url.pathname === "/state" && request.method === "GET") {
      return Response.json({ ...this.slot.snapshot() });
    }
    return new Response("not found", { status: 404 });
  }
  handleJoin(request, url) {
    const role = url.searchParams.get("role");
    const deviceId = url.searchParams.get("device_id") ?? "";
    const fingerprint = url.searchParams.get("fingerprint") ?? "";
    const deviceNameHash = url.searchParams.get("device_name_hash") ?? void 0;
    if (!role || role !== "controller" && role !== "agent" || !deviceId || !fingerprint) {
      return Response.json({ error: { code: "INVALID_MESSAGE", message: "missing role/device_id/fingerprint" } }, { status: 400 });
    }
    const identity = { deviceId, fingerprint, deviceNameHash };
    const result = this.slot.join(role, identity);
    if (!result.ok) {
      return Response.json({ error: { code: result.code } }, { status: STATE_AFTER.get(result.code) ?? 409 });
    }
    const pair = new WebSocketPair();
    this.sockets.set(`${role}:${deviceId}`, pair[1]);
    pair[1].accept();
    pair[1].send(JSON.stringify({ t: "joined", role, lease_token: result.leaseToken, lease_ttl: result.leaseTtlSec, heartbeat_interval: SESSION_PARAMS.heartbeatIntervalSec }));
    pair[1].addEventListener("close", () => {
      this.slot.leave(role, identity);
      this.sockets.delete(`${role}:${deviceId}`);
    });
    pair[1].addEventListener("message", (ev) => this.onWsMessage(role, identity, String(ev.data), pair[1]));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  onWsMessage(role, identity, raw, ws) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      ws.send(JSON.stringify({ t: "error", code: "INVALID_MESSAGE", message: "not json" }));
      return;
    }
    const t = msg["t"];
    if (t === "heartbeat") {
      const r = this.slot.heartbeat(role, identity, String(msg["lease_token"] ?? ""));
      ws.send(JSON.stringify({ t: r.ok ? "heartbeat_ack" : "error", seq: msg["seq"], ...r.ok ? { lease_ttl: r.leaseTtlSec } : { code: r.code } }));
      return;
    }
    if (t === "sdp_offer" || t === "sdp_answer") {
      const err = this.slot.checkSdp(role, identity, String(msg["ufrag"] ?? ""));
      if (err) {
        ws.send(JSON.stringify({ t: "error", code: err, message: "ufrag loopback" }));
        return;
      }
      this.relay(role, identity, msg);
      return;
    }
    if (t === "ice_candidate") {
      const err = this.slot.checkCandidate(role, identity, String(msg["candidate"] ?? ""));
      if (err) {
        ws.send(JSON.stringify({ t: "error", code: err, message: "candidate echo" }));
        return;
      }
      this.relay(role, identity, msg);
      return;
    }
    if (t === "idle_report") {
      const r = this.slot.idleReport();
      if (r.cleared) {
        this.slot.finishTermination();
        for (const s of this.sockets.values()) {
          s.send(JSON.stringify({ t: "session_terminated", reason: "idle_timeout" }));
        }
      }
      return;
    }
    ws.send(JSON.stringify({ t: "error", code: "INVALID_MESSAGE", message: `unknown type ${t}` }));
  }
  relay(from, identity, msg) {
    const toRole = from === "controller" ? "agent" : "controller";
    for (const [key, ws] of this.sockets) {
      if (key.startsWith(`${toRole}:`)) {
        ws.send(JSON.stringify({ ...msg, from: identity.deviceId }));
      }
    }
  }
  async handleMessage(request) {
    const body = await request.json();
    switch (body.op) {
      case "tick":
        this.slot.tick();
        break;
      case "set_policy":
        this.slot.policy = body.policy;
        break;
      default:
        return Response.json({ error: "unknown op" }, { status: 400 });
    }
    return Response.json({ ...this.slot.snapshot() });
  }
};

// src/do/ratelimit.ts
var RateLimitDO = class {
  static {
    __name(this, "RateLimitDO");
  }
  windows = /* @__PURE__ */ new Map();
  // key = `${category}:${ip}` → 时间戳数组
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/check") {
      return new Response("not found", { status: 404 });
    }
    const body = await request.json();
    if (!body?.category || !body?.ip || !body?.limit || !body?.windowSec) {
      return Response.json({ error: "bad request" }, { status: 400 });
    }
    const now = Date.now() / 1e3;
    const key = `${body.category}:${body.ip}`;
    const arr = (this.windows.get(key) ?? []).filter((ts) => ts > now - body.windowSec);
    const allowed = arr.length < body.limit;
    if (allowed) arr.push(now);
    this.windows.set(key, arr);
    return Response.json({ allowed, remaining: Math.max(0, body.limit - arr.length) });
  }
};

// src/turn.ts
var TURN_TTL_SEC = 12 * 3600;
var TURN_URLS = [
  "turn:turn.cloudflare.com:3478?transport=udp",
  "turn:turn.cloudflare.com:443?transport=udp"
];
var STUN_URLS = ["stun:stun.cloudflare.com:3478"];
async function hmacSha1Base64(apiKey, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(apiKey),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  let bin = "";
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin);
}
__name(hmacSha1Base64, "hmacSha1Base64");
async function handleTurnCredential(request, env, limiter) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: { code: "INVALID_MESSAGE", message: "bad json" } }, { status: 400 });
  }
  if (!body?.room_id || !body?.device_id) {
    return Response.json({ error: { code: "INVALID_MESSAGE", message: "room_id/device_id required" } }, { status: 400 });
  }
  if (!env.TURN_API_KEY) {
    audit("turn_issuance_failed", "deny", { reason: "secret_missing", device_id: body.device_id });
    return Response.json(
      { error: { code: "TURN_BLOCKED", message: "TURN credential issuance unavailable: secret not configured" } },
      { status: 503 }
    );
  }
  const rl = await limiter.check("turn", ip, 5, 60);
  if (!rl.allowed) {
    audit("rate_limited_turn", "deny", { ip });
    return Response.json({
      username: "",
      credential: "",
      ttl: 0,
      ice_servers: [{ urls: STUN_URLS }],
      warning: "RATE_LIMITED_STUN_ONLY"
    });
  }
  const expiry = Math.floor(Date.now() / 1e3) + TURN_TTL_SEC;
  const username = `${expiry}:${crypto.randomUUID().slice(0, 8)}`;
  const credential = await hmacSha1Base64(env.TURN_API_KEY, username);
  audit("turn_issuance", "allow", { device_id: body.device_id, room_id: body.room_id, ttl: TURN_TTL_SEC });
  return Response.json({
    username,
    credential,
    ttl: TURN_TTL_SEC,
    ice_servers: [{ urls: TURN_URLS, username, credential }, { urls: STUN_URLS }]
  });
}
__name(handleTurnCredential, "handleTurnCredential");

// src/admin-auth.ts
var PBKDF2_ITERATIONS = 6e5;
var SALT_BYTES = 16;
var DK_LEN = 32;
async function pbkdf2(password, salt, pepper, iterations) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(password + pepper),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    baseKey,
    DK_LEN * 8
  );
  return new Uint8Array(bits);
}
__name(pbkdf2, "pbkdf2");
function timingSafeEqual(a, b) {
  if (a.length !== b.length) {
    let d = 1;
    for (let i = 0; i < b.length; i++) d |= (b[i] ?? 0) ^ 0;
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
__name(timingSafeEqual, "timingSafeEqual");
function unpackHash(stored) {
  const parts = stored.split("$");
  if (parts.length !== 3) return null;
  const [it, s, h] = parts;
  const salt = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const hash = Uint8Array.from(atob(h), (c) => c.charCodeAt(0));
  return { iterations: parseInt(it, 10), salt, hash };
}
__name(unpackHash, "unpackHash");
async function verifyAdminLogin(password, env) {
  const pepper = env.PBKDF2_PEPPER ?? "";
  const stored = env.ADMIN_PASSWORD_HASH;
  if (stored) {
    const unpacked = unpackHash(stored);
    if (unpacked && unpacked.iterations >= PBKDF2_ITERATIONS) {
      const attempt = await pbkdf2(password, unpacked.salt, pepper, unpacked.iterations);
      const ok = timingSafeEqual(attempt, unpacked.hash);
      audit("login", ok ? "allow" : "deny", { kind: "admin" });
      return { ok, iterationsUsed: unpacked.iterations };
    }
  }
  const fakeSalt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  await pbkdf2(password, fakeSalt, pepper, PBKDF2_ITERATIONS);
  audit("login", "deny", { kind: "admin", reason: "no_account" });
  return { ok: false, iterationsUsed: PBKDF2_ITERATIONS };
}
__name(verifyAdminLogin, "verifyAdminLogin");

// src/index.ts
var LIMITS = { roomPerMin: 10, turnPerMin: 5 };
function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
}
__name(clientIp, "clientIp");
function limiterFor(env, ip) {
  return {
    async check(category, _ip, limit, windowSec) {
      const id = env.LIMITER_DO.idFromName("global");
      const stub = env.LIMITER_DO.get(id);
      const res = await stub.fetch("https://do/check", {
        method: "POST",
        body: JSON.stringify({ category, ip, limit, windowSec })
      });
      return await res.json();
    }
  };
}
__name(limiterFor, "limiterFor");
var index_default = {
  async fetch(request, env) {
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
      const id = env.LIMITER_DO.idFromName("global");
      const stub = env.LIMITER_DO.get(id);
      const precheck = await stub.fetch("https://do/check", {
        method: "POST",
        body: JSON.stringify({ category: "turn_precheck", ip, limit: LIMITS.turnPerMin, windowSec: 60 })
      });
      const pre = await precheck.json();
      const limiterWithPrecheck = {
        async check(category, ip2, limit, windowSec) {
          if (category === "turn" && !pre.allowed) return { allowed: false, remaining: 0 };
          return limiter.check(category, ip2, limit, windowSec);
        }
      };
      return handleTurnCredential(request, env, limiterWithPrecheck);
    }
    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: { code: "INVALID_MESSAGE", message: "bad json" } }, { status: 400 });
      }
      const r = await verifyAdminLogin(String(body?.password ?? ""), env);
      return Response.json(
        { ok: r.ok },
        { status: r.ok ? 200 : 401, headers: r.ok ? { "Set-Cookie": "__Host-farhand_admin=1; HttpOnly; Secure; SameSite=Lax; Path=/" } : {} }
      );
    }
    if (url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/admin")) {
      return Response.json({
        ok: true,
        note: "protected by Cloudflare Access at the edge; configure Access policy for this path (see docs)"
      });
    }
    return Response.json({ error: { code: "INVALID_MESSAGE", message: "not found" } }, { status: 404 });
  }
};
export {
  RateLimitDO,
  RoomDO,
  index_default as default
};
//# sourceMappingURL=index.js.map
