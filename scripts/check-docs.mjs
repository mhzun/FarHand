#!/usr/bin/env node
// 卡1 验收脚本（卡5 扩展清单后复用）：检查 docs/ 必备文件存在、非空、含必备小节；
// ASSUMPTIONS.md 存在且每条假设标"待确认"。退出码 0 = 齐备。
import { readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const BANNER = "不宣称交付签名产物或真机验证结果";

// 卡1 蓝图清单；卡5 已扩展收尾文档清单（全部必备项见下）。
const DOCS = [
  { file: "docs/architecture.md", mustContain: ["组件拓扑", "mermaid", "信任边界"] },
  { file: "docs/dist-layout.md", mustContain: ["spec-dist规范"] },
  { file: "docs/session-state-machine.md", mustContain: ["lease", "mermaid", "OCCUPIED_PENDING"] },
  { file: "docs/contracts.md", mustContain: ["错误码", "SELF_CONNECTION", "DUPLICATE_JOIN", "SESSION_PREEMPTED", "selfcheck", "turn/credential"] },
  { file: "docs/turn-cost.md", mustContain: ["0.05", "待核实", "1TB"] },
  { file: "docs/wix-rationale.md", mustContain: ["v3", "MajorUpgrade", "Burn"] },
  { file: "docs/build-environment.md", mustContain: ["工具链", "BLOCKED"] },
  // ── 卡5 收尾清单 ──
  { file: "docs/release.md", mustContain: ["assemble-dist", "dist/", "GitHub Release"] },
  { file: "docs/api.md", mustContain: ["turn/credential", "CF-Connecting-IP", "429"] },
  { file: "docs/datachannel-protocol.md", mustContain: ["selfcheck.hello", "16 字节", "0x06"] },
  { file: "docs/self-connect.md", mustContain: ["三层", "SELF_CONNECTION", "ROLE_CONFLICT"] },
  { file: "docs/ui-choice.md", mustContain: ["WebView2", "Preact", "400MB", "≤80MB"] },
  { file: "docs/user-guide.md", mustContain: ["farhand.msi", "请求值非保证值", "--init"] },
  { file: "docs/admin-guide.md", mustContain: ["Cloudflare Access", "PBKDF2", "wrangler secret put"] },
  { file: "docs/ops.md", mustContain: ["wrangler deploy", "TURN", "MajorUpgrade"] },
  { file: "docs/roadmap-v2.md", mustContain: ["Web 控制端", "ghcr.io", "MSIX"] },
  { file: "docs/security.md", mustContain: ["fail-closed", "600000", "审计"] },
  { file: "docs/launch-checklist.md", mustContain: ["UAC", "sha256sum -c", "真机清单"] },
  // 根级元数据
  { file: "README.md", mustContain: ["人工前置清单", "真机验证清单", "BLOCKED"] },
  { file: "CONTRIBUTING.md", mustContain: ["门禁", "BLOCKED 不伪造", "四处同步"] },
  { file: "LICENSE", mustContain: ["MIT"] },
  { file: ".env.example", mustContain: ["TURN_API_KEY", "FLUTTER_STORAGE_BASE_URL"] },
];

const failures = [];
for (const { file, mustContain } of DOCS) {
  const p = join(ROOT, file);
  if (!existsSync(p)) { failures.push(`缺失: ${file}`); continue; }
  const st = statSync(p);
  if (st.size < 50) { failures.push(`过小(${st.size}B): ${file}`); continue; }
  const text = readFileSync(p, "utf8");
  // 蓝图头声明仅要求卡1 六张蓝图文档（卡5 收尾文档与根级元数据不要求）
  const BLUEPRINTS = [
    "docs/architecture.md", "docs/dist-layout.md", "docs/session-state-machine.md",
    "docs/contracts.md", "docs/turn-cost.md", "docs/wix-rationale.md",
  ];
  if (BLUEPRINTS.includes(file) && !text.includes(BANNER)) {
    failures.push(`缺蓝图头声明(“${BANNER}”): ${file}`);
  }
  for (const kw of mustContain) {
    if (!text.includes(kw)) failures.push(`${file} 缺必备内容: ${kw}`);
  }
}

// ASSUMPTIONS.md：存在 + 每条假设标"待确认"
const assumpPath = join(ROOT, "ASSUMPTIONS.md");
if (!existsSync(assumpPath)) {
  failures.push("缺失: ASSUMPTIONS.md");
} else {
  const text = readFileSync(assumpPath, "utf8");
  const items = text.split("\n").filter((l) => /^\s*-\s\*\*A-\d{2}/.test(l));
  if (items.length === 0) failures.push("ASSUMPTIONS.md 无 A-xx 条目");
  for (const line of items) {
    const id = (line.match(/A-\d{2}/) || ["?"])[0];
    if (!line.includes("待确认")) failures.push(`假设 ${id} 未标“待确认”`);
  }
  for (const kw of ["TURN", "WebView2", "设备ID"]) {
    if (!text.includes(kw)) failures.push(`ASSUMPTIONS.md 缺总纲待核实项关键词: ${kw}`);
  }
}

if (failures.length) {
  console.error("check-docs FAIL:");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`check-docs PASS: ${DOCS.length} docs + ASSUMPTIONS.md OK`);
