//! 错误码（docs/contracts.md §0 唯一基准；与两个连接 spec、Worker 侧一致）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorCode {
    SelfConnection,
    RoleConflict,
    IceLoopback,
    DuplicateJoin,
    SessionOccupied,
    SessionPreempted,
    TakeoverConflict,
    PairExpired,
    InvalidMessage,
    Unauthorized,
    TurnBlocked,
    RateLimited,
}

impl ErrorCode {
    /// 线上传输用的大写下划线码（契约文本原样）。
    pub fn as_str(&self) -> &'static str {
        match self {
            ErrorCode::SelfConnection => "SELF_CONNECTION",
            ErrorCode::RoleConflict => "ROLE_CONFLICT",
            ErrorCode::IceLoopback => "ICE_LOOPBACK",
            ErrorCode::DuplicateJoin => "DUPLICATE_JOIN",
            ErrorCode::SessionOccupied => "SESSION_OCCUPIED",
            ErrorCode::SessionPreempted => "SESSION_PREEMPTED",
            ErrorCode::TakeoverConflict => "TAKEOVER_CONFLICT",
            ErrorCode::PairExpired => "PAIR_EXPIRED",
            ErrorCode::InvalidMessage => "INVALID_MESSAGE",
            ErrorCode::Unauthorized => "UNAUTHORIZED",
            ErrorCode::TurnBlocked => "TURN_BLOCKED",
            ErrorCode::RateLimited => "RATE_LIMITED",
        }
    }
}
