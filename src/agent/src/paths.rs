//! 目录规范（spec-安装包生命周期：配置/私钥/配对/审计绝不写 Program Files）。
use std::path::PathBuf;

pub fn program_dir() -> PathBuf {
    // 程序文件在 %ProgramFiles%\FarHand\（由 MSI 安装器管理），此函数仅供只读引用
    PathBuf::from(env_or("ProgramFiles", "C:\\Program Files")).join("FarHand")
}

pub fn service_data_dir() -> PathBuf {
    PathBuf::from(env_or("ProgramData", "C:\\ProgramData")).join("FarHand")
}

pub fn user_data_dir() -> PathBuf {
    PathBuf::from(env_or("LOCALAPPDATA", "")).join("FarHand")
}

pub fn files_inbox_dir(base: &std::path::Path) -> PathBuf {
    base.join("Files")
}

fn env_or(key: &str, fallback: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| fallback.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn service_dir_is_programdata_never_program_files() {
        let d = service_data_dir();
        let s = d.to_string_lossy().to_lowercase();
        assert!(s.contains("programdata"));
        assert!(!s.contains("program files"));
    }

    #[test]
    fn user_dir_is_localappdata() {
        let d = user_data_dir();
        let s = d.to_string_lossy().to_lowercase();
        assert!(s.contains("localappdata") || s.contains("appdata\\local"));
    }

    #[test]
    fn files_inbox_under_base() {
        let base = std::path::PathBuf::from("C:\\ProgramData\\FarHand");
        assert_eq!(
            files_inbox_dir(&base),
            std::path::PathBuf::from("C:\\ProgramData\\FarHand\\Files")
        );
    }
}
