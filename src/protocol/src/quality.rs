//! 画质四档预设 + 弱网降档顺序（降帧率 → 降分辨率 → 降码率）+ getSettings 请求/实际分离。
//! 被控端按系统采集约束请求并回读真实值；"请求值非保证值"（总纲）。

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Preset {
    Smooth,   // 流畅
    Balanced, // 均衡
    Sharp,    // 清晰
    Original, // 原画
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QualityRequest {
    pub fps: u32,
    pub res_height: u32, // 高度（宽度按画面比例推导）
    pub bitrate_kbps: u32,
}

impl Preset {
    pub fn request(self) -> QualityRequest {
        match self {
            Preset::Smooth => QualityRequest { fps: 15, res_height: 720, bitrate_kbps: 1000 },
            Preset::Balanced => QualityRequest { fps: 24, res_height: 1080, bitrate_kbps: 2500 },
            Preset::Sharp => QualityRequest { fps: 30, res_height: 1080, bitrate_kbps: 4000 },
            Preset::Original => QualityRequest { fps: 60, res_height: 0, bitrate_kbps: 8000 }, // 0 = 原生分辨率
        }
    }
}

/// 系统采集侧能力约束（请求值 ≠ 保证值的来源）。
#[derive(Debug, Clone, Copy)]
pub struct CaptureCaps {
    pub max_fps: u32,
    pub max_height: u32,
    pub max_bitrate_kbps: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QualityActual {
    pub fps: u32,
    pub res_height: u32,
    pub bitrate_kbps: u32,
}

/// 被控端执行：按能力夹取请求值，得到真实回读值。
pub fn apply_request(req: QualityRequest, caps: CaptureCaps) -> QualityActual {
    QualityActual {
        fps: req.fps.min(caps.max_fps),
        res_height: if req.res_height == 0 { caps.max_height } else { req.res_height.min(caps.max_height) },
        bitrate_kbps: req.bitrate_kbps.min(caps.max_bitrate_kbps),
    }
}

/// 弱网降档阶段（总纲顺序：降帧率 → 降分辨率 → 降码率）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DowngradeStage {
    Fps,
    Resolution,
    Bitrate,
}

/// 按当前档位给出下一降档阶段；已在最低档返回 None。
pub fn next_downgrade(stage_now: Option<DowngradeStage>) -> Option<DowngradeStage> {
    match stage_now {
        None => Some(DowngradeStage::Fps),
        Some(DowngradeStage::Fps) => Some(DowngradeStage::Resolution),
        Some(DowngradeStage::Resolution) => Some(DowngradeStage::Bitrate),
        Some(DowngradeStage::Bitrate) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preset_values_match_contracts() {
        assert_eq!(Preset::Balanced.request(), QualityRequest { fps: 24, res_height: 1080, bitrate_kbps: 2500 });
    }

    #[test]
    fn requested_is_not_guaranteed() {
        // 请求 1080p60@8000 但系统只给 720p15@1500 → actual 受限（声明"请求值非保证值"）
        let caps = CaptureCaps { max_fps: 15, max_height: 720, max_bitrate_kbps: 1500 };
        let actual = apply_request(Preset::Original.request(), caps);
        assert_eq!(actual, QualityActual { fps: 15, res_height: 720, bitrate_kbps: 1500 });
    }

    #[test]
    fn downgrade_order_fps_resolution_bitrate() {
        assert_eq!(next_downgrade(None), Some(DowngradeStage::Fps));
        assert_eq!(next_downgrade(Some(DowngradeStage::Fps)), Some(DowngradeStage::Resolution));
        assert_eq!(next_downgrade(Some(DowngradeStage::Resolution)), Some(DowngradeStage::Bitrate));
        assert_eq!(next_downgrade(Some(DowngradeStage::Bitrate)), None);
    }
}
