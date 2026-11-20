# Rust 测试报告（卡3）

- 命令: `cargo test --locked --workspace`（CARGO_TARGET_DIR=C:/Users/Administrator/farhand-target）
- 退出码: **0**
- 用例数: **40**（farhand-agent 10 + farhand-protocol 30 + farhand-host 0）
- 通过: 40 / 失败: 0 / BLOCKED: 见下 / N/A: 0
- 覆盖率: **BLOCKED**（见"覆盖率缺口清单"）

## 用例分布

| 模块 | 组 | 用例 |
|---|---|---|
| session::tests（防抢连接） | T1–T11 | t1 首连/lease、t2 默认拒绝、t3 排队三分支（同意/拒绝/超时）、t4 预授权接管、t5 越权+审计、t6 判死、t7 窗口内重连、t8 窗口过期+按序准入、t9 并发抢占、t10 断开+lease 作废、t11 空闲清房+审计 |
| selfconnect（防自连接一层） | S1–S4 | 配对指纹自比、设备指纹兜底（缺失→自连/不符→冒用）、ufrag 互异、候选回灌 |
| params | 一致性 | 心跳<lease<死阈值<空闲清房、接管宽限<死阈值 |
| identity | 设备身份 | Ed25519 公钥前 12 字节=24hex、指纹 SHA-256 前 16 字节、分段显示同值 |
| frame | 帧编解码 | 16 字节头往返、magic/len/seq 校验、selfcheck.hello 自连字段 |
| filesafety | 文件安全 | 路径穿越、系统目录黑名单、大小/类型白名单、落地目录白名单 |
| trust | 信任库 | 锁定/拒绝锁本机/幂等、JSON 往返（含转义）、落盘重载 |
| quality | 画质 | 四档数值契约、请求≠保证值（能力夹取）、降档顺序 |
| agent（inject/capture/paths） | 骨架冒烟 | SendInput 调用约定、WGC>DXGI 优先级、UnavailableCapture 诚实降级、目录规范（ProgramData/LocalAppData） |

## 覆盖率缺口清单（不伪造数字）

- `cargo llvm-cov --locked --html`：**BLOCKED** —— cargo-llvm-cov v0.9.2 三次安装均被 360 主动防御拦截（`os error 5`，编译产物 exe 无法执行）；tarpaulin 不支持 Windows。核心安全模块（session/selfconnect/filesafety/trust）行覆盖数字**无法诚实测得**。
- 已有佐证：40/40 用例全部针对核心安全模块的分支断言（每方法至少一正一负路径），但"行覆盖 ≥80%"判定无法给出数字 → 判 BLOCKED 而非 PASS。

## BLOCKED

| 项 | 缺什么 |
|---|---|
| 行覆盖率报告 | cargo-llvm-cov 可安装性（360 拦截）；或 Linux root（tarpaulin） |
| 端到端 P2P 双进程 | WebRTC 媒体栈集成（webrtc-rs 接线）+ 真实网络会话 |
| 弱网降档 tc/netem | Linux root（本环境为 Windows）；已降级为单元级阈值模拟（quality 用例）并标注 |
| UAC/登录画面/重启重连 | 真机（总纲门禁） |
