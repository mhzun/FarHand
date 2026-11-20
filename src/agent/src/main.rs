//! FarHand 被控端服务（骨架）。
//! 可运行：--version / --init（初始化目录+身份+信任库）/ 默认打印帮助并演示会话槽接管校验。
//! 采集/注入/信令网络栈的真实联调需真机与集成（RUNLOG 登记 BLOCKED 项）。
mod capture;
mod inject;
mod paths;
mod trust;

use farhand_protocol::identity::{generate_identity, DeviceIdentity};
use farhand_protocol::session::{Role, SessionSlot, SlotState};
use std::path::PathBuf;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(|s| s.as_str()) {
        Some("--version") => {
            println!("farhand-agent {}", env!("CARGO_PKG_VERSION"));
        }
        Some("--init") => {
            let base = paths::service_data_dir();
            std::fs::create_dir_all(paths::files_inbox_dir(&base)).expect("create data dirs");
            let (sk, id) = generate_identity();
            let key_path = base.join("identity.key");
            std::fs::write(&key_path, sk.to_bytes()).expect("write identity key");
            let ts = trust::TrustStore::default();
            ts.save(&trust_path(&base)).expect("write trust store");
            println!("initialized at {}", base.display());
            println!("device_id={}", id.device_id);
            println!("device_id_grouped={}", farhand_protocol::identity::display_grouped(&id.device_id));
            println!("fingerprint={}", id.fingerprint);
        }
        Some("--demo-slot") => {
            // 自检：本地会话槽一次占用→释放（不依赖网络/凭据，可自动化验证协议逻辑接线）
            use farhand_protocol::session::{JoinResult, PeerIdentity};
            let mut slot = SessionSlot::new(
                || 0,
                || "local-token".into(),
                |_| {},
            );
            let a = demo_identity("agent");
            let c = demo_identity("controller");
            let a_peer = PeerIdentity::new(&a.device_id, &a.fingerprint);
            let c_peer = PeerIdentity::new(&c.device_id, &c.fingerprint);
            slot.join(Role::Agent, a_peer);
            let joined = slot.join(Role::Controller, c_peer);
            assert!(matches!(joined, JoinResult::Ok { .. }));
            assert_eq!(slot.state, SlotState::Occupied);
            slot.leave(Role::Controller, &c.device_id);
            assert_eq!(slot.state, SlotState::Terminating);
            slot.finish_termination();
            assert_eq!(slot.state, SlotState::Idle);
            println!("slot demo OK");
        }
        _ => {
            println!("farhand-agent {} — 被控端服务", env!("CARGO_PKG_VERSION"));
            println!("用法: farhand-agent [--version | --init | --demo-slot]");
        }
    }
}

fn trust_path(base: &std::path::Path) -> PathBuf {
    base.join("trust.json")
}

fn demo_identity(_role: &str) -> DeviceIdentity {
    let (_sk, id) = generate_identity();
    id
}
