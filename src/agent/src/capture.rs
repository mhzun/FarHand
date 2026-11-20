//! 采集抽象：Windows.Graphics.Capture 优先、DXGI Desktop Duplication 兜底（总纲红线）。
//! 本卡交付：后端选择逻辑 + 接口契约 + 会话槽接线。
//! 真实采集管线的运行联调需要真实 Windows 交互会话（会话隔离），验证标 BLOCKED 进人工清单；
//! 不伪造"已可采集"结论（禁止替代物）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CaptureBackend {
    Wgc,  // Windows.Graphics.Capture（Win10 1803+，优先）
    Dxgi, // DXGI Desktop Duplication（兜底）
}

/// 后端优先级（WGC 优先，DXGI 兜底）。
pub fn preferred_backends() -> [CaptureBackend; 2] {
    [CaptureBackend::Wgc, CaptureBackend::Dxgi]
}

#[derive(Debug)]
pub enum CaptureError {
    /// 当前会话不可用（服务会话无桌面 / 权限缺失 / 系统不支持）。
    Unavailable,
    /// 已请求停止。
    Stopped,
}

/// 一帧 BGRA 画面。
pub struct FrameBgra {
    pub width: u32,
    pub height: u32,
    pub stride: usize,
    pub data: Vec<u8>,
}

pub trait CaptureSource {
    fn backend(&self) -> CaptureBackend;
    fn grab(&mut self) -> Result<FrameBgra, CaptureError>;
}

/// 占位采集源：所有 grab 返回 Unavailable（诚实降级；联调真机后由 WgcCapture/DxgiCapture 实现）。
pub struct UnavailableCapture {
    backend: CaptureBackend,
}

impl UnavailableCapture {
    pub fn new(backend: CaptureBackend) -> Self {
        Self { backend }
    }
}

impl CaptureSource for UnavailableCapture {
    fn backend(&self) -> CaptureBackend {
        self.backend
    }
    fn grab(&mut self) -> Result<FrameBgra, CaptureError> {
        Err(CaptureError::Unavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wgc_preferred_dxgi_fallback() {
        let b = preferred_backends();
        assert_eq!(b[0], CaptureBackend::Wgc);
        assert_eq!(b[1], CaptureBackend::Dxgi);
    }

    #[test]
    fn unavailable_capture_reports_honestly() {
        let mut c = UnavailableCapture::new(CaptureBackend::Wgc);
        assert!(matches!(c.grab(), Err(CaptureError::Unavailable)));
    }
}
