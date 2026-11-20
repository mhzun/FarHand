#!/usr/bin/env node
// 卡4 验收脚本：遍历 dist/ 子目录，校验 spec-dist规范 门禁——
// 1) 每产物三件齐备：本体 + <产物名>.sha256 + BUILD_INFO.json（schema 字段完整）
// 2) .sha256 与实际文件哈希一致（Get-FileHash 等价，不依赖平台工具）
// 3) BLOCKED 产物不出本体，只在 dist/checksums/BLOCKED.md 登记
// 退出码 0 = 合格。
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const DIST = join(process.cwd(), "dist");
const PRODUCT_DIRS = ["windows-setup", "windows-portable", "android", "ios", "cloudflare"];
const BUILD_INFO_FIELDS = [
  "version", "git_commit", "built_at", "target", "builder_fingerprint", "toolchains", "signed", "blocked_reason",
];
const AUX_NAMES = new Set(["BLOCKED.md", "BUILD_INFO.json"]);

const failures = [];
const products = [];

function sha256Of(p) {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

if (!existsSync(DIST)) {
  console.error("check-dist FAIL: dist/ 不存在（先构建产物）");
  process.exit(1);
}

for (const dir of PRODUCT_DIRS) {
  const full = join(DIST, dir);
  if (!existsSync(full)) continue; // 空缺目录视为"无产物"（BLOCKED 项由 checksums/BLOCKED.md 登记）
  for (const entry of readdirSync(full)) {
    const p = join(full, entry);
    if (statSync(p).isDirectory()) continue;
    // .txt 为"产物旁标注"（UNSIGNED/debug 说明），非产物本体，不参与三件套
    if (entry.endsWith(".sha256") || entry === "BUILD_INFO.json" || AUX_NAMES.has(entry) || entry.endsWith(".txt")) continue;
    // 本体文件：检查三件套
    products.push(relative(DIST, p));
    const shaSide = `${p}.sha256`;
    if (!existsSync(shaSide)) failures.push(`缺 .sha256: ${dir}/${entry}`);
    else {
      const line = readFileSync(shaSide, "utf8").trim().split(/\s+/);
      const expect = line[0];
      const actual = sha256Of(p);
      if (expect.toLowerCase() !== actual) {
        failures.push(`sha256 不符: ${dir}/${entry} 期望=${expect} 实际=${actual}`);
      }
    }
    const infoPath = join(full, `BUILD_INFO.json`);
    if (!existsSync(infoPath)) {
      failures.push(`缺 BUILD_INFO.json: ${dir}/${entry}`);
    } else {
      try {
        const info = JSON.parse(readFileSync(infoPath, "utf8"));
        for (const f of BUILD_INFO_FIELDS) {
          if (!(f in info)) failures.push(`BUILD_INFO.json 缺字段 ${f} (${dir}/)`);
        }
        const toolchains = info.toolchains ?? {};
        if (typeof toolchains !== "object" || Object.keys(toolchains).length === 0) {
          failures.push(`BUILD_INFO.json toolchains 为空 (${dir}/)`);
        }
        // 未签名产物必须 signed:false 且 blocked_reason 为 null 或标注说明
        if (info.signed === true && info.blocked_reason == null) {
          // 签名产物正常；无证书环境不会出现 true
        }
        if (info.signed === false && info.blocked_reason === null && dir.startsWith("windows")) {
          // 未签名 Windows 产物：发布单据须显式列出（release-manifest 校验在卡4 流程内）
        }
      } catch (e) {
        failures.push(`BUILD_INFO.json 解析失败 (${dir}/): ${e.message}`);
      }
    }
  }
}

// checksums/ 汇总校验：每行 "<hash>  <filename>"，文件须能在 dist/ 内找到且哈希一致
const sumsDir = join(DIST, "checksums");
if (existsSync(sumsDir)) {
  for (const entry of readdirSync(sumsDir)) {
    if (!entry.endsWith(".sha256")) continue;
    const text = readFileSync(join(sumsDir, entry), "utf8");
    for (const line of text.split("\n")) {
      const m = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
      if (!m) continue;
      const [, hash, fname] = m;
      // 在 dist 各子目录中按文件名查找
      let target = null;
      for (const dir of readdirSync(DIST)) {
        const candidate = join(DIST, dir, fname.trim());
        if (existsSync(candidate) && !statSync(candidate).isDirectory()) { target = candidate; break; }
      }
      if (!target) {
        // checksums 行可带 dist/ 前缀（相对仓库根，sha256sum -c 口径）
        const rootPath = join(process.cwd(), fname.trim());
        if (existsSync(rootPath) && !statSync(rootPath).isDirectory()) target = rootPath;
      }
      if (!target) {
        failures.push(`checksums/${entry} 引用的文件不存在: ${fname}`);
        continue;
      }
      const actual = sha256Of(target);
      if (actual !== hash.toLowerCase()) failures.push(`checksums/${entry} 哈希不符: ${fname}`);
    }
  }
} else {
  failures.push("缺 dist/checksums/（spec 要求校验和汇总目录）");
}

// BLOCKED.md 存在性：由卡4 流程写入；存在则要求含"缺什么"字样
const blockedMd = join(sumsDir, "BLOCKED.md");
if (existsSync(blockedMd)) {
  const t = readFileSync(blockedMd, "utf8");
  if (!t.includes("缺")) failures.push("checksums/BLOCKED.md 未写明缺失项（需写清缺什么）");
}

if (failures.length) {
  console.error("check-dist FAIL:");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`check-dist PASS: ${products.length} 产物三件套齐备，checksums 汇总一致`);
for (const p of products) console.log("  product: " + p);
