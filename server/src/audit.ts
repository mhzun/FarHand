// 审计日志：结构化 JSON 单行（Workers Logs 承载）。
// 七类事件：login / pair / connect / file_transfer / power_event / session_takeover / turn_issuance
// （总纲）；自连/冲突等失败事件复用对应大类并带 result:"deny"。
export type AuditCategory =
  | "login"
  | "pair"
  | "connect"
  | "file_transfer"
  | "power_event"
  | "session_takeover"
  | "turn_issuance"
  | "self_connection"
  | "role_conflict"
  | "ice_loopback"
  | "duplicate_join"
  | "session_occupied"
  | "takeover_conflict"
  | "idle_timeout"
  | "rate_limited_room"
  | "rate_limited_turn"
  | "turn_issuance_failed"
  | "invalid_message";

export function audit(category: AuditCategory, result: "allow" | "deny", detail?: Record<string, unknown>): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    category,
    result,
    ...detail,
  });
  console.log(`AUDIT ${line}`);
}
