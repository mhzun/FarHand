//! FarHand 共享协议核心（Rust 侧）。
//! 与 Worker 侧 `server/src/room-state.ts` 同构：状态机/参数/错误码以 `docs/contracts.md` 为唯一基准。
//! 红线对齐：spec-防抢连接（5 态 + lease）、spec-防自连接（三层 fail-fast 第一层）。

pub mod errors;
pub mod filesafety;
pub mod frame;
pub mod identity;
pub mod params;
pub mod quality;
pub mod selfconnect;
pub mod session;

pub use errors::ErrorCode;
pub use params::{
    DEAD_THRESHOLD_SEC, HEARTBEAT_INTERVAL_SEC, IDLE_CLEAR_SEC, LEASE_TTL_SEC, RECONNECT_WINDOW_SEC,
    TAKEOVER_GRACE_SEC,
};
pub use session::{Role, SessionSlot, SlotState};
