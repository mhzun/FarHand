# 协作规范（CONTRIBUTING）

## 分支与提交

- 主分支 `main`；功能分支 `feat/<主题>`、修复 `fix/<主题>`、文档 `docs/<主题>`。
- 提交信息：`<卡/域>: <一句话>`（如 `card3: add t3 pending branches`）；每提交可通过对应断言。

## 质量门禁（PR 必过）

| 门禁 | 命令 | 退出码要求 |
|---|---|---|
| 文档齐备 | `node scripts/check-docs.mjs` | 0 |
| Markdown | `npx --yes markdownlint-cli "docs/**/*.md" ASSUMPTIONS.md` | 0 |
| Worker | `cd server && npm test` | 0 |
| Rust | `cargo test --locked --workspace` | 0 |
| Flutter | `cd client && flutter test` | 0 |
| dist（涉及发布） | `node scripts/check-dist.mjs` + `sha256sum -c dist/checksums/all.sha256` | 0 |
| 工作流 | `node scripts/check-workflows.mjs` | 0 |

## 硬性红线（违者打回）

1. **spec 只引用不复述**：`docs/prompts/spec-*.md` 为唯一权威；改动行为先改 spec 再改实现。
2. **错误码与参数四处同步**：`docs/contracts.md` / Worker `room-state.ts` / Rust `params.rs+session.rs` / 卡3 用例——改一处必同步四处。
3. **dist 纪律**：产物只进 `dist/`（.gitignore），发布只从 `dist/` 读取；产物三件套（本体+.sha256+BUILD_INFO.json）缺一不合格。
4. **凭据零落盘**：TURN_API_KEY/pepper/密码哈希/签名密钥一律 `wrangler secret put` 或系统安全存储；不进代码/git/对话。
5. **BLOCKED 不伪造**：缺凭据/设备/环境 → 标 BLOCKED 写清缺什么；禁止替代物、禁止自称通过。
6. **fail-closed 默认**：任何凭据/依赖缺失路径必须结构化报错（TURN_BLOCKED 语义），不降级侥幸。

## 假设管理

`ASSUMPTIONS.md` 每条 A-xx 均标【待确认】；实现改动若依赖某假设，先在 PR 说明并更新该条状态。
