//! 防自连接三层 fail-fast 之协议层（第一层）纯校验函数集。
//! 第二层（信令双键唯一）在 Worker DO；第三层（UI 灰化/自扫检测）在 Flutter/WebView2 端。
use crate::errors::ErrorCode;
use crate::identity::DeviceIdentity;

/// 校验 1：配对指纹自比（本机指纹出现在配对请求/二维码里）。
pub fn check_pairing_self(my: &DeviceIdentity, offered: &DeviceIdentity) -> Result<(), ErrorCode> {
    if my.fingerprint == offered.fingerprint || my.device_id == offered.device_id {
        return Err(ErrorCode::SelfConnection);
    }
    Ok(())
}

/// 校验 2：设备指纹自比（与 1 互为兜底，防指纹字段缺失绕过）。
/// 语义：指纹相同 → SELF_CONNECTION；deviceId 相同且指纹缺失 → SELF_CONNECTION（兜底）；
///      deviceId 相同但指纹不同（冒用）→ ROLE_CONFLICT（由会话层处理）。
pub fn check_device_self(my: &DeviceIdentity, offered: &DeviceIdentity) -> Result<(), ErrorCode> {
    if !offered.fingerprint.is_empty() && offered.fingerprint == my.fingerprint {
        return Err(ErrorCode::SelfConnection);
    }
    if my.device_id == offered.device_id {
        if offered.fingerprint.is_empty() || offered.fingerprint == my.fingerprint {
            return Err(ErrorCode::SelfConnection);
        }
        return Err(ErrorCode::RoleConflict);
    }
    Ok(())
}

/// 校验 3：房间角色冲突（同设备同时占控制/被控两角色）。
pub fn check_role_conflict(existing_roles: &[(&str, &str)], device_id: &str) -> Result<(), ErrorCode> {
    let mine = existing_roles.iter().filter(|(id, _)| *id == device_id).count();
    if mine >= 1 {
        return Err(ErrorCode::RoleConflict);
    }
    Ok(())
}

/// 校验 4：SDP ufrag 互异 + ICE 候选回灌。
pub fn check_ufrag_distinct(mine: &str, incoming: &str) -> Result<(), ErrorCode> {
    if mine == incoming {
        return Err(ErrorCode::IceLoopback);
    }
    Ok(())
}

pub fn check_candidate_echo(mine_sent: &[String], incoming: &str) -> Result<(), ErrorCode> {
    if mine_sent.iter().any(|c| c == incoming) {
        return Err(ErrorCode::IceLoopback);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(did: &str, fp: &str) -> DeviceIdentity {
        DeviceIdentity { device_id: did.into(), fingerprint: fp.into() }
    }

    #[test]
    fn pairing_self_compare_rejects_own_fingerprint() {
        let me = id("a".repeat(24).as_str(), "f".repeat(32).as_str());
        assert_eq!(
            check_pairing_self(&me, &me).err(),
            Some(ErrorCode::SelfConnection)
        );
        let other = id("b".repeat(24).as_str(), "e".repeat(32).as_str());
        assert!(check_pairing_self(&me, &other).is_ok());
    }

    #[test]
    fn device_self_compare_fallback_without_fingerprint_match() {
        let me = id("a".repeat(24).as_str(), "f".repeat(32).as_str());
        // 指纹缺失但 deviceId 命中 → 自连（兜底）
        let nofp = DeviceIdentity { device_id: me.device_id.clone(), fingerprint: String::new() };
        assert_eq!(check_device_self(&me, &nofp).err(), Some(ErrorCode::SelfConnection));
        // deviceId 同但指纹不同 → 冒用 → ROLE_CONFLICT
        let forged = id("a".repeat(24).as_str(), "9".repeat(32).as_str());
        assert_eq!(check_device_self(&me, &forged).err(), Some(ErrorCode::RoleConflict));
    }

    #[test]
    fn ufrag_and_candidate_echo() {
        assert_eq!(check_ufrag_distinct("UA", "UA").err(), Some(ErrorCode::IceLoopback));
        assert!(check_ufrag_distinct("UA", "UB").is_ok());
        let sent = vec!["c1".to_string()];
        assert_eq!(check_candidate_echo(&sent, "c1").err(), Some(ErrorCode::IceLoopback));
        assert!(check_candidate_echo(&sent, "c2").is_ok());
    }
}
