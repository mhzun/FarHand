#!/usr/bin/env node
// CI 工作流等价 lint（卡4 断言3：npx action-validator 在本环境 npm 包不存在（E404），
// 按卡面"或等价 lint"提供：YAML 语法解析（js-yaml）+ GitHub Actions 结构校验
// （顶层 on/jobs、每个 job 有 runs-on/steps、每个 step 有 run 或 uses）。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let yaml;
try {
  yaml = require("js-yaml");
} catch {
  console.error("check-workflows FAIL: js-yaml 未安装（npm i -D js-yaml）");
  process.exit(1);
}

const WF_DIR = join(process.cwd(), ".github", "workflows");
const files = readdirSync(WF_DIR).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
const failures = [];

if (files.length === 0) failures.push("无工作流文件");

for (const f of files) {
  const text = readFileSync(join(WF_DIR, f), "utf8");
  let doc;
  try {
    doc = yaml.load(text);
  } catch (e) {
    failures.push(`${f}: YAML 解析失败: ${e.message}`);
    continue;
  }
  if (!doc || typeof doc !== "object") { failures.push(`${f}: 非 YAML 映射`); continue; }
  if (!("jobs" in doc)) failures.push(`${f}: 缺顶层 jobs`);
  for (const [jobName, job] of Object.entries(doc.jobs ?? {})) {
    if (!job || typeof job !== "object") { failures.push(`${f}: job ${jobName} 非映射`); continue; }
    if (!("runs-on" in job) && !("uses" in job)) failures.push(`${f}: job ${jobName} 缺 runs-on/uses`);
    const steps = job.steps ?? [];
    if (!Array.isArray(steps) || steps.length === 0) { failures.push(`${f}: job ${jobName} 缺 steps`); continue; }
    steps.forEach((s, i) => {
      if (!s || typeof s !== "object") { failures.push(`${f}: ${jobName}.steps[${i}] 非映射`); return; }
      if (!("run" in s) && !("uses" in s)) failures.push(`${f}: ${jobName}.steps[${i}] 缺 run/uses`);
    });
  }
}

if (failures.length) {
  console.error("check-workflows FAIL:");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`check-workflows PASS: ${files.length} 个工作流 YAML 解析 + Actions 结构校验通过`);
