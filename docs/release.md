# 发布文档

> 流程权威：`docs/prompts/spec-dist规范.md`；单据：`docs/release-manifest.md`；本页只讲操作顺序。

## 发布流程（按序）

1. `cargo build --release --locked --workspace`（被控/宿主 exe）
2. `cd client && flutter build apk --debug`（release 需签名 → 人工前置）
3. `cd server && npx wrangler deploy --dry-run --outdir dist-bundle`（真部署需 Cloudflare 账号）
4. WiX：`wix build -arch x64 -o farhand.msi farhand.wxs -ext WixToolset.Util.wixext`（Setup.exe 需 Bal 扩展可用环境）
5. `bash scripts/assemble-dist.sh`（组装 dist/ 三件套 + checksums + BLOCKED.md + release-notes）
6. 门禁：`node scripts/check-dist.mjs` = 0；`sha256sum -c dist/checksums/all.sha256` = 0
7. 更新 `docs/release-manifest.md`（版本/UNSIGNED/BLOCKED/人工前置）与 `dist/release-notes/`
8. CI（`.github/workflows/ci.yml`）上传 artifact 与 GitHub Release；产物绝不进 git

## 红线

- 发布只允许从 `dist/` 读取；从源码目录直接发包即不合格。
- 未签名产物必须在单据与下载页显式提示（SmartScreen 属预期）。
