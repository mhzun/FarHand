//! 会话参数唯一口径（与 spec-防抢连接 参数表一致；与 Worker `room-state.ts` 四处同步）。
pub const HEARTBEAT_INTERVAL_SEC: u64 = 10; // 心跳/续租间隔
pub const LEASE_TTL_SEC: u64 = 30; // lease TTL，每次续租刷新
pub const DEAD_THRESHOLD_SEC: u64 = 45; // 连续 45s 无心跳判死（≥3 次心跳丢失 + 宽限）
pub const RECONNECT_WINDOW_SEC: u64 = 15; // 判死后槽位保留窗口
pub const IDLE_CLEAR_SEC: u64 = 600; // 连接存活但无输入/画面请求 10min 清房
pub const TAKEOVER_GRACE_SEC: u64 = 3; // 接管优雅退出
/// T3 排队处置超时（spec 参数表未列，A-34 保守默认：60s 自动拒绝，待确认）。
pub const PENDING_DECISION_TTL_SEC: u64 = 60;

// 一致性推导（spec 参数一致性说明，见 docs/session-state-machine.md）：
// heartbeat(10) < lease_ttl(30) < dead_threshold(45) < idle_clear(600)；takeover_grace(3) < dead_threshold。
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn param_consistency_chain() {
        assert!(HEARTBEAT_INTERVAL_SEC < LEASE_TTL_SEC);
        assert!(LEASE_TTL_SEC < DEAD_THRESHOLD_SEC);
        assert!(DEAD_THRESHOLD_SEC < IDLE_CLEAR_SEC);
        assert!(TAKEOVER_GRACE_SEC < DEAD_THRESHOLD_SEC);
    }
}
