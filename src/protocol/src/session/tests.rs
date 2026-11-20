//! T1–T11（spec-防抢连接）与 S1–S4 协议层（spec-防自连接）Rust 侧用例。假时钟，不真等。
use super::*;

#[derive(Clone)]
struct Clock(std::sync::Arc<std::sync::Mutex<u64>>);
impl Clock {
    fn now(&self) -> u64 {
        *self.0.lock().unwrap()
    }
    fn warp(&self, sec: u64) {
        *self.0.lock().unwrap() += sec;
    }
}

#[derive(Clone, Default)]
struct AuditLog(std::sync::Arc<std::sync::Mutex<Vec<AuditEvent>>>);
impl AuditLog {
    fn push(&self, e: AuditEvent) {
        self.0.lock().unwrap().push(e);
    }
    fn contains(&self, event: &str, result: &str) -> bool {
        self.0
            .lock()
            .unwrap()
            .iter()
            .any(|a| a.event == event && a.result == result)
    }
}

fn fixture(policy: SecondControllerPolicy) -> (SessionSlot, Clock, AuditLog) {
    let clock = Clock(std::sync::Arc::new(std::sync::Mutex::new(1000u64)));
    let audits = AuditLog::default();
    let c = clock.clone();
    let a = audits.clone();
    let mut n = 0u32;
    let mut slot = SessionSlot::new(
        move || c.now(),
        move || {
            n += 1;
            format!("tok-{n}")
        },
        move |e| a.push(e),
    );
    slot.policy = policy;
    (slot, clock, audits)
}

fn ident(id: &str, fp: &str) -> PeerIdentity {
    PeerIdentity::new(id, fp)
}

const DID_A: &str = "aaaaaaaaaaaaaaaaaaaaaaaa";
const DID_B: &str = "bbbbbbbbbbbbbbbbbbbbbbbb";
const DID_C: &str = "cccccccccccccccccccccccc";
const FP_A: &str = "ffffffffffffffffffffffffffffffff";
const FP_B: &str = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const FP_C: &str = "dddddddddddddddddddddddddddddddd";

#[test]
fn t1_first_join_occupies_and_issues_lease() {
    let (mut slot, _clock, _a) = fixture(SecondControllerPolicy::Reject);
    assert!(matches!(slot.join(Role::Agent, ident(DID_A, FP_A)), JoinResult::Ok { .. }));
    let j = slot.join(Role::Controller, ident(DID_B, FP_B));
    let token = match j {
        JoinResult::Ok { lease_token: Some(t) } => t,
        other => panic!("expected lease, got {other:?}"),
    };
    assert_eq!(slot.lease_token().unwrap(), token);
    assert_eq!(slot.state, SlotState::Occupied);
}

#[test]
fn t2_second_controller_rejected_by_default() {
    let (mut slot, _clock, a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    assert_eq!(
        slot.join(Role::Controller, ident(DID_C, FP_C)),
        JoinResult::Err(ErrorCode::SessionOccupied)
    );
    assert!(slot.has_controller());
    assert!(a.contains("session_occupied", "deny"));
}

#[test]
fn t3_pending_decision_three_branches() {
    // 拒绝分支：清队回 OCCUPIED
    let (mut slot, _clock, _a) = fixture(SecondControllerPolicy::Queue);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    slot.join(Role::Controller, ident(DID_C, FP_C));
    assert_eq!(slot.pending_len(), 1);
    assert!(slot.deny_pending());
    assert_eq!(slot.state, SlotState::Occupied);
    assert_eq!(slot.pending_len(), 0);

    // 同意分支：进入接管流程（3s 宽限 → 旧清位 → 新建立）
    let (mut s2, clock2, _a2) = fixture(SecondControllerPolicy::Queue);
    s2.join(Role::Agent, ident(DID_A, FP_A));
    s2.join(Role::Controller, ident(DID_B, FP_B));
    s2.join(Role::Controller, ident(DID_C, FP_C));
    assert!(s2.accept_pending());
    clock2.warp(3);
    assert!(s2.tick().takeover_grace_expired);
    s2.tick();
    assert!(matches!(s2.join(Role::Controller, ident(DID_C, FP_C)), JoinResult::Ok { .. }));
    assert_eq!(s2.state, SlotState::Occupied);

    // 超时分支：60s 无处置（心跳保活）→ 自动拒绝回 OCCUPIED
    let (mut s3, clock3, a3) = fixture(SecondControllerPolicy::Queue);
    s3.join(Role::Agent, ident(DID_A, FP_A));
    let tok3 = match s3.join(Role::Controller, ident(DID_B, FP_B)) {
        JoinResult::Ok { lease_token: Some(t) } => t,
        o => panic!("{o:?}"),
    };
    s3.join(Role::Controller, ident(DID_C, FP_C));
    for _ in 0..6 {
        clock3.warp(10);
        s3.heartbeat(&tok3).unwrap();
    }
    assert!(s3.tick().pending_expired);
    assert_eq!(s3.state, SlotState::Occupied);
    assert_eq!(s3.pending_len(), 0);
    assert!(a3.contains("session_occupied", "deny"));
}

#[test]
fn t4_preauthorized_takeover_flow() {
    let (mut slot, clock, _a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    let grace = slot.takeover_request(&ident(DID_C, FP_C), true, "support_request").unwrap();
    assert_eq!(grace, 3);
    clock.warp(3);
    let out = slot.tick();
    assert!(out.takeover_grace_expired);
    slot.tick(); // terminating → idle
    assert!(matches!(slot.join(Role::Controller, ident(DID_C, FP_C)), JoinResult::Ok { .. }));
    assert_eq!(slot.state, SlotState::Occupied);
}

#[test]
fn t5_unauthorized_takeover_denied_with_audit() {
    let (mut slot, _clock, a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    assert_eq!(
        slot.takeover_request(&ident(DID_C, FP_C), false, "support_request"),
        Err(ErrorCode::SessionOccupied)
    );
    assert_eq!(slot.state, SlotState::Occupied);
    assert!(a.contains("session_takeover", "deny"));
}

#[test]
fn t6_heartbeat_timeout_marks_reconnecting() {
    let (mut slot, clock, _a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    clock.warp(45);
    let out = slot.tick();
    assert!(out.dead_detected);
    assert_eq!(slot.state, SlotState::Reconnecting);
}

#[test]
fn t7_resume_within_window() {
    let (mut slot, clock, _a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    let token = match slot.join(Role::Controller, ident(DID_B, FP_B)) {
        JoinResult::Ok { lease_token: Some(t) } => t,
        o => panic!("{o:?}"),
    };
    clock.warp(45);
    slot.tick();
    clock.warp(5);
    assert!(matches!(
        slot.resume_controller(&ident(DID_B, FP_B), &token),
        JoinResult::Ok { .. }
    ));
    assert_eq!(slot.state, SlotState::Occupied);
}

#[test]
fn t8_window_expiry_then_queue_admission() {
    let (mut slot, clock, a) = fixture(SecondControllerPolicy::Queue);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    assert_eq!(
        slot.join(Role::Controller, ident(DID_C, FP_C)),
        JoinResult::Err(ErrorCode::SessionOccupied)
    );
    assert_eq!(slot.pending_len(), 1);
    clock.warp(45);
    slot.tick(); // 判死 → reconnecting
    clock.warp(15);
    slot.tick(); // 窗口过期 → terminating
    slot.tick(); // → idle + 排队者按序准入
    assert_eq!(slot.state, SlotState::Occupied);
    assert_eq!(slot.pending_len(), 0);
    assert!(a.contains("connect", "allow"));
}

#[test]
fn t9_concurrent_takeover_only_one_wins() {
    let (mut slot, _clock, a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    assert!(slot.takeover_request(&ident(DID_C, FP_C), true, "r1").is_ok());
    assert_eq!(
        slot.takeover_request(&ident(DID_B, FP_B), true, "r2"),
        Err(ErrorCode::TakeoverConflict)
    );
    assert!(a.contains("takeover_conflict", "deny"));
}

#[test]
fn t10_normal_disconnect_and_lease_invalidation() {
    let (mut slot, _clock, _a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    let old_token = match slot.join(Role::Controller, ident(DID_B, FP_B)) {
        JoinResult::Ok { lease_token: Some(t) } => t,
        o => panic!("{o:?}"),
    };
    slot.leave(Role::Controller, DID_B);
    assert_eq!(slot.state, SlotState::Terminating);
    slot.tick();
    assert_eq!(slot.state, SlotState::Idle);
    slot.join(Role::Controller, ident(DID_B, FP_B));
    assert_eq!(slot.heartbeat(&old_token), Err(ErrorCode::Unauthorized));
}

#[test]
fn t11_idle_clear_with_audit() {
    let (mut slot, clock, a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    let token = match slot.join(Role::Controller, ident(DID_B, FP_B)) {
        JoinResult::Ok { lease_token: Some(t) } => t,
        o => panic!("{o:?}"),
    };
    // 心跳维持连接活性 10 分钟（每 10s 一次），但无任何媒体活动 → 媒体空闲 600s 触发清房
    for _ in 0..60 {
        clock.warp(10);
        slot.heartbeat(&token).unwrap();
    }
    let out = slot.tick();
    assert!(out.idle_cleared);
    slot.tick();
    assert_eq!(slot.state, SlotState::Idle);
    assert!(a.contains("idle_timeout", "allow"));
}

#[test]
fn s2_same_fingerprint_join_is_self_connection() {
    let (mut slot, _clock, a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    assert_eq!(
        slot.join(Role::Controller, ident(DID_B, FP_A)),
        JoinResult::Err(ErrorCode::SelfConnection)
    );
    assert!(!slot.has_controller());
    assert!(a.contains("self_connection", "deny"));
}

#[test]
fn s3_same_device_id_occupying_both_roles_is_role_conflict() {
    let (mut slot, _clock, a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    let fp_other: String = "9".repeat(32);
    assert_eq!(
        slot.join(Role::Controller, ident(DID_A, &fp_other)),
        JoinResult::Err(ErrorCode::RoleConflict)
    );
    // 反序：先控制后被控
    let (mut s2, _c2, _a2) = fixture(SecondControllerPolicy::Reject);
    s2.join(Role::Controller, ident(DID_A, FP_A));
    let fp_other2: String = "8".repeat(32);
    assert_eq!(
        s2.join(Role::Agent, ident(DID_A, &fp_other2)),
        JoinResult::Err(ErrorCode::RoleConflict)
    );
    assert!(a.contains("role_conflict", "deny"));
}

#[test]
fn s4_ufrag_match_and_candidate_echo_are_ice_loopback() {
    let (mut slot, _clock, _a) = fixture(SecondControllerPolicy::Reject);
    slot.join(Role::Agent, ident(DID_A, FP_A));
    slot.join(Role::Controller, ident(DID_B, FP_B));
    assert_eq!(slot.check_sdp(Role::Controller, DID_B, "UA"), None);
    assert_eq!(slot.check_sdp(Role::Agent, DID_A, "UA"), Some(ErrorCode::IceLoopback));
    assert_eq!(slot.check_candidate(Role::Controller, DID_B, "candidate:1"), None);
    assert_eq!(slot.check_candidate(Role::Agent, DID_A, "candidate:1"), Some(ErrorCode::IceLoopback));
}
