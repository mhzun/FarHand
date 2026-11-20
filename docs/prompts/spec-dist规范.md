# spec · 构建产物目录规范

仓库根只放源码与工程元数据（src/、client/、server/、deploy/、build/、docs/、scripts/、README、LICENSE、wrangler.toml、Cargo.toml、pubspec.yaml、package.json、docker-compose.yml 预留、.env.example）。禁止把编译/打包/签名产物、日志、临时文件提交或散落到源码目录。

## 输出统一收敛到 dist/
dist/ 在 .gitignore 中忽略；二进制发布走 CI artifacts + GitHub Release，不走 git；ghcr.io 仅二期 Docker 镜像用。

子目录：
- dist/windows-setup/（安装版 MSI + Setup.exe）
- dist/windows-portable/（绿色版单文件 exe）
- dist/android/、dist/ios/
- dist/web/（二期）、dist/docker/（二期）
- dist/cloudflare/（Worker 部署包）
- dist/checksums/（全部产物与压缩包的 .sha256 汇总）、dist/release-notes/

## 每产物固定三件
1. 产物本体
2. `<产物名>.sha256`（SHA-256 校验行，格式兼容 `sha256sum -c`：`<hash>  <文件名>`）
3. `BUILD_INFO.json`，schema：
```json
{
  "version": "semver",
  "git_commit": "完整 hash",
  "built_at": "ISO8601 UTC",
  "target": "如 windows-x64 / android-arm64",
  "builder_fingerprint": "构建环境指纹（OS+工具链版本摘要）",
  "toolchains": { "rust": "...", "node": "...", "flutter": "...", "wix": "..." },
  "signed": false,
  "blocked_reason": null
}
```
未签名产物 `signed:false`；BLOCKED 产物不出本体，只在 dist/checksums/ 留 `BLOCKED.md` 说明缺什么。

## 门禁
CI 必须把 dist/ 各子目录分别打包成独立压缩包供发布（压缩包本身也带三件）；任何产物不在 dist/ 对应子目录即构建不合格；发布流程只允许从 dist/ 读取。