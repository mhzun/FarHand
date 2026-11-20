# FarHand（远手）

个人远程协助开源软件（MIT）：画面键鼠经 WebRTC DataChannel/MediaStream 端到端 P2P 直传，弱网自动降档保可操作。

## ⛔ 人工前置清单（缺一项，对应功能即 BLOCKED——门禁位，非附录）

- [ ] Cloudflare 账号与 TURN API Key（`wrangler login` + `wrangler secret put TURN_API_KEY`，另需 `PBKDF2_PEPPER`、`ADMIN_PASSWORD_HASH`）
- [ ] 域名与 TLS 证书（信令 WSS）
- [ ] Windows 代码签名证书（Authenticode）
- [ ] iOS/Android 商店签名
- [ ] Cloudflare Access 策略配置（`/admin`、`/api/admin` 路径圈定）

## ⛔ 真机验证清单（自动化永远测不了，必须人工）

- [ ] UAC 窗口画面与操作
- [ ] 登录画面（会话 0）连接
- [ ] 无人值守重启后自动重连
- [ ] WebView2 真机内存曲线（对照 `docs/ui-choice.md` 基线）
- [ ] MSI 安装/升级/修复/卸载全流程（含弹窗交互）

> 以上两项为**门禁**：对应功能在交付状态一律标 BLOCKED，不伪造验证结果。
> 当前逐条状态见 `RUNLOG.md` 与 `docs/reports/summary.md`。

## 结构

| 目录 | 内容 |
|---|---|
| `server/` | Cloudflare Worker：信令/房间 DO（防抢连接状态机）/限流/TURN 凭据 fail-closed/管理面登录 |
| `src/protocol` | 共享协议核心（Rust）：状态机/防自连接/帧编解码/文件安全/设备身份 |
| `src/agent` | 被控服务（Rust）：目录规范/信任库/SendInput/采集接口 |
| `src/host` | 控制端宿主（Rust）：模式入口/自检 |
| `client/` | Flutter 控制端（Android/iOS）：设备列表灰化/画质面板/配对解析 |
| `deploy/wix/` | WiX v5 MSI + Burn（未签名状态） |
| `docs/` | 蓝图/契约/spec 引用/测试报告/发布单据/使用与管理手册 |
| `dist/` | 构建产物（.gitignore；三件套门禁 `scripts/check-dist.mjs`） |

## 快速开始

```bash
# Worker 本地测试与部署检查
cd server && npm install --legacy-peer-deps && npm test
npx wrangler deploy --dry-run --outdir dist-bundle

# Rust 构建与测试
cargo test --locked --workspace

# Flutter
cd client && flutter test

# dist 门禁（组装后）
bash scripts/assemble-dist.sh && node scripts/check-dist.mjs && sha256sum -c dist/checksums/all.sha256
```

本机构建环境与镜像适配见 `docs/build-environment.md`；假设清单见 `ASSUMPTIONS.md`（全部待确认）。

## 文档导航

- 使用：`docs/user-guide.md`；管理员：`docs/admin-guide.md`
- 部署运维：`docs/ops.md`；上线检查：`docs/launch-checklist.md`
- 接口：`docs/contracts.md`（唯一基准）+ `docs/api.md` + `docs/datachannel-protocol.md`
- 设计：`docs/architecture.md`、`docs/session-state-machine.md`、`docs/self-connect.md`、`docs/uac-session0.md`、`docs/wix-rationale.md`、`docs/ui-choice.md`、`docs/security.md`
- 发布：`docs/release.md` + `docs/release-manifest.md`；测试报告：`docs/reports/`
- 二期：`docs/roadmap-v2.md`；规范引用：`docs/prompts/spec-*.md`

## 许可

MIT（见 LICENSE）。
