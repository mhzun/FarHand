//! 设备身份：Ed25519 公钥 → 设备ID（前 12 字节 = 24 hex，A-18/A-30 待确认口径）+ 指纹（SHA-256 前 16 字节 hex）。
use ed25519_dalek::SigningKey;
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceIdentity {
    pub device_id: String,   // 24 hex
    pub fingerprint: String, // 32 hex
}

pub fn fingerprint_from_public_key(pubkey: &[u8]) -> String {
    let d = Sha256::digest(pubkey);
    hex_encode(&d[..16])
}

pub fn device_id_from_public_key(pubkey: &[u8]) -> String {
    hex_encode(&pubkey[..12])
}

pub fn identity_from_public_key(pubkey: &[u8]) -> DeviceIdentity {
    DeviceIdentity {
        device_id: device_id_from_public_key(pubkey),
        fingerprint: fingerprint_from_public_key(pubkey),
    }
}

/// 生成新设备身份（配对首次运行）。密钥存储由被控端负责（%ProgramData%\FarHand，绝不进 git）。
pub fn generate_identity() -> (SigningKey, DeviceIdentity) {
    let mut secret = [0u8; 32];
    rand::RngCore::fill_bytes(&mut rand::thread_rng(), &mut secret);
    let sk = SigningKey::from_bytes(&secret);
    let id = identity_from_public_key(sk.verifying_key().as_bytes());
    (sk, id)
}

pub fn hex_encode(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

/// 24hex 连续格式 → 6 段×4 位分段显示（同值，A-18）。
pub fn display_grouped(device_id: &str) -> String {
    assert_eq!(device_id.len(), 24, "device_id must be 24 hex chars");
    (0..6)
        .map(|i| &device_id[i * 4..i * 4 + 4])
        .collect::<Vec<_>>()
        .join("-")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_id_is_first_12_bytes_of_pubkey() {
        let (sk, id) = generate_identity();
        let vk = sk.verifying_key();
        let pk = vk.as_bytes();
        assert_eq!(id.device_id, hex_encode(&pk[..12]));
        assert_eq!(id.device_id.len(), 24);
        assert_eq!(id.fingerprint.len(), 32);
        // 同一公钥重算一致
        assert_eq!(identity_from_public_key(pk), id);
    }

    #[test]
    fn grouped_display_same_value() {
        let id = "0123456789abcdef01234567";
        assert_eq!(display_grouped(id), "0123-4567-89ab-cdef-0123-4567");
    }
}
