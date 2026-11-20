//! 防抢连接单槽状态机（Rust 侧，与 Worker `room-state.ts` 同构；时钟可注入，测试不真等）。
//! 语义对齐（spec 场景枚举）：
//!   S5 重复加入 = 同设备对同房间同角色的二次 join（含并发双发）→ DUPLICATE_JOIN。
//!   T2 第二台（不同设备）请求控制 → 按"第二台策略" → SESSION_OCCUPIED（默认拒绝）。
//!   T11 空闲清房看"媒体空闲"（无输入/画面请求），心跳只维持连接活性。
use std::collections::HashSet;

use crate::errors::ErrorCode;
use crate::params;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Role {
    Controller,
    Agent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SlotState {
    Idle,
    Occupied,
    OccupiedPending,
    Reconnecting,
    Terminating,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecondControllerPolicy {
    Reject,
    Queue,
    Force,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PeerIdentity {
    pub device_id: String,
    pub fingerprint: String,
    pub device_name_hash: Option<String>,
}

impl PeerIdentity {
    pub fn new(device_id: &str, fingerprint: &str) -> Self {
        Self { device_id: device_id.into(), fingerprint: fingerprint.into(), device_name_hash: None }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AuditEvent {
    pub event: &'static str,
    pub result: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum JoinResult {
    Ok { lease_token: Option<String> },
    Err(ErrorCode),
}

#[derive(Debug, Default, Clone, Copy)]
pub struct TickOutcome {
    pub dead_detected: bool,
    pub reconnect_expired: bool,
    pub takeover_grace_expired: bool,
    pub idle_cleared: bool,
    pub pending_expired: bool,
}

struct SlotPeer {
    identity: PeerIdentity,
    lease_token: String,
    lease_expiry: u64,
    last_heartbeat: u64,
    sent_ufrag: Option<String>,
    sent_candidates: HashSet<String>,
}

impl SlotPeer {
    fn new(identity: PeerIdentity, now: u64, lease_token: Option<String>) -> Self {
        Self {
            identity,
            lease_token: lease_token.unwrap_or_default(),
            lease_expiry: now + params::LEASE_TTL_SEC,
            last_heartbeat: now,
            sent_ufrag: None,
            sent_candidates: HashSet::new(),
        }
    }
}

/// spec 第一层身份判定（交叉角色比对）：
/// 指纹相同 → SELF_CONNECTION（S1/S2）；deviceId 相同 → 指纹缺失兜底自连 / 指纹不符 → ROLE_CONFLICT（S3）。
fn classify_identity(p: &PeerIdentity, other: &PeerIdentity) -> Option<&'static str> {
    if !p.fingerprint.is_empty() && !other.fingerprint.is_empty() && p.fingerprint == other.fingerprint {
        return Some("self_connection");
    }
    if p.device_id == other.device_id {
        if p.fingerprint.is_empty() || p.fingerprint == other.fingerprint {
            return Some("self_connection");
        }
        return Some("role_conflict");
    }
    None
}

pub struct SessionSlot {
    pub state: SlotState,
    pub policy: SecondControllerPolicy,
    now: Box<dyn Fn() -> u64>,
    token_gen: Box<dyn FnMut() -> String>,
    audit: Box<dyn FnMut(AuditEvent)>,
    controller: Option<SlotPeer>,
    agent: Option<SlotPeer>,
    pending: Vec<SlotPeer>,
    pending_since: u64,
    pending_takeover_from: Option<SlotPeer>,
    takeover_deadline: u64,
    last_media_activity: u64,
}

impl SessionSlot {
    pub fn new(
        now: impl Fn() -> u64 + 'static,
        token_gen: impl FnMut() -> String + 'static,
        audit: impl FnMut(AuditEvent) + 'static,
    ) -> Self {
        Self {
            state: SlotState::Idle,
            policy: SecondControllerPolicy::Reject,
            now: Box::new(now),
            token_gen: Box::new(token_gen),
            audit: Box::new(audit),
            controller: None,
            agent: None,
            pending: Vec::new(),
            pending_since: 0,
            pending_takeover_from: None,
            takeover_deadline: 0,
            last_media_activity: 0,
        }
    }

    fn t(&self) -> u64 {
        (self.now)()
    }

    fn a(&mut self, event: &'static str, result: &'static str) {
        (self.audit)(AuditEvent { event, result });
    }

    pub fn join(&mut self, role: Role, identity: PeerIdentity) -> JoinResult {
        let t = self.t();

        match role {
            Role::Agent => {
                // S5：同房间同角色二次 join（含并发双发）→ DUPLICATE_JOIN（优先于自连判定）
                if self.agent.is_some() {
                    self.a("duplicate_join", "deny");
                    return JoinResult::Err(ErrorCode::DuplicateJoin);
                }
                // 交叉角色身份校验（S1/S2/S3）：与 controller 比对
                let classification = self
                    .controller
                    .as_ref()
                    .and_then(|c| classify_identity(&identity, &c.identity));
                if let Some(event) = classification {
                    self.a(event, "deny");
                    return JoinResult::Err(if event == "role_conflict" {
                        ErrorCode::RoleConflict
                    } else {
                        ErrorCode::SelfConnection
                    });
                }
                self.agent = Some(SlotPeer::new(identity, t, None));
                self.last_media_activity = t;
                if self.state == SlotState::Idle {
                    self.state = SlotState::Occupied;
                }
                self.a("connect", "allow");
                JoinResult::Ok { lease_token: None }
            }
            Role::Controller => {
                if self.controller.is_some() {
                    let same_device = self
                        .controller
                        .as_ref()
                        .map(|c| identity.device_id == c.identity.device_id)
                        .unwrap_or(false);
                    if same_device {
                        // S5：同设备同角色二次 join（含并发双发）
                        self.a("duplicate_join", "deny");
                        return JoinResult::Err(ErrorCode::DuplicateJoin);
                    }
                    // T2/T3：不同设备的第二台 → 第二台策略
                    return self.second_controller(identity, t);
                }
                // 交叉角色身份校验（S1/S2/S3）：与 agent 比对
                let classification = self
                    .agent
                    .as_ref()
                    .and_then(|c| classify_identity(&identity, &c.identity));
                if let Some(event) = classification {
                    self.a(event, "deny");
                    return JoinResult::Err(if event == "role_conflict" {
                        ErrorCode::RoleConflict
                    } else {
                        ErrorCode::SelfConnection
                    });
                }
                if self.pending_takeover_from.is_some() {
                    self.a("session_occupied", "deny");
                    return JoinResult::Err(ErrorCode::SessionOccupied);
                }
                let token = (self.token_gen)();
                let peer = SlotPeer::new(identity, t, Some(token.clone()));
                self.controller = Some(peer);
                self.state = SlotState::Occupied;
                self.last_media_activity = t;
                self.a("connect", "allow");
                JoinResult::Ok { lease_token: Some(token) }
            }
        }
    }

    fn second_controller(&mut self, identity: PeerIdentity, t: u64) -> JoinResult {
        match self.policy {
            SecondControllerPolicy::Reject | SecondControllerPolicy::Force => {
                self.a("session_occupied", "deny");
                JoinResult::Err(ErrorCode::SessionOccupied)
            }
            SecondControllerPolicy::Queue => {
                self.pending.push(SlotPeer::new(identity, t, None));
                self.pending_since = t;
                self.state = SlotState::OccupiedPending;
                self.a("session_occupied", "deny");
                JoinResult::Err(ErrorCode::SessionOccupied)
            }
        }
    }

    pub fn heartbeat(&mut self, token: &str) -> Result<u64, ErrorCode> {
        let t = self.t();
        match self.controller.as_mut() {
            Some(c) if c.lease_token == token => {
                c.last_heartbeat = t;
                c.lease_expiry = t + params::LEASE_TTL_SEC;
                Ok(params::LEASE_TTL_SEC)
            }
            Some(_) => Err(ErrorCode::Unauthorized),
            None => Err(ErrorCode::InvalidMessage),
        }
    }

    pub fn resume_controller(&mut self, identity: &PeerIdentity, token: &str) -> JoinResult {
        let t = self.t();
        if self.state != SlotState::Reconnecting {
            self.a("connect", "deny");
            return JoinResult::Err(ErrorCode::SessionOccupied);
        }
        let (lease_ok, dev_ok, since_dead) = {
            let c = self.controller.as_ref().expect("reconnecting keeps controller");
            (
                c.lease_token == token,
                c.identity.device_id == identity.device_id,
                t.saturating_sub(c.last_heartbeat + params::DEAD_THRESHOLD_SEC),
            )
        };
        if since_dead >= params::RECONNECT_WINDOW_SEC {
            return JoinResult::Err(ErrorCode::SessionOccupied);
        }
        if !lease_ok || !dev_ok {
            self.a("connect", "deny");
            return JoinResult::Err(ErrorCode::Unauthorized);
        }
        let t2 = self.t();
        {
            let c = self.controller.as_mut().expect("checked");
            c.lease_expiry = t2 + params::LEASE_TTL_SEC;
            c.last_heartbeat = t2;
        }
        self.state = SlotState::Occupied;
        self.a("connect", "allow");
        JoinResult::Ok { lease_token: Some(token.to_string()) }
    }

    pub fn register_ufrag(&mut self, role: Role, device_id: &str, ufrag: &str) {
        let peer = match role {
            Role::Controller => self.controller.as_mut(),
            Role::Agent => self.agent.as_mut(),
        };
        if let Some(p) = peer {
            if p.identity.device_id == device_id {
                p.sent_ufrag = Some(ufrag.to_string());
            }
        }
    }

    /// A 向 B 发 SDP：ufrag 与 B 已登记 ufrag 相同 → 回灌（S4）。
    pub fn check_sdp(&mut self, from: Role, device_id: &str, ufrag: &str) -> Option<ErrorCode> {
        self.register_ufrag(from, device_id, ufrag);
        self.last_media_activity = self.t();
        let to_peer = match from {
            Role::Controller => self.agent.as_ref(),
            Role::Agent => self.controller.as_ref(),
        };
        if let Some(p) = to_peer {
            if p.sent_ufrag.as_deref() == Some(ufrag) {
                self.a("ice_loopback", "deny");
                return Some(ErrorCode::IceLoopback);
            }
        }
        None
    }

    pub fn check_candidate(&mut self, from: Role, device_id: &str, candidate: &str) -> Option<ErrorCode> {
        let from_peer = match from {
            Role::Controller => self.controller.as_mut(),
            Role::Agent => self.agent.as_mut(),
        };
        if let Some(p) = from_peer {
            if p.identity.device_id == device_id {
                p.sent_candidates.insert(candidate.to_string());
            }
        }
        self.last_media_activity = self.t();
        let to_peer = match from {
            Role::Controller => self.agent.as_ref(),
            Role::Agent => self.controller.as_ref(),
        };
        if let Some(p) = to_peer {
            if p.sent_candidates.contains(candidate) {
                self.a("ice_loopback", "deny");
                return Some(ErrorCode::IceLoopback);
            }
        }
        None
    }

    // ---- T3 排队处置（托盘三按钮）：同意→接管流程；拒绝→回 OCCUPIED；超时→自动拒绝 ----
    pub fn accept_pending(&mut self) -> bool {
        if self.pending.is_empty() || self.agent.is_none() || self.controller.is_none() {
            return false;
        }
        let first = self.pending.remove(0);
        let t = self.t();
        self.pending_takeover_from = Some(SlotPeer::new(first.identity, t, None));
        self.takeover_deadline = t + params::TAKEOVER_GRACE_SEC;
        self.a("session_takeover", "allow");
        true
    }

    pub fn deny_pending(&mut self) -> bool {
        if self.pending.is_empty() {
            return false;
        }
        self.pending.clear();
        if self.state == SlotState::OccupiedPending {
            self.state = SlotState::Occupied;
        }
        self.a("session_occupied", "allow");
        true
    }

    pub fn expire_pending(&mut self) -> bool {
        let t = self.t();
        // 仅原会话仍存活（occupied_pending）时超时自动拒绝；判死/收尾时排队者按序准入优先（T8）。
        if self.state == SlotState::OccupiedPending
            && !self.pending.is_empty()
            && t.saturating_sub(self.pending_since) >= params::PENDING_DECISION_TTL_SEC
        {
            self.pending.clear();
            if self.state == SlotState::OccupiedPending {
                self.state = SlotState::Occupied;
            }
            self.a("session_occupied", "deny");
            true
        } else {
            false
        }
    }

    /// 接管请求：T4 预授权成功 / T5 越权拒绝 / T9 并发冲突。
    pub fn takeover_request(&mut self, by: &PeerIdentity, preauthorized: bool, _reason: &str) -> Result<u64, ErrorCode> {
        if self.controller.is_none() || self.state != SlotState::Occupied {
            if self.pending_takeover_from.is_some() {
                self.a("takeover_conflict", "deny");
                return Err(ErrorCode::TakeoverConflict);
            }
            return Err(ErrorCode::SessionOccupied);
        }
        if self.pending_takeover_from.is_some() {
            self.a("takeover_conflict", "deny");
            return Err(ErrorCode::TakeoverConflict);
        }
        if !preauthorized {
            self.a("session_takeover", "deny");
            return Err(ErrorCode::SessionOccupied);
        }
        let t = self.t();
        self.pending_takeover_from = Some(SlotPeer::new(by.clone(), t, None));
        self.takeover_deadline = t + params::TAKEOVER_GRACE_SEC;
        self.a("session_takeover", "allow");
        Ok(params::TAKEOVER_GRACE_SEC)
    }

    pub fn finalize_takeover(&mut self) {
        self.controller = None;
        self.pending_takeover_from = None;
        self.state = SlotState::Terminating;
    }

    pub fn leave(&mut self, role: Role, device_id: &str) -> SlotState {
        let match_dev = |p: &Option<SlotPeer>| p.as_ref().map(|p| p.identity.device_id.as_str()) == Some(device_id);
        match role {
            Role::Controller => {
                if match_dev(&self.controller) {
                    self.controller = None;
                    self.state = SlotState::Terminating;
                }
            }
            Role::Agent => {
                if match_dev(&self.agent) {
                    self.agent = None;
                    self.controller = None;
                    self.state = SlotState::Terminating;
                }
            }
        }
        self.state
    }

    /// T11：被控端报告空闲（10min 无输入/画面请求）→ 清房。
    pub fn idle_report(&mut self) -> bool {
        if self.state == SlotState::Occupied && self.agent.is_some() {
            self.a("idle_timeout", "allow");
            self.controller = None;
            self.state = SlotState::Terminating;
            true
        } else {
            false
        }
    }

    /// TERMINATING → IDLE；排队者按序准入（T8，FIFO）。
    pub fn finish_termination(&mut self) {
        if self.state != SlotState::Terminating {
            return;
        }
        self.state = SlotState::Idle;
        if self.pending.is_empty() {
            return;
        }
        let next = self.pending.remove(0);
        if self.agent.is_some() {
            let t = self.t();
            let token = (self.token_gen)();
            let mut p = next;
            p.lease_token = token;
            p.lease_expiry = t + params::LEASE_TTL_SEC;
            p.last_heartbeat = t;
            self.controller = Some(p);
            self.state = SlotState::Occupied;
            self.a("connect", "allow");
        }
    }

    /// 时钟驱动（agent 定时器调用；测试直接调 tick 不真等）。
    pub fn tick(&mut self) -> TickOutcome {
        let t = self.t();
        let mut out = TickOutcome::default();
        // 判死检测在 occupied / occupied_pending 都有效（排队/接管协商不阻断判死）
        if (self.state == SlotState::Occupied || self.state == SlotState::OccupiedPending)
            && self.controller.is_some()
        {
            let c = self.controller.as_ref().expect("checked");
            if t.saturating_sub(c.last_heartbeat) >= params::DEAD_THRESHOLD_SEC {
                out.dead_detected = true;
                self.state = SlotState::Reconnecting; // T6
            }
        }
        if self.state == SlotState::Reconnecting {
            if let Some(c) = self.controller.as_ref() {
                let since_dead = t.saturating_sub(c.last_heartbeat + params::DEAD_THRESHOLD_SEC);
                if since_dead >= params::RECONNECT_WINDOW_SEC {
                    out.reconnect_expired = true;
                    self.controller = None;
                    self.state = SlotState::Terminating; // T8
                }
            }
        }
        if self.pending_takeover_from.is_some() && self.takeover_deadline > 0 && t >= self.takeover_deadline {
            out.takeover_grace_expired = true;
            self.finalize_takeover(); // T4 宽限到期清位
        }
        // T11：媒体空闲清房（心跳不续媒体活跃）
        if self.state == SlotState::Occupied
            && self.agent.is_some()
            && t.saturating_sub(self.last_media_activity) >= params::IDLE_CLEAR_SEC
        {
            out.idle_cleared = self.idle_report();
        }
        // T3：排队处置超时自动拒绝
        if self.expire_pending() {
            out.pending_expired = true;
        }
        if self.state == SlotState::Terminating {
            self.finish_termination();
        }
        out
    }

    pub fn has_controller(&self) -> bool {
        self.controller.is_some()
    }
    pub fn has_agent(&self) -> bool {
        self.agent.is_some()
    }
    pub fn lease_token(&self) -> Option<&str> {
        self.controller.as_ref().map(|c| c.lease_token.as_str())
    }
    pub fn pending_len(&self) -> usize {
        self.pending.len()
    }
}

#[cfg(test)]
mod tests;
