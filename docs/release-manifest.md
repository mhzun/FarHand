# 发布单据 · FarHand v0.1.0（骨架版）

- 版本: 0.1.0（ProductCode 每版变、UpgradeCode 稳定 b9b01856-354e-4a49-bb1c-3fc5fa0fb266）
- git commit: 实际值见各 BUILD_INFO.json git_commit 字段（组装时 HEAD 完整哈希）
- 构建时间/环境指纹: 见各 BUILD_INFO.json（built_at/builder_fingerprint）
- 发布通道: CI artifacts + GitHub Release（由 CI 上传）；**dist/ 在 .gitignore，产物绝不进 git**；ghcr.io 仅二期 Docker 用
- 校验和: dist/checksums/all.sha256（`sha256sum -c` 退出码 0 已复核）；三件套门禁 scripts/check-dist.mjs 退出码 0

## 产物清单（全部从 dist/ 读取；本版全部未签名）

| 产物 | dist 子目录 | 签名 | 校验和 |
|---|---|---|---|
| farhand.msi（安装版主包，声明式服务安装） | windows-setup/ | **UNSIGNED**（README.UNSIGNED.txt 旁置） | 见 all.sha256 |
| farhand-agent.exe（绿色版单文件/被控服务） | windows-portable/ | **UNSIGNED** | 见 all.sha256 |
| farhand-client-debug.apk（Android 控制端） | android/ | debug 签名（release keystore 缺失 → BLOCKED） | 见 all.sha256 |
| worker-bundle.js + wrangler.toml（Worker 部署包） | cloudflare/ | — | 见 all.sha256 |
| FarHand-Setup.exe（Burn 引导器） | windows-setup/ | **BLOCKED 不出本体**（checksums/BLOCKED.md） | — |
| iOS 产物 | ios/ | **BLOCKED 不出本体**（缺 macOS） | — |

**下载页文案提示（红线）**：所有 Windows 产物未签名，SmartScreen 警告属预期；Android 包为 debug 签名，仅限测试。

## 已知限制（继承卡2/卡3 BLOCKED 清单）

1. Burn 引导 Setup.exe：WiX 5.0.2 Bal 扩展本机装载失败（RUNLOG 卡2）——需官方扩展可用环境执行 CI 的 packaging job。
2. Authenticode / Android release 签名：证书缺失。
3. iOS：缺 macOS + Xcode。
4. 被控端运行时能力（采集/注入/信令网络栈/服务守护）：骨架与接口就绪，联调需真机。
5. TURN 真实签发/Worker 真实部署：Cloudflare 账号 + Secret。
6. MSI 生命周期命令级测试：360 安装防护拦截无人值守 msiexec（脚本就绪待放行）。
7. Rust 行覆盖率：cargo-llvm-cov 安装被 360 拦截（3 次 os error 5）。

## 人工前置项（缺一对应功能 BLOCKED）

- `wrangler login` + `wrangler secret put TURN_API_KEY`（+ PBKDF2_PEPPER / ADMIN_PASSWORD_HASH）
- 域名与 TLS 证书（信令 WSS）
- Cloudflare Access 策略配置（/admin、/api/admin 路径圈定）
- Windows 代码签名证书（Authenticode）
- Android release keystore / Apple 开发者签名
- 本机 360 放行（安装测试/llvm-cov）或换用干净 CI 环境
