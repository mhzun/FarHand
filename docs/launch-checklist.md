# 上线检查清单

> 逐项通过才可对外发布；任何一项缺失对应功能保持 BLOCKED。

## 凭据与账号

- [ ] Cloudflare 账号 + `wrangler login`
- [ ] `wrangler secret put TURN_API_KEY`（并核验 fail-closed→签发翻转）
- [ ] `wrangler secret put PBKDF2_PEPPER`、`ADMIN_PASSWORD_HASH`（生产值）
- [ ] Cloudflare Access 策略圈定 `/admin`、`/api/admin`
- [ ] 账单告警（TURN 计费）

## 域名与传输

- [ ] 信令域名 + TLS（WSS）
- [ ] 客户端信令地址配置（FARHAND_SIGNALING_URL）

## 签名

- [ ] Authenticode：Setup.exe/MSI/主程序/服务 exe
- [ ] Android release keystore
- [ ] （iOS 上架）开发者签名

## 构建门禁（全部退出码 0）

- [ ] `node scripts/check-docs.mjs`
- [ ] `cd server && npm test`；`npx wrangler deploy --dry-run`
- [ ] `cargo test --locked --workspace`；`cargo build --release --locked`
- [ ] `cd client && flutter test`
- [ ] `bash scripts/assemble-dist.sh && node scripts/check-dist.mjs && sha256sum -c dist/checksums/all.sha256`
- [ ] `node scripts/check-workflows.mjs`

## 真机清单（全部人工通过）

- [ ] UAC 窗口画面与操作
- [ ] 登录画面（会话 0）连接
- [ ] 无人值守重启后自动重连
- [ ] WebView2 真机内存曲线（对照 docs/ui-choice.md 基线，超 20% 判回归）
- [ ] MSI 安装/升级/修复/卸载全流程（含弹窗）

## 发布物

- [ ] dist/ 三件套齐备 + `sha256sum -c` 通过
- [ ] release-manifest.md 更新（UNSIGNED/BLOCKED/人工前置）
- [ ] release-notes 写明已知限制
