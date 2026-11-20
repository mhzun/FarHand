// 房间 DO：把纯状态机 SessionSlot 接到 WebSocket + HTTP 上。
// join 前置校验失败 → HTTP 4xx + {error:{code}}（S5 的 409 DUPLICATE_JOIN 即此路径）。
// 连接后消息：sdp/ice（ufrag 回灌校验）、heartbeat（lease 续租）、idle_report（T11）。
import { SessionSlot, SESSION_PARAMS, type PeerIdentity, type Role } from "../room-state";
import { audit, type AuditCategory } from "../audit";

const STATE_AFTER = new Map<string, number>([
  ["SELF_CONNECTION", 409],
  ["ROLE_CONFLICT", 409],
  ["ICE_LOOPBACK", 409],
  ["DUPLICATE_JOIN", 409],
  ["SESSION_OCCUPIED", 409],
  ["TAKEOVER_CONFLICT", 409],
  ["PAIR_EXPIRED", 403],
  ["UNAUTHORIZED", 401],
  ["INVALID_MESSAGE", 400],
]);

export class RoomDO {
  private slot: SessionSlot;
  private sockets = new Map<string, WebSocket>(); // key = `${role}:${deviceId}`

  constructor() {
    this.slot = new SessionSlot(
      () => Date.now() / 1000,
      () => crypto.randomUUID().replace(/-/g, ""),
      (e) => audit(e.event as AuditCategory, e.result, e.detail),
    );
  }

  async fetch(request: Request): Promise<Response> {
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

  private handleJoin(request: Request, url: URL): Response {
    const role = url.searchParams.get("role") as Role | null;
    const deviceId = url.searchParams.get("device_id") ?? "";
    const fingerprint = url.searchParams.get("fingerprint") ?? "";
    const deviceNameHash = url.searchParams.get("device_name_hash") ?? undefined;
    if (!role || (role !== "controller" && role !== "agent") || !deviceId || !fingerprint) {
      return Response.json({ error: { code: "INVALID_MESSAGE", message: "missing role/device_id/fingerprint" } }, { status: 400 });
    }
    const identity: PeerIdentity = { deviceId, fingerprint, deviceNameHash };
    const result = this.slot.join(role, identity);
    if (!result.ok) {
      return Response.json({ error: { code: result.code } }, { status: STATE_AFTER.get(result.code) ?? 409 });
    }
    const pair = new WebSocketPair();
    this.sockets.set(`${role}:${deviceId}`, pair[1]);
    (pair[1] as WebSocket & { accept(): void }).accept();
    pair[1].send(JSON.stringify({ t: "joined", role, lease_token: result.leaseToken, lease_ttl: result.leaseTtlSec, heartbeat_interval: SESSION_PARAMS.heartbeatIntervalSec }));
    pair[1].addEventListener("close", () => {
      this.slot.leave(role, identity);
      this.sockets.delete(`${role}:${deviceId}`);
    });
    pair[1].addEventListener("message", (ev) => this.onWsMessage(role, identity, String((ev as MessageEvent).data), pair[1]));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private onWsMessage(role: Role, identity: PeerIdentity, raw: string, ws: WebSocket): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      ws.send(JSON.stringify({ t: "error", code: "INVALID_MESSAGE", message: "not json" }));
      return;
    }
    const t = msg["t"];
    if (t === "heartbeat") {
      const r = this.slot.heartbeat(role, identity, String(msg["lease_token"] ?? ""));
      ws.send(JSON.stringify({ t: r.ok ? "heartbeat_ack" : "error", seq: msg["seq"], ...(r.ok ? { lease_ttl: r.leaseTtlSec } : { code: r.code }) }));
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

  private relay(from: Role, identity: PeerIdentity, msg: Record<string, unknown>): void {
    const toRole: Role = from === "controller" ? "agent" : "controller";
    for (const [key, ws] of this.sockets) {
      if (key.startsWith(`${toRole}:`)) {
        ws.send(JSON.stringify({ ...msg, from: identity.deviceId }));
      }
    }
  }

  private async handleMessage(request: Request): Promise<Response> {
    // 测试/管理用最小状态视图（state query 亦可用）；POST body 直驱 slot（供无 WS 测试）。
    const body = (await request.json()) as { op: string; [k: string]: unknown };
    switch (body.op) {
      case "tick":
        this.slot.tick();
        break;
      case "set_policy":
        this.slot.policy = body.policy as "reject" | "queue" | "force";
        break;
      default:
        return Response.json({ error: "unknown op" }, { status: 400 });
    }
    return Response.json({ ...this.slot.snapshot() });
  }
}
