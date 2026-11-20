//! DataChannel 16 字节定长帧头编解码（docs/contracts.md §3.1 唯一基准）。
//! magic "FH"(2) + version(1) + type(1) + flags(1) + reserved(3) + len(4 LE) + seq(4 LE)。
use crate::errors::ErrorCode;

pub const MAGIC: [u8; 2] = [0x46, 0x48]; // "FH"
pub const VERSION: u8 = 0x01;
pub const HEADER_LEN: usize = 16;
pub const MAX_PAYLOAD: usize = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameType {
    Video = 0x01,
    Audio = 0x02,
    Input = 0x03,
    FileChunk = 0x04,
    Control = 0x05,
    SelfCheck = 0x06,
}

impl FrameType {
    pub fn from_u8(v: u8) -> Option<Self> {
        Some(match v {
            0x01 => FrameType::Video,
            0x02 => FrameType::Audio,
            0x03 => FrameType::Input,
            0x04 => FrameType::FileChunk,
            0x05 => FrameType::Control,
            0x06 => FrameType::SelfCheck,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub ftype: FrameType,
    pub flags: u8,
    pub seq: u32,
    pub payload: Vec<u8>,
}

pub fn encode(f: &Frame) -> Result<Vec<u8>, ErrorCode> {
    if f.payload.len() > MAX_PAYLOAD {
        return Err(ErrorCode::InvalidMessage);
    }
    let mut out = Vec::with_capacity(HEADER_LEN + f.payload.len());
    out.extend_from_slice(&MAGIC);
    out.push(VERSION);
    out.push(f.ftype as u8);
    out.push(f.flags);
    out.extend_from_slice(&[0u8; 3]); // reserved
    out.extend_from_slice(&(f.payload.len() as u32).to_le_bytes());
    out.extend_from_slice(&f.seq.to_le_bytes());
    out.extend_from_slice(&f.payload);
    Ok(out)
}

pub fn decode(buf: &[u8]) -> Result<Frame, ErrorCode> {
    if buf.len() < HEADER_LEN {
        return Err(ErrorCode::InvalidMessage);
    }
    if buf[0..2] != MAGIC {
        return Err(ErrorCode::InvalidMessage);
    }
    if buf[2] != VERSION {
        return Err(ErrorCode::InvalidMessage);
    }
    let ftype = FrameType::from_u8(buf[3]).ok_or(ErrorCode::InvalidMessage)?;
    let flags = buf[4];
    let len = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]) as usize;
    let seq = u32::from_le_bytes([buf[12], buf[13], buf[14], buf[15]]);
    if len > MAX_PAYLOAD || HEADER_LEN + len > buf.len() {
        return Err(ErrorCode::InvalidMessage);
    }
    Ok(Frame { ftype, flags, seq, payload: buf[HEADER_LEN..HEADER_LEN + len].to_vec() })
}

/// 自我校验帧（§3.3）：hello 携带 device_id/fingerprint/ufrag，对端同值即自连 → 立即断开。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SelfCheckHello {
    pub device_id: String,
    pub fingerprint: String,
    pub ufrag: String,
}

pub fn encode_selfcheck_hello(h: &SelfCheckHello, seq: u32) -> Result<Vec<u8>, ErrorCode> {
    let body = format!(
        "{{\"t\":\"selfcheck.hello\",\"device_id\":\"{}\",\"fingerprint\":\"{}\",\"ufrag\":\"{}\"}}",
        h.device_id, h.fingerprint, h.ufrag
    );
    encode(&Frame { ftype: FrameType::SelfCheck, flags: 0, seq, payload: body.into_bytes() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip() {
        let f = Frame {
            ftype: FrameType::Video,
            flags: 0b010,
            seq: 42,
            payload: vec![1, 2, 3, 4],
        };
        let bytes = encode(&f).unwrap();
        assert_eq!(bytes.len(), HEADER_LEN + 4);
        assert_eq!(bytes[0..2], MAGIC);
        let back = decode(&bytes).unwrap();
        assert_eq!(back, f);
    }

    #[test]
    fn bad_magic_and_len_rejected() {
        let mut b = vec![0u8; 32];
        assert_eq!(decode(&b).err(), Some(ErrorCode::InvalidMessage));
        b[0] = 0x46;
        b[1] = 0x48;
        b[2] = 0x01;
        b[3] = 0x01;
        b[8..12].copy_from_slice(&999999u32.to_le_bytes()); // len 超限
        assert_eq!(decode(&b).err(), Some(ErrorCode::InvalidMessage));
        assert_eq!(decode(&[0x41, 0x42]).err(), Some(ErrorCode::InvalidMessage));
    }

    #[test]
    fn selfcheck_hello_roundtrip_and_self_detect() {
        let h = SelfCheckHello {
            device_id: "a".repeat(24),
            fingerprint: "f".repeat(32),
            ufrag: "UA".into(),
        };
        let bytes = encode_selfcheck_hello(&h, 1).unwrap();
        let frame = decode(&bytes).unwrap();
        assert_eq!(frame.ftype, FrameType::SelfCheck);
        let s = String::from_utf8(frame.payload).unwrap();
        assert!(s.contains("selfcheck.hello"));
        // 对端指纹与我相同 → 自连（调用方比对后断开）
        assert!(s.contains(&"f".repeat(32)));
    }
}
