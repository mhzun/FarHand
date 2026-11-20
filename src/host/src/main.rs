//! FarHand 控制端宿主（骨架）。
//! 职责（技术栈红线）：控制模式用 WebView2 + Preact 富 UI；被控服务与绿色版禁引 WebView2。
//! 本卡交付：入口 + 版本 + 协议自检（画质降档顺序）；WebView2 COM 承载层在本机 GNU 工具链下
//! 无法构建验证 → RUNLOG 登记 BLOCKED（需 MSVC 工具链或真机，禁止伪造运行结论）。
use farhand_protocol::quality::{next_downgrade, DowngradeStage};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(|s| s.as_str()) {
        Some("--version") => {
            println!("farhand-host {}", env!("CARGO_PKG_VERSION"));
        }
        Some("--selfcheck") => {
            // 降档顺序自检：fps → resolution → bitrate（总纲红线）
            let seq: Vec<Option<DowngradeStage>> =
                (0..4).scan(None::<DowngradeStage>, |cur, _| {
                    let nxt = next_downgrade(*cur);
                    *cur = nxt;
                    Some(nxt)
                }).collect();
            assert_eq!(
                seq,
                vec![
                    Some(DowngradeStage::Fps),
                    Some(DowngradeStage::Resolution),
                    Some(DowngradeStage::Bitrate),
                    None
                ]
            );
            println!("host selfcheck OK: downgrade order fps→resolution→bitrate");
        }
        _ => {
            println!("farhand-host {} — 控制端宿主", env!("CARGO_PKG_VERSION"));
            println!("用法: farhand-host [--version | --selfcheck]");
        }
    }
}
