# RUNLOG · FarHand 无人值守施工日志

> 环境：见 `docs/build-environment.md`。假设：见 `ASSUMPTIONS.md`（全部待确认）。
> 无人值守模式：禁止提问；歧义走假设+保守默认；缺凭据/设备按总纲 BLOCKED 门禁处理。

## 卡1 · 架构蓝图 · 2026-11-20T23:35+08:00

状态: PASS

断言:

| 断言 | 命令 | 退出码 | 产物 | 结论 |
|---|---|---|---|---|
| docs 齐备 + ASSUMPTIONS 逐条待确认 | `node scripts/check-docs.mjs` | 0 | scripts/check-docs.mjs 校验输出（7 docs + ASSUMPTIONS OK，含必备小节/关键词/蓝图头声明） | PASS |
| Markdown 校验 | `npx --yes markdownlint-cli "docs/**/*.md" ASSUMPTIONS.md` | 0 | 终端（0 error；`docs/prompts/` 为用户原始输入文档，经 `.markdownlintignore` 排除，不改动原文） | PASS |

BLOCKED: 无（纯文档卡，无凭据依赖，符合"应当全 PASS"预期）

产物清单:
- `ASSUMPTIONS.md`（A-01~A-33，逐条待确认，含总纲待核实三项 A-28~A-30）
- `docs/build-environment.md`（环境声明；Rust 1.100.0 GNU / Flutter 3.50.1 / WiX 5.0.2 / Android SDK 36 / Node 22.23.2；网络可达性与缺失凭据清单）
- `docs/architecture.md`（拓扑 + 数据流 + 信任边界 mermaid）
- `docs/dist-layout.md`（只引用 spec-dist规范 + 落地映射）
- `docs/session-state-machine.md`（状态机图 + T1/T2/T4/T6-T8 时序 + 参数一致性推导）
- `docs/contracts.md`（错误码统一表 + 信令/DataChannel/配对/TURN 凭据字段表；卡3 契约测试唯一基准）
- `docs/turn-cost.md`（成本表按 $0.05/GB；限额与占比全标注估算/待核实）
- `docs/wix-rationale.md`（v3 EOL + 选 v5 四点理由）
- `scripts/check-docs.mjs`（卡5 将扩展清单复用）
- `.markdownlint.json` / `.markdownlintignore`
- 仓库骨架：`server/ src/ client/ deploy/wix/ build/ scripts/ docs/` + `.gitignore`（dist/ 已忽略）

环境备注（下一卡用）:
- Rust 走 TUNA 镜像安装成功（官方 static.rust-lang.org 大流量被重置）；flutter/pub 全程需 `FLUTTER_STORAGE_BASE_URL=https://storage.flutter-io.cn`、`PUB_HOSTED_URL=https://pub.flutter-io.cn`
- Android SDK 36.0.0 可用（flutter doctor √）；gradle 依赖可达性待卡2 实测
- VS 2026 在装但无 C++ 工具集 → Rust 用 GNU 工具链（A-03）

下一卡注意: 卡2 按 Worker → Rust → WiX → Flutter 顺序实现；Worker 断言 dry-run/npm test 不需账号；Rust 走 `cargo build --release --locked`（先 `cargo generate-lockfile` 再加 `--locked`）；flutter 命令必带镜像环境变量。

## 卡2 · 实现 · 2026-11-21T01:35+08:00

状态: PARTIAL（可自动化断言全部 PASS；其余项 BLOCKED 已登记，按总纲视同过卡）

断言:

| 断言 | 命令 | 退出码 | 产物 | 结论 |
|---|---|---|---|---|
| Worker dry-run | `npx wrangler deploy --dry-run --outdir dist-bundle`（server/ 内） | 0 | server/dist-bundle/index.js（RoomDO/RateLimitDO 导出齐备）；产物复用为集成测试输入 | PASS |
| Worker 测试 | `npm test`（vitest + miniflare 编程式集成） | 0 | 24 用例全过（状态机 T/S 用例 14 + TURN 两分支 4 + miniflare 集成 6，含 409 码族/限流/fail-closed/WS join） | PASS |
| Rust 构建 | `cargo build --release --locked --workspace` | 0 | target/release/farhand-agent.exe（381KB）+ farhand-host.exe | PASS |
| Rust 测试 | `cargo test --locked --workspace` | 0 | 39 用例全过（protocol 29 + agent 10：T1-T11/S1-S4/参数链/帧编解码/文件安全/身份/信任库/画质） | PASS |
| WiX MSI | `wix build -arch x64 -o farhand.msi farhand.wxs -ext WixToolset.Util.wixext.dll` | 0 | deploy/wix/farhand.msi（626KB，声明式服务安装/MajorUpgrade/失败恢复 60s60s120s） | PASS |
| WiX Setup.exe | `wix build ... farhand-bundle.wxs -ext WixToolset.BootstrapperApplications.wixext.dll` | 2/5/94 | — | **BLOCKED**（详见下） |
| Flutter 测试 | `flutter test` | 0 | 10 用例全过（S6 本机灰化 widget/S7 自扫/四档预设/降档阈值） | PASS |
| Flutter APK | `flutter build apk --debug` | 0 | client/build/app/outputs/flutter-apk/app-debug.apk（182MB，debug 签名） | PASS |
| iOS 构建 | `flutter build ios --no-codesign` | — | — | **BLOCKED**（非 macOS 环境，总纲门禁） |

BLOCKED:

| 缺什么 | 影响下游 |
|---|---|
| WiX 5.0.2 Bal 扩展在本机无法装载（裸 DLL -ext 时 Util 正常、Bal 注册 schema 失败；扩展缓存安装两次标 damaged——疑似 360 主动防御干扰下载校验/资源解压；v5 bal 命名空间为 .../v5/wxs/bal 已验证） | Burn 引导的 FarHand-Setup.exe 不产出；卡4 dist/windows-setup 只有 MSI 本体；CI 工作流中 Setup.exe 行仅在官方 Bal 可用环境执行 |
| Authenticode 代码签名证书 | MSI/exe 均为 UNSIGNED；卡4 产物签名项继承 |
| Android release 签名 | 仅 debug APK；release 包 BLOCKED |
| macOS + Xcode | iOS 构建整体 BLOCKED（不是签名问题） |
| WebView2 承载层构建验证（GNU 工具链 + 无真机 UI 会话） | 控制模式富 UI 运行验证；WebView2 依赖检测、Preact UI 装载进人工/后续 |
| 采集管线/信令网络栈/服务运行时（真机联调） | WGC/DXGI 采集、跨会话 SendInput、WSS 客户端接入——接口与骨架已就绪（capture trait/inject SendInput/session 槽），运行验证进真机清单 |
| Windows 交互会话 | UAC 画面、登录画面连接、重启重连（继承总纲门禁） |

关键实现事实（下一卡依赖）:
- 防抢连接状态机核心：`server/src/room-state.ts` 与 `src/protocol/src/session.rs` 双端同构（含 S5 语义：同设备同角色二次 join=DUPLICATE_JOIN；不同设备第二台=T2 SESSION_OCCUPIED；T11 媒体空闲与心跳活性分离）
- 防自连接三层：第一层（Rust selfconnect + Worker join 校验）、第二层（DO 双键唯一 409）、第三层（Flutter DeviceListPage 灰化 + pairing.dart 自扫 S7）
- TURN 两分支：有占位 Secret→签发（200, TTL 43200, ice_servers）；无 Secret→fail-closed 503 TURN_BLOCKED；限流超限→仅 STUN（200+RATE_LIMITED_STUN_ONLY）
- 限流：RateLimitDO 滑窗（房间 10/min/IP、TURN 5/min/IP，键=CF-Connecting-IP）
- 环境适配（本机特有，复跑需知）：Rust 走 TUNA 镜像；Flutter/gradle 用 aliyun+flutter-io.cn 镜像（settings.gradle.kts 引擎仓库置首，项目级仓库被全局 init 的 PREFER_SETTINGS 忽略）；flutter_webrtc 需 NDK r28b+platform-31+CMake 3.22.1（已装）+compileSdk 抬至 36（androidx 34+ 要求）+ kotlin.incremental=false（Windows 缓存锁）
- serde_core 被 360 拦截 → agent crate 手写 JSON 序列化（trust.rs）
- MSI 生命周期真机测试尝试：msiexec /qn 挂起 >10min（360 安装防护），判 BLOCKED（报告 docs/reports/installer-lifecycle-tests.md）

产物清单:
- server/：wrangler.toml、src/{index,turn,audit,room-state}.ts、src/do/{room,ratelimit}.ts、test/×3（24 用例）、dist-bundle/
- src/protocol：lib/params/errors/identity/session(+tests)/selfconnect/quality/filesafety/frame
- src/agent：main/paths/trust/inject/capture；src/host：main（selfcheck）
- deploy/wix/：farhand.wxs、farhand-bundle.wxs、farhand.msi、payload/
- client/：Flutter 工程（core/models、core/pairing、ui/device_list_page、ui/quality_panel、test/×2）
- .github/workflows/ci.yml、.env.example、docs/uac-session0.md、scripts/{check-dist.mjs,test-msi-lifecycle.sh,extract_wixlibs.py}
- client/build/app/outputs/flutter-apk/app-debug.apk（进卡4 dist）

下一卡注意: 卡3 报告直接引用本轮命令复跑（全部可重放）；覆盖率 cargo-llvm-cov 安装三次被 360 拦截（os error 5）→ 覆盖率断言 BLOCKED，列缺口清单不伪造数字；MSI 生命周期 BLOCKED（360 安装防护）；S1-S7/T1-T11 以 contracts.md 为基准逐条对照双端用例。

## 卡3 · 测试 · 2026-11-21T01:50+08:00

状态: PARTIAL（可自动化断言全部 PASS；覆盖率与真机类 BLOCKED 已登记，按总纲视同过卡）

断言:

| 断言 | 命令 | 退出码 | 产物 | 结论 |
|---|---|---|---|---|
| Rust 测试报告 | `cargo test --locked --workspace` | 0 | docs/reports/rust-tests.md（40 用例：T1-T11+S1-S4+帧/文件安全/身份/信任库/画质/参数链） | PASS |
| Worker 测试报告 | `npm test` | 0 | docs/reports/worker-tests.md（30 用例：状态机 16 + TURN 4 + admin-auth 5 + 集成 5） | PASS |
| Flutter 测试报告 | `flutter test --coverage` | 0 | docs/reports/flutter-tests.md（10 用例；行覆盖 85.5%，pairing 84%/device_list 100% ≥80% ✓） | PASS |
| 契约测试报告 | （对照 docs/contracts.md 汇总） | — | docs/reports/contract-tests.md（S1-S7 7/7、T1-T11 11/11 双端锁定；TURN/帧/信令字段对照） | PASS |
| 安装包生命周期报告 | scripts/test-msi-lifecycle.sh | — | docs/reports/installer-lifecycle-tests.md（BLOCKED：360 安装防护拦截 msiexec /qn，日志 0 字节，无半装） | **BLOCKED** |
| 覆盖率（Rust） | `cargo install cargo-llvm-cov` ×3 | 101×3 | — | **BLOCKED**（360 拦截编译产物；tarpaulin 不支持 Windows；不伪造数字） |
| 汇总 | — | — | docs/reports/summary.md（80 用例 80 PASS 0 FAIL；BLOCKED 9 项与人工清单一一对应） | PASS |

本卡新增实现（为满足安全用例组，测试驱动补齐）:
- server/src/admin-auth.ts：PBKDF2-HMAC-SHA256 600000 迭代 + 盐 + pepper；无账号跑同迭代数假哈希防枚举；恒时比较；/api/admin/login 挂接（Set-Cookie __Host- 前缀）
- SessionSlot 双端补 T3 排队处置三分支：acceptPending（同意→接管流程）/denyPending（拒绝→回 OCCUPIED）/expirePending（60s 超时自动拒绝，A-34 待确认；仅在原会话存活时触发——T8 准入优先）
- 新增用例：TS T3+admin-auth×5、Rust t3（净增 12 用例，总 80）

BLOCKED:

| 缺什么 | 影响下游 |
|---|---|
| cargo-llvm-cov 可安装性（360 拦截 ×3） | Rust 行覆盖率报告（≥80% 判定无法给出数字）；人工放行后 `cargo llvm-cov --locked --html` 重跑 |
| 360 安装防护放行 | MSI 装/修/卸全部命令级用例（脚本就绪，放行即跑） |
| WebRTC 媒体栈接线 + 真实网络会话 | 端到端 P2P 双进程集成用例 |
| Linux root | tc/netem 弱网（已降级为单元级阈值模拟并标注） |
| 真机 | UAC/登录画面/重启重连/MSI 交互弹窗/真机 UI/内存曲线 |
| macOS + Xcode | iOS 用例（继承卡2） |
| Cloudflare Access 部署 + 配对信令流 | login/pair 审计完整链路（继承） |

产物清单: docs/reports/×6（rust/worker/flutter/contract/installer-lifecycle/summary）、server/src/admin-auth.ts、
server/test/admin-auth.test.ts、session 三方法双端、scripts/lcov-summary.py、client/coverage/lcov.info

下一卡注意: 卡4 按 spec-dist规范 组装 dist/ 三件套（MSI+agent+host exe+APK+Worker bundle），run scripts/check-dist.mjs 断言；签名全 UNSIGNED 标注；CI artifact 项 BLOCKED（无 GitHub 仓库）。

## 卡4 · 发布 · 2026-11-21T01:55+08:00

状态: PARTIAL（可自动化断言全部 PASS；CI artifact/签名 BLOCKED 已登记）

断言:

| 断言 | 命令 | 退出码 | 产物 | 结论 |
|---|---|---|---|---|
| dist 三件套门禁 | `node scripts/check-dist.mjs` | 0 | 5 产物三件套齐备（windows-setup/windows-portable/android/cloudflare + checksums 汇总一致） | PASS |
| 校验和复核 | `sha256sum -c dist/checksums/all.sha256` | 0 | 5/5 OK（产物本体哈希，行路径相对仓库根） | PASS |
| CI 工作流 lint | `node scripts/check-workflows.mjs` | 0 | .github/workflows/ci.yml YAML 解析 + Actions 结构校验（等价 lint：action-validator npm 包不存在 E404，卡面允许"或等价 lint"） | PASS |
| 发布单据 | — | — | docs/release-manifest.md（UNSIGNED/BLOCKED 显式列出 + 人工前置项） | PASS |

流程执行: scripts/assemble-dist.sh 组装 dist/（产物落位 → 每产物 .sha256 → BUILD_INFO.json per 目录 → checksums 汇总 → BLOCKED.md → release-notes）。

BLOCKED:

| 缺什么 | 影响下游 |
|---|---|
| GitHub 远端仓库/CI 运行环境 | CI 实际 artifact 上传、GitHub Release（工作流文件已交付，.github/workflows/ci.yml） |
| Authenticode 证书 | MSI/exe 签名（全部 UNSIGNED + 旁置标注） |
| WiX Bal 扩展可用环境（继承卡2） | FarHand-Setup.exe 不出本体（checksums/BLOCKED.md 登记） |
| Android release keystore（继承） | release APK 不出本体 |
| macOS（继承） | iOS 产物不建 dist/ios/ 目录产物 |

产物清单: dist/{windows-setup,windows-portable,android,cloudflare,checksums,release-notes}/ 全树、
scripts/{assemble-dist.sh,check-dist.mjs,check-workflows.mjs}、docs/release-manifest.md、package.json（根，工程脚本）

下一卡注意: 卡5 扩展 scripts/check-docs.mjs 清单至全部收尾文档 + README 首屏两张边界清单 + RUNLOG 终章（核对 PASS 证据链/无孤儿 BLOCKED）。
