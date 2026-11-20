# dist 布局说明

> **本卡为文档卡：不宣称交付签名产物或真机验证结果；缺凭据/设备项一律标 BLOCKED（登记于 RUNLOG.md）。**

## 规范来源（只引用，不复述）

构建产物目录与发布规范的**唯一权威**是 [`docs/prompts/spec-dist规范.md`](prompts/spec-dist规范.md)。
本文只做指向性说明与本项目落地映射，不复制其规则条文。

## 本项目落地映射

| 产物 | dist 子目录 | 由谁产出（卡2） | 签名状态预期 |
|---|---|---|---|
| 安装版 MSI + Setup.exe | `dist/windows-setup/` | WiX 5.0.2（`deploy/wix/`） | 无证书 → `UNSIGNED` |
| 绿色版单文件 exe | `dist/windows-portable/` | Rust 被控/宿主合并入口 | 无证书 → `UNSIGNED` |
| Android APK（debug） | `dist/android/` | Flutter | 无 release 签名 → 仅 debug 并标注 |
| iOS 产物 | `dist/ios/` | Flutter | 无 macOS/Xcode → 整体 BLOCKED |
| Worker 部署包 | `dist/cloudflare/` | `npx wrangler deploy --dry-run --outdir` | — |
| 校验和汇总 | `dist/checksums/` | 卡4（含 `.sha256` 与 `BLOCKED.md`） | — |
| 发布说明 | `dist/release-notes/` | 卡4 | — |
| Web / Docker | `dist/web/`、`dist/docker/` | 二期，不建 | — |

三件套（本体 + `.sha256` + `BUILD_INFO.json`）schema、CI 打包门禁、`dist/` 进 `.gitignore`、
发布只从 `dist/` 读取等规则，一律以 spec 为准；卡4 以 `scripts/check-dist.mjs` 机械化执行 spec 门禁。
