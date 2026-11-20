# RUNLOG · FarHand 无人值守施工日志

> 环境：见 `docs/build-environment.md`。假设：见 `ASSUMPTIONS.md`（全部待确认）。
> 无人值守模式：禁止提问；歧义走假设+保守默认；缺凭据/设备按总纲 BLOCKED 门禁处理。

## 卡1 · 架构蓝图 · 2026-11-20T23:35+08:00

状态: PASS

断言:

| 断言 | 命令 | 退出码 | 产物 | 结论 |
|---|---|---|---|---|
| docs 齐备 + ASSUMPTIONS 逐条待确认 | `node scripts/check-docs.mjs` | 0 | scripts/check-docs.mjs 校验输出（7 docs + ASSUMPTIONS OK，含必备小节/关键词/蓝图头声明） | PASS |
| Markdown 校验 | `npx --yes markdownlint-cli "docs/**/*.md" ASSUMPTIONS.md` | 0 | 终端（0 error；`docs/prompts/` 为用户原始输入文档，经 `.markdownlintignore` 排除，不改动原文） | PASS |

BLOCKED: 无（纯文档卡，无凭据依赖，符合"应当全 PASS"预期）

产物清单:
- `ASSUMPTIONS.md`（A-01~A-33，逐条待确认，含总纲待核实三项 A-28~A-30）
- `docs/build-environment.md`（环境声明；Rust 1.100.0 GNU / Flutter 3.50.1 / WiX 5.0.2 / Android SDK 36 / Node 22.23.2；网络可达性与缺失凭据清单）
- `docs/architecture.md`（拓扑 + 数据流 + 信任边界 mermaid）
- `docs/dist-layout.md`（只引用 spec-dist规范 + 落地映射）
- `docs/session-state-machine.md`（状态机图 + T1/T2/T4/T6-T8 时序 + 参数一致性推导）
- `docs/contracts.md`（错误码统一表 + 信令/DataChannel/配对/TURN 凭据字段表；卡3 契约测试唯一基准）
- `docs/turn-cost.md`（成本表按 $0.05/GB；限额与占比全标注估算/待核实）
- `docs/wix-rationale.md`（v3 EOL + 选 v5 四点理由）
- `scripts/check-docs.mjs`（卡5 将扩展清单复用）
- `.markdownlint.json` / `.markdownlintignore`
- 仓库骨架：`server/ src/ client/ deploy/wix/ build/ scripts/ docs/` + `.gitignore`（dist/ 已忽略）

环境备注（下一卡用）:
- Rust 走 TUNA 镜像安装成功（官方 static.rust-lang.org 大流量被重置）；flutter/pub 全程需 `FLUTTER_STORAGE_BASE_URL=https://storage.flutter-io.cn`、`PUB_HOSTED_URL=https://pub.flutter-io.cn`
- Android SDK 36.0.0 可用（flutter doctor √）；gradle 依赖可达性待卡2 实测
- VS 2026 在装但无 C++ 工具集 → Rust 用 GNU 工具链（A-03）

下一卡注意: 卡2 按 Worker → Rust → WiX → Flutter 顺序实现；Worker 断言 dry-run/npm test 不需账号；Rust 走 `cargo build --release --locked`（先 `cargo generate-lockfile` 再加 `--locked`）；flutter 命令必带镜像环境变量。
