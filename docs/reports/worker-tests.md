# Worker 测试报告（卡3）

- 命令: `npm test`（vitest + miniflare 编程式集成；@cloudflare/vitest-pool-workers 在本机 Windows 生成损坏 SELF 虚拟模块，见 RUNLOG 卡2，功能等价改用 miniflare 加载 wrangler dry-run 真实 bundle）
- 退出码: **0**
- 用例数: **30**（room-state 16 + turn 4 + admin-auth 5 + worker-integration 5）
- 通过: 30 / 失败: 0

## 用例分布

| 文件 | 组 | 覆盖 |
|---|---|---|
| room-state.test.ts | T1–T11（TS 侧状态机，假时钟） | 与 Rust 同构：T1/T2/T3(三分支)/T4/T5/T6/T7/T8/T9/T10/T11 + S1–S4 + fail-fast 审计断言 |
| turn.test.ts | TURN 两分支 | 无 Secret→503 TURN_BLOCKED；有占位 Secret→200 签发（TTL 43200 + TURN/STUN ice_servers）；限流超限→仅 STUN；坏 JSON→400 |
| admin-auth.test.ts | 安全（总纲密码红线） | PBKDF2 ≥600k 迭代断言、盐随机、pepper 参与、防枚举耗时相近（假哈希同迭代数）、篡改哈希 deny（恒时比较语义） |
| worker-integration.test.ts | 集成（miniflare 真实 bundle） | health、房间创建限流第 11 次→429、/admin Access 占位、TURN 无 Secret 集成级 fail-closed、WS join 101+joined→S5 409 DUPLICATE_JOIN→T2 409 SESSION_OCCUPIED、S2 同指纹 409 SELF_CONNECTION |

## 审计日志覆盖（七类事件口径）

- 已断言（Worker 侧）：connect（join allow/deny）、session_takeover（allow/deny）、turn_issuance（allow）、turn_issuance_failed（deny）、self_connection/role_conflict/ice_loopback/duplicate_join/session_occupied/takeover_conflict/idle_timeout（deny/allow 分支）——结构化 JSON 单行输出。
- BLOCKED/N-A：login（管理面真实凭据链路需 Access 边缘部署）、pair（配对 nonce 校验完整实现待接信令流）、file_transfer/power_event（端侧 DataChannel/服务执行层，非 Worker 职责）→ 见 summary.md。
