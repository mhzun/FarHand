# 测试汇总（卡3 · summary）

- 生成时间: 2026-11-21T01:45+08:00
- 全部证据绑定: 每条报告含 命令 + 退出码 + 用例明细（见同目录各报告）

## 总量

| 套件 | 命令 | 退出码 | 用例数 | PASS | FAIL | BLOCKED | N/A |
|---|---|---|---|---|---|---|---|
| Rust | `cargo test --locked --workspace` | 0 | 40 | 40 | 0 | 4 组（见 rust-tests.md） | 0 |
| Worker | `npm test` | 0 | 30 | 30 | 0 | 4 类（见 worker-tests.md） | 0 |
| Flutter | `flutter test --coverage` | 0 | 10 | 10 | 0 | 3 组（见 flutter-tests.md） | 0 |
| 安装包生命周期 | scripts/test-msi-lifecycle.sh | — | 0 | 0 | 0 | 全部（360 安装防护） | — |
| **合计** | — | — | **80** | **80** | **0** | — | — |

## 覆盖率

- Flutter 行覆盖 **85.5%**（94/110；核心安全相关 pairing 84% / device_list 100% ≥80% ✓）
- Rust 行覆盖 **BLOCKED**（cargo-llvm-cov 三次安装被 360 拦截 os error 5；tarpaulin 不支持 Windows）→ 不伪造数字，缺口清单见 rust-tests.md

## S1–S7 / T1–T11 场景覆盖

- S1–S7：**7/7 双端或端侧测试锁定**（contract-tests.md 对照表）
- T1–T11：**11/11 双端同构测试锁定**（假时钟，不真等）

## BLOCKED 汇总（与人工清单一一对应）

| # | BLOCKED 项 | 缺什么 | 人工清单归属 |
|---|---|---|---|
| 1 | Rust 行覆盖率报告 | cargo-llvm-cov 可安装性（360 拦截）/ Linux root（tarpaulin） | 人工前置（本机放行 360 或换 CI 环境） |
| 2 | 端到端 P2P 双进程集成 | WebRTC 媒体栈接线 + 真实网络会话 | 真机清单 |
| 3 | 弱网 tc/netem | Linux root | 真机清单（已降级为单元级模拟并标注） |
| 4 | 安装包生命周期命令级用例 | 360 安装防护放行 + 两个版本 MSI | 人工前置（放行后一键重跑 scripts/test-msi-lifecycle.sh） |
| 5 | UAC/登录画面/重启重连/MSI 交互弹窗 | 真机交互会话 | 真机清单 |
| 6 | WebView2 控制界面 UI 测试 | MSVC 工具链（GNU 下 COM 层未构建）+ 真机 | 人工前置 |
| 7 | iOS 用例 | macOS + Xcode | 人工前置 |
| 8 | 审计 login/pair 完整链路 | Cloudflare Access 部署 + 配对信令流接通 | 人工前置 |
| 9 | flutter_webrtc 集成/真机 UI | 真机 | 真机清单 |

## 继承自卡2 的 BLOCKED（下游对应测试项同步继承）

签名类（Authenticode/release 签名）、部署类（Cloudflare 账号/TURN 真实签发）、macOS/iOS、真机清单五项——
对应测试项在本轮一律 BLOCKED，不判 PASS，无伪造。
