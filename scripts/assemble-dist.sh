#!/usr/bin/env bash
# 卡4：按 spec-dist规范 组装 dist/（三件套 + checksums + BLOCKED.md + release-notes）。
# 发布流程只从本脚本产出的 dist/ 读取；产物绝不进 git（dist/ 在 .gitignore）。
set -euo pipefail
ROOT="G:/File/Project/FarHand"
cd "$ROOT"
VERSION="0.1.0"
COMMIT=$(git rev-parse HEAD)
BUILT_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
TARGET="windows-x64"
FINGER="windows-x64; win10.0.26300.9550; node v22.23.2; rust stable-x86_64-pc-windows-gnu 1.100.0; flutter stable 3.50.1; dotnet 11.0.100; wix 5.0.2; git 2.56.0.windows.4"
TOOLCHAINS='{"rust":"1.100.0-gnu","node":"22.23.2","flutter":"3.50.1","wix":"5.0.2"}'

rm -rf dist
mkdir -p dist/windows-setup dist/windows-portable dist/android dist/cloudflare dist/checksums dist/release-notes

# ── 产物落位 ──────────────────────────────────────────────
cp deploy/wix/farhand.msi dist/windows-setup/farhand.msi
cp /c/Users/Administrator/farhand-target/release/farhand-agent.exe dist/windows-portable/farhand-agent.exe
cp client/build/app/outputs/flutter-apk/app-debug.apk dist/android/farhand-client-debug.apk
cp server/dist-bundle/index.js dist/cloudflare/worker-bundle.js
cp server/wrangler.toml dist/cloudflare/wrangler.toml

# ── UNSIGNED 产物旁标注（总纲/卡4 门禁：无证书只出未签名产物并标注）────────
cat > dist/windows-setup/README.UNSIGNED.txt << 'EOF'
本目录产物未签名（Authenticode 证书缺失 → BLOCKED，RUNLOG 卡2/卡4）。
SmartScreen 警告属预期；发布单据 docs/release-manifest.md 显式列出。
EOF
cp dist/windows-setup/README.UNSIGNED.txt dist/windows-portable/README.UNSIGNED.txt
cat > dist/android/README.SIGNED-DEBUG.txt << 'EOF'
本 APK 为 debug 签名（release 签名缺失 → BLOCKED）。仅限开发/测试分发。
EOF

# ── 三件套：BUILD_INFO.json（每产物目录一份）────────────────
mkinfo() { # mkinfo <dir> <target> <signed> <blocked_reason>
  local dir="$1" tgt="$2" signed="$3" reason="$4"
  cat > "dist/$dir/BUILD_INFO.json" << EOF
{
  "version": "$VERSION",
  "git_commit": "$COMMIT",
  "built_at": "$BUILT_AT",
  "target": "$tgt",
  "builder_fingerprint": "$FINGER",
  "toolchains": $TOOLCHAINS,
  "signed": $signed,
  "blocked_reason": $reason
}
EOF
}
mkinfo windows-setup "$TARGET" false '"Authenticode certificate missing: MSI unsigned (UNSIGNED); Burn Setup.exe build blocked by Wix Bal ext environment"'
mkinfo windows-portable "$TARGET" false '"Authenticode certificate missing: exe unsigned (UNSIGNED)"'
mkinfo android "android-arm64+armv7+x64" false '"Debug signing only: release keystore missing"'
mkinfo cloudflare "workers" null 'null'

# ── 三件套：每产物一个 <产物名>.sha256（sha256sum -c 兼容："<hash>  <filename>"）──
for d in windows-setup windows-portable android cloudflare; do
  ( cd "dist/$d" && for f in $(ls | grep -v -E "^(BUILD_INFO\.json|.*\.sha256)$"); do
      case "$f" in *.txt) continue;; esac
      sha256sum "$f" > "$f.sha256"
    done )
done
# checksums/ 汇总：产物本体哈希，行路径相对仓库根（断言在根执行 sha256sum -c）
: > dist/checksums/all.sha256
for d in windows-setup windows-portable android cloudflare; do
  ( cd "dist/$d" && for f in $(ls | grep -v -E "^(BUILD_INFO\.json|.*\.sha256)$"); do
      case "$f" in *.txt) continue;; esac
      sha256sum "$f" | sed "s|\*|*dist/$d/|" >> ../../dist/checksums/all.sha256
    done )
done

# ── checksums/BLOCKED.md（BLOCKED 产物登记：缺什么）──────────
cat > dist/checksums/BLOCKED.md << 'EOF'
# BLOCKED 产物登记（spec-dist规范：BLOCKED 产物不出本体，仅此处说明缺什么）

| 产物 | 子目录 | 缺什么 | 继承 |
|---|---|---|---|
| FarHand-Setup.exe（Burn 引导器） | windows-setup | WiX 5.0.2 Bal 扩展在本机无法装载（schema 注册失败/缓存 damaged，疑似 360 干扰）；需官方扩展可用环境构建 | RUNLOG 卡2 |
| farhand-client-release.apk | android | Android release 签名 keystore | RUNLOG 卡2 |
| iOS 产物 | ios | macOS + Xcode（整体 BLOCKED） | RUNLOG 卡2 |
| Authenticode 签名 | windows-setup/windows-portable | Windows 代码签名证书 | RUNLOG 卡2 |
EOF

# ── release-notes ─────────────────────────────────────────
cat > dist/release-notes/RELEASE-NOTES-0.1.0.md << 'EOF'
# FarHand（远手）v0.1.0 · 首版发布说明（骨架）

- 本版为可构建、可测试的端到端骨架：Worker 信令/限流/TURN fail-closed + 防抢连接状态机（双端同构）+ 防自连接三层 + Rust 被控/宿主 + WiX MSI（未签名）+ Android debug APK + Flutter 控制端逻辑。
- 已知限制：见 docs/release-manifest.md 与 RUNLOG 卡2/卡3/卡4 BLOCKED 清单（签名/部署/真机/媒体栈集成）。
- MIT 许可；源码仓库即本文档集所描述结构。
EOF

echo "DIST_ASSEMBLED"
find dist -type f | sort
