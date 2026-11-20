# ASSUMPTIONS · 假设清单

> **状态声明：本文件每一条均为【待确认】，不得视为已确认。**
> 无人值守模式下按"最保守安全默认值"推进；任何一条被用户否决时，仅影响对应实现点，需回溯 RUNLOG 对应卡。
> 总纲"待核实"三项已并入本清单（A-28 ~ A-30）。

## 一、工程布局与构建

- **A-01【待确认】** spec-dist规范 把 `pubspec.yaml` 列为"仓库根"元数据；理解为 Flutter 工程整体放 `client/` 子目录（`client/pubspec.yaml`），根级不再放 pubspec。理由：Flutter 工程文件较多，根级放置会污染源码目录约束。若需严格根级放置，需重构目录。
- **A-02【待确认】** Rust workspace：`Cargo.toml` 在仓库根，成员为 `src/protocol`（共享协议/状态机/校验核心）、`src/agent`（被控服务）、`src/host`（控制端宿主 + 托盘 UI）。crate 拆分粒度为保守最小集，未再细分渲染/采集子 crate。
- **A-03【待确认】** Rust 工具链：本机 VS 18 Community 无 VC++ 工具集，选择 `stable-x86_64-pc-windows-gnu`（自包含 MinGW 链接器）。若用户要求 MSVC 目标，需先安装 VS BuildTools C++ 工作负载再重建。GNU/MSVC 产物不混用。
- **A-04【待确认】** WiX 固定 **5.0.2**（dotnet tool）。2026-11 官方源最新为 7.0.1，spec 写明 v5，按 spec 执行；若用户接受 v7 需回归 MSI 验证。
- **A-05【待确认】** 首版版本号从 `0.1.0` 起；语义化版本，ProductCode 每版变、UpgradeCode 固定为生成的稳定 GUID（见 `deploy/wix/`）。
- **A-06【待确认】** 本环境无 GitHub 远端仓库/无 CI 运行环境：git 仅本地提交；CI 工作流文件照常交付，实际 artifact 由本地 dist 打包承担，CI 上传项标 BLOCKED（缺 GitHub 仓库）。
- **A-07【待确认】** Flutter 从国内镜像 `storage.flutter-io.cn` 安装（官方源 storage.googleapis.com 本环境不可达）。镜像完整性信任假设——若用户不信任镜像，需另行提供官方源代理。
- **A-08【待确认】** Android SDK 在本机缺失时，`flutter build apk --debug` 标 BLOCKED（缺 Android SDK）；不为过卡私自安装 Android SDK 全家桶。是否补装由用户决定。

## 二、服务端（Cloudflare Worker + DO）

- **A-09【待确认】** Worker 仅用 Workers + Durable Objects，不引入 KV/D1/R2 实际绑定（R2/D1 仅在代码中留适配接口，未绑定不部署）。理由：无账号无法验证绑定，保守最小依赖。
- **A-10【待确认】** 限流实现：Workers 多实例无共享内存，两条限流（房间创建 10 次/分/IP、TURN 凭据 5 次/分/IP）用**单个限流 DO**（滑动窗口，键=IP+类别）原子计数。超限行为：房间创建超限返回 429；TURN 超限返回 429 且响应中 iceServers 降级为仅 STUN（spec 口径：超限降级为仅 STUN）。
- **A-11【待确认】** 审计日志：首版以结构化 JSON 写入 `console.log`（Workers Logs 承载）+ DO 内环形缓冲（最近 N 条供调试拉取）。持久化落 R2/D1 的接口已预留但未接。若需合规级持久化，需补绑定与保留策略。
- **A-12【待确认】** TURN 凭据签发采用 Cloudflare TURN REST 风格：`username = {expiry_unix}:{random}`，`credential = HMAC-SHA1(apiKey, username)` 的 base64，TTL 12h（与总纲一致）。算法与字段名以 Cloudflare 官方文档为准，A-28 一并核实。
- **A-13【待确认】** `TURN_API_KEY`、`PBKDF2_PEPPER` 均为 Worker Secret（`wrangler secret put`）；测试用占位值注入（vitest 环境变量），不写进代码/git。无 Secret 时 fail-closed 返回结构化错误（不抛 500 裸栈）。
- **A-14【待确认】** 信令域名占位 `wss://signaling.farhand.example.com`；真实域名/TLS 证书需用户提供（进人工前置清单）。
- **A-15【待确认】** DO 兼容性：`wrangler.toml` `compatibility_date` 固定为 2026-11-20；DO 使用 `new_sqlite_classes` 无需（纯内存状态 + Hibernatable WebSockets）。DO 在免费额度下的可用性（2025 后 DO 已入免费层）不影响本地 miniflare 测试。
- **A-16【待确认】** 房间ID 生成：客户端请求创建 → Worker 生成 UUIDv4 短横线格式返回；不复用用户自定义 ID，防猜测。
- **A-17【待确认】** Cookie/会话：首版 Worker 信令为无登录直连配对模式（个人协助场景，无账号体系）；总纲中"密码 PBKDF2/会话令牌"规则针对**管理面登录**（`/admin` 边缘保护后的 Worker 登录页）实现。若用户意图是端侧账号体系，需在二期重新设计。

## 三、协议与配对

- **A-18【待确认】** 设备ID = Ed25519 公钥前 12 字节 = 24 hex（总纲暂定照抄）；显示支持连续 24hex 与 6 段×4 位两种（同值）。设备指纹 = SHA-256(公钥 DER) 前 16 字节 hex，用于 UI 展示与自比（与设备ID 互为兜底，对应 spec-防自连接 第一层 1/2 双校验）。
- **A-19【待确认】** 配对二维码内容：`farhand://pair?v=1&did=<24hex>&fp=<指纹hex>&room=<短码>&nonce=<随机>&ts=<unix>`；nonce 单次有效、5 分钟 TTL。具体字段与 TTL 为保守默认。
- **A-20【待确认】** DataChannel 协议首版仅 JSON 文本帧 + 二进制帧（画面）两类；自我校验帧（heartbeat/hello-echo）字段见 `docs/contracts.md`。二进制帧头 16 字节定长（magic+type+len+seq）。
- **A-21【待确认】** 弱网降档判定阈值（控制端策略，被控端只执行）：RTT>150ms 或丢包>2% → 降帧率；RTT>300ms 或丢包>5% → 降分辨率；RTT>500ms 或丢包>10% → 降码率。恢复回升需连续 10s 稳定，防抖动。阈值为保守经验值。
- **A-22【待确认】** 文件传输默认限制：单文件 ≤100MB；类型白名单扩展名（文档/图片/压缩包/安装包，清单见 contracts.md）；禁写系统目录 = Program Files/ProgramData/Windows/注册表敏感区；病毒扫描接口预留（`scan_hook` 配置位，默认空实现）。

## 四、客户端与 UI

- **A-23【待确认】** Windows 富交互 UI 选 **Preact**（总纲允许 Preact/Svelte 二选一）：体量小、与 WebView2 加载快；Svelte 备选不开发。被控服务与绿色版禁引 WebView2（红线），托盘用 Rust 原生（tray-icon + win32 消息循环）。
- **A-24【待确认】** Flutter WebRTC 插件用 `flutter_webrtc`（社区主流）；被控端 Rust 侧 WebRTC 用 `webrtc-rs`（纯 Rust，GNU 工具链兼容）。两栈均无凭据依赖，可本地测试信令握手逻辑。
- **A-25【待确认】** Android minSdk 跟随 Flutter 默认（21+，`flutter_webrtc` 实际要求 23+ 时取 23）；iOS 最低 13.0（Flutter 默认）。精确值以依赖解析结果为准。
- **A-26【待确认】** UAC 提权不黑屏方案：安装版服务（会话 0，LocalSystem）承载采集+注入；交互桌面 UI 通过跨会话 RPC（命名管道）请求服务在 winlogon/桌面会话注入。方案文档落卡2 `docs/uac-session0.md`；真机验证必然 BLOCKED 进人工清单。

## 五、License 与元数据

- **A-27【待确认】** MIT 许可证版权行：`Copyright (c) 2026 FarHand contributors`。若用户希望具名（个人/组织），需替换后重新发布。
- **A-28【待确认】（总纲待核实①）** Cloudflare TURN 单 allocation 精确限额与最新单价：按总纲口径暂用 **$0.05/实时 GB 出站**、单 allocation 约 50–100Mbps / 5–10kpps / >5 新 IP/秒、凭据 TTL 12h；`docs/turn-cost.md` 全部标注"估算，待官方文档核实"。
- **A-29【待确认】（总纲待核实②）** WebView2 对 Win10 各版本支持终止细节：按总纲口径"跟随系统支持期（Win10 总支持到 2028-10-14）"，运行时下限 Win10 1709（含 SAC）。精确 EOL 矩阵待官方文档核实后更新 `docs/wix-rationale.md` 与安装器检测逻辑。
- **A-30【待确认】（总纲待核实③）** 设备ID 编码即 A-18 的暂定口径；若官方最终定义变化（如改用 base32/Crockford），配对协议 v 字段升位，旧格式不向后兼容。

## 六、无人值守执行口径

- **A-31【待确认】** 本轮运行判定：Worker 本地测试/dry-run、Rust 本地构建与单测、Flutter 本地测试（若 SDK 可装）、WiX 打包（未签名）、dist 规范落地为可自动化；一切真实部署/签名/真机验证按总纲 BLOCKED 门禁处理，只登记不伪造。
- **A-32【待确认】** "防自连接三层、防抢连接状态机"的真做位置：核心逻辑实现于 `src/protocol`（Rust，可单测）与 Worker DO（TS，可单测）双份同构实现；两份实现以 `docs/contracts.md` 错误码为对齐基准，卡3 用例双跑。
- **A-33【待确认】** RUNLOG 中 PARTIAL 判定完全按总纲：可自动化断言全 PASS + 其余 BLOCKED 已登记；不做任何"部分伪造通过"。
