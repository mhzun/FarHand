//! 文件传输安全校验（总纲红线）：路径穿越防护、禁写系统目录、大小与类型白名单。
use crate::errors::ErrorCode;

pub const MAX_FILE_SIZE_BYTES: u64 = 100 * 1024 * 1024; // A-22 默认 100MB
pub const MAX_CHUNK_BYTES: usize = 128 * 1024; // DataChannel 单分片上限

/// 类型白名单扩展名（A-22，默认清单待确认）。
pub const ALLOWED_EXTENSIONS: &[&str] = &[
    "txt", "md", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "png", "jpg", "jpeg", "gif",
    "webp", "zip", "7z", "tar", "gz", "mp3", "mp4", "mov", "exe", "msi", "apk", "csv", "json",
    "log", "ps1", "bat", "sh",
];

/// Windows 系统目录黑名单（禁写；大小写不敏感）。
const FORBIDDEN_DIRS: &[&str] = &[
    "c:\\windows",
    "c:\\program files",
    "c:\\program files (x86)",
    "c:\\programdata\\microsoft",
    "c:\\users", // 禁跨用户写；具体用户下载目录由 agent 层白名单放行
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileOffer {
    pub name: String,
    pub size: u64,
    pub sha256_hex: String,
}

/// 校验 file.offer：超限/类型不合规/路径穿越一律拒（INVALID_MESSAGE + 审计 file_transfer deny）。
pub fn validate_offer(offer: &FileOffer) -> Result<(), ErrorCode> {
    if offer.size == 0 || offer.size > MAX_FILE_SIZE_BYTES {
        return Err(ErrorCode::InvalidMessage);
    }
    let lower = offer.name.to_lowercase();
    // 路径穿越防护
    if lower.contains("..") || lower.contains('/') || lower.contains('\\') {
        return Err(ErrorCode::InvalidMessage);
    }
    if lower.contains(':') || lower.starts_with('.') {
        return Err(ErrorCode::InvalidMessage);
    }
    let ext = lower.rsplit('.').next().unwrap_or("");
    if ext.is_empty() || !ALLOWED_EXTENSIONS.contains(&ext) {
        return Err(ErrorCode::InvalidMessage);
    }
    if offer.sha256_hex.len() != 64 || !offer.sha256_hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(ErrorCode::InvalidMessage);
    }
    Ok(())
}

/// 校验落地目录（agent 侧接收前调用）：禁写系统目录；放行 ProgramData\FarHand\Files 与用户下载目录。
/// 判定顺序：先放行显式白名单（用户下载目录/FarHand Files），再查系统目录黑名单。
pub fn validate_target_dir(path: &str, user_download_dir: Option<&str>) -> Result<(), ErrorCode> {
    let lower = path.to_lowercase();
    if lower.contains("..") {
        return Err(ErrorCode::InvalidMessage);
    }
    if let Some(ud) = user_download_dir {
        if !ud.is_empty() && lower.starts_with(&ud.to_lowercase()) {
            return Ok(());
        }
    }
    if lower.starts_with("c:\\programdata\\farhand\\files") {
        return Ok(());
    }
    for d in FORBIDDEN_DIRS {
        if lower.starts_with(d) {
            return Err(ErrorCode::InvalidMessage);
        }
    }
    Err(ErrorCode::InvalidMessage)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok_offer() -> FileOffer {
        FileOffer {
            name: "report.pdf".into(),
            size: 1024,
            sha256_hex: "a".repeat(64),
        }
    }

    #[test]
    fn valid_offer_passes() {
        assert!(validate_offer(&ok_offer()).is_ok());
    }

    #[test]
    fn traversal_is_rejected() {
        for name in ["..\\evil.exe", "../evil.exe", "a/b.txt", "a\\b.txt", "C:evil.exe", ".hidden"] {
            let o = FileOffer { name: name.into(), ..ok_offer() };
            assert_eq!(validate_offer(&o).err(), Some(ErrorCode::InvalidMessage), "{name}");
        }
    }

    #[test]
    fn size_and_type_whitelist() {
        let too_big = FileOffer { size: MAX_FILE_SIZE_BYTES + 1, ..ok_offer() };
        assert!(validate_offer(&too_big).is_err());
        let bad_type = FileOffer { name: "x.vbs".into(), ..ok_offer() };
        assert!(validate_offer(&bad_type).is_err());
        let empty = FileOffer { name: "noext".into(), ..ok_offer() };
        assert!(validate_offer(&empty).is_err());
    }

    #[test]
    fn system_dirs_are_forbidden_targets() {
        assert_eq!(
            validate_target_dir("C:\\Program Files\\FarHand\\Files", None).err(),
            Some(ErrorCode::InvalidMessage)
        );
        assert_eq!(
            validate_target_dir("C:\\Windows\\Temp", None).err(),
            Some(ErrorCode::InvalidMessage)
        );
        assert_eq!(
            validate_target_dir("C:\\Windows\\..\\ProgramData\\FarHand\\Files", None).err(),
            Some(ErrorCode::InvalidMessage)
        );
        assert!(validate_target_dir("C:\\ProgramData\\FarHand\\Files\\inbox", None).is_ok());
        assert!(validate_target_dir("C:\\Users\\me\\Downloads", Some("C:\\Users\\me\\Downloads")).is_ok());
    }
}
