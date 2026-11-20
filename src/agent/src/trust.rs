//! 信任库：配对成功后锁定对端公钥指纹（配对指纹 = 唯一信任根）。
//! 序列化为本 crate 手写 JSON（固定 schema），不依赖 serde（本机 360 拦其 build script，见 RUNLOG）。
use std::path::Path;

use farhand_protocol::identity::DeviceIdentity;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrustEntry {
    pub device_id: String,
    pub fingerprint: String,
    pub name: String,
    pub added_at_unix: u64,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct TrustStore {
    pub entries: Vec<TrustEntry>,
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

fn json_unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars();
    while let Some(c) = it.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match it.next() {
            Some('"') => out.push('"'),
            Some('\\') => out.push('\\'),
            Some('n') => out.push('\n'),
            Some('r') => out.push('\r'),
            Some('t') => out.push('\t'),
            Some('u') => {
                let hex: String = it.by_ref().take(4).collect();
                if let Ok(v) = u32::from_str_radix(&hex, 16) {
                    if let Some(ch) = char::from_u32(v) {
                        out.push(ch);
                    }
                }
            }
            Some(other) => out.push(other),
            None => {}
        }
    }
    out
}

fn extract_str_field(obj: &str, field: &str) -> Option<String> {
    let pat = format!("\"{field}\":\"");
    let start = obj.find(&pat)? + pat.len();
    let mut end = start;
    let bytes = obj.as_bytes();
    while end < bytes.len() {
        if bytes[end] == b'\\' {
            end += 2;
            continue;
        }
        if bytes[end] == b'"' {
            break;
        }
        end += 1;
    }
    Some(json_unescape(&obj[start..end.min(obj.len())]))
}

fn extract_num_field(obj: &str, field: &str) -> Option<u64> {
    let pat = format!("\"{field}\":");
    let start = obj.find(&pat)? + pat.len();
    let rest = &obj[start..];
    let end = rest
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(rest.len());
    rest[..end].parse().ok()
}

impl TrustStore {
    pub fn load(path: &Path) -> std::io::Result<TrustStore> {
        let raw = std::fs::read_to_string(path)?;
        Ok(Self::parse(&raw))
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, self.to_json())?;
        Ok(())
    }

    pub fn to_json(&self) -> String {
        let mut s = String::from("{\"entries\":[");
        for (i, e) in self.entries.iter().enumerate() {
            if i > 0 {
                s.push(',');
            }
            s.push_str(&format!(
                "{{\"device_id\":\"{}\",\"fingerprint\":\"{}\",\"name\":\"{}\",\"added_at_unix\":{}}}",
                json_escape(&e.device_id),
                json_escape(&e.fingerprint),
                json_escape(&e.name),
                e.added_at_unix
            ));
        }
        s.push_str("]}");
        s
    }

    /// 解析本 crate 自产 JSON（按对象切分 entries；字段缺失跳过该条）。
    pub fn parse(raw: &str) -> TrustStore {
        let mut ts = TrustStore::default();
        if let Some(arr_start) = raw.find("[") {
            if let Some(arr_end) = raw.rfind("]") {
                let body = &raw[arr_start + 1..arr_end];
                for obj in body.split("},{") {
                    let o = obj.trim().trim_start_matches('{').trim_end_matches('}');
                    let (Some(device_id), Some(fingerprint)) = (
                        extract_str_field(o, "device_id"),
                        extract_str_field(o, "fingerprint"),
                    ) else {
                        continue;
                    };
                    ts.entries.push(TrustEntry {
                        device_id,
                        fingerprint,
                        name: extract_str_field(o, "name").unwrap_or_default(),
                        added_at_unix: extract_num_field(o, "added_at_unix").unwrap_or(0),
                    });
                }
            }
        }
        ts
    }

    /// 锁定对端：拒绝锁定本机指纹（防自连接，第三层兜底）；公钥锁定幂等。
    pub fn lock(&mut self, entry: TrustEntry, my: &DeviceIdentity) -> Result<(), &'static str> {
        if entry.fingerprint == my.fingerprint || entry.device_id == my.device_id {
            return Err("SELF_CONNECTION");
        }
        if self.entries.iter().any(|e| e.device_id == entry.device_id) {
            return Ok(());
        }
        self.entries.push(entry);
        Ok(())
    }

    pub fn knows(&self, device_id: &str, fingerprint: &str) -> bool {
        self.entries
            .iter()
            .any(|e| e.device_id == device_id && e.fingerprint == fingerprint)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use farhand_protocol::identity::generate_identity;

    #[test]
    fn lock_and_reject_self() {
        let (_sk, my) = generate_identity();
        let mut ts = TrustStore::default();
        let peer = TrustEntry {
            device_id: "b".repeat(24),
            fingerprint: "e".repeat(32),
            name: "mom-pc".into(),
            added_at_unix: 0,
        };
        ts.lock(peer.clone(), &my).unwrap();
        assert!(ts.knows(&peer.device_id, &peer.fingerprint));
        let myself = TrustEntry {
            device_id: my.device_id.clone(),
            fingerprint: my.fingerprint.clone(),
            name: "self".into(),
            added_at_unix: 0,
        };
        assert_eq!(ts.lock(myself, &my), Err("SELF_CONNECTION"));
        ts.lock(peer, &my).unwrap(); // 幂等
        assert_eq!(ts.entries.len(), 1);
    }

    #[test]
    fn json_roundtrip_with_escapes() {
        let (_sk, my) = generate_identity();
        let mut ts = TrustStore::default();
        ts.lock(
            TrustEntry {
                device_id: "c".repeat(24),
                fingerprint: "d".repeat(32),
                name: "dad \"pc\"\\study".into(),
                added_at_unix: 1234567890,
            },
            &my,
        )
        .unwrap();
        let json = ts.to_json();
        let back = TrustStore::parse(&json);
        assert_eq!(back.entries.len(), 1);
        assert_eq!(back.entries[0].name, "dad \"pc\"\\study");
        assert_eq!(back.entries[0].added_at_unix, 1234567890);
        assert_eq!(back, ts);
    }

    #[test]
    fn save_load_roundtrip() {
        let dir = std::env::temp_dir().join(format!("farhand-test-{}", std::process::id()));
        let path = dir.join("trust.json");
        let (_sk, my) = generate_identity();
        let mut ts = TrustStore::default();
        ts.lock(
            TrustEntry {
                device_id: "c".repeat(24),
                fingerprint: "d".repeat(32),
                name: "dad-pc".into(),
                added_at_unix: 1234567890,
            },
            &my,
        )
        .unwrap();
        ts.save(&path).unwrap();
        let loaded = TrustStore::load(&path).unwrap();
        assert!(loaded.knows(&"c".repeat(24), &"d".repeat(32)));
        std::fs::remove_dir_all(&dir).ok();
    }
}
