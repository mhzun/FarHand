# 防抢连接 · 单槽状态机与 lease

> **本卡为文档卡：不宣称交付签名产物或真机验证结果；缺凭据/设备项一律标 BLOCKED（登记于 RUNLOG.md）。**
> 权威规范：[`docs/prompts/spec-防抢连接.md`](prompts/spec-防抢连接.md)（5 态定义、参数表、三种第二台策略、接管流程、T1–T11 场景）。本文只展开时序与参数一致性说明，不复述 spec。

## 1. 状态机图（mermaid）

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> OCCUPIED: T1 首连成功（lease 签发）
  IDLE --> OCCUPIED_PENDING: 排队策略下第二台接入
  OCCUPIED --> OCCUPIED: 心跳/续租（10s 周期，lease TTL 30s 刷新）
  OCCUPIED --> RECONNECTING: 连续 45s 无心跳判死（T6）
  RECONNECTING --> OCCUPIED: 15s 窗口内凭 lease token 恢复（T7）
  RECONNECTING --> TERMINATING: 15s 窗口过期（T8）
  OCCUPIED --> TERMINATING: 正常 close（T10）/ 接管完成（T4）
  OCCUPIED_PENDING --> OCCUPIED: 原端退出后按序准入（T8）
  OCCUPIED_PENDING --> [*]: 拒绝/超时自动拒绝（T3）
  TERMINATING --> IDLE: 清理完成
  OCCUPIED --> IDLE: 空闲清房（10min 无输入/画面请求，T11）
```

## 2. lease 参数一致性说明（实现与测试统一口径，数值以 spec 参数表为准）

| 参数 | 值 | 一致性约束（本文新增的解释，不改数值） |
|---|---|---|
| 心跳/续租间隔 | 10s | 控制端定时器周期；服务端容差 ±2s（网络抖动），实现用可注入时钟 |
| lease TTL | 30s | 每次续租刷新为 now+30s；TTL 必须 > 心跳间隔（30 > 10 ✓），否则正常网络抖动即误判 |
| 死连接阈值 | 45s | = 3 次心跳丢失（3×10=30）+ 15s 宽限；必须 > lease TTL（45 > 30 ✓），保证 TTL 过期先于判死只有一个来源 |
| 重连窗口 | 15s | 判死后槽位保留期；窗口内 lease token 有效，窗口 < 空闲清房周期 |
| 空闲清房 | 10min | 有连接但零输入/零画面请求；远大于任何会话参数，避免误清活跃会话 |
| 接管优雅退出 | 3s | `session_takeover` 后给原控制端的缓冲；旧连接 close 完成前新连接不得建媒体通道（WebRTC 层单 PeerConnection） |

**推导链（防参数漂移）**：心跳 10s < lease TTL 30s < 死阈值 45s < 重连窗口与死阈值的和的语义边界 < 空闲清房 600s；接管宽限 3s 独立于 lease，但必须小于死阈值，否则接管与判死竞态。以上任何值改动须同步 spec 参数表、Rust `src/protocol` 常量、Worker DO 常量、卡3 用例四处。

## 3. 关键时序（mermaid sequenceDiagram）

### T1/T2 · 首连成功与默认拒绝

```mermaid
sequenceDiagram
  participant C1 as 控制端A
  participant DO as Room DO
  participant C2 as 控制端B
  C1->>DO: join(room, role=controller)
  DO->>DO: 防自连接第二层双键唯一检查
  DO-->>C1: joined + lease_token(30s TTL)
  Note over DO: IDLE → OCCUPIED
  C2->>DO: join(room, role=controller)
  DO-->>C2: error SESSION_OCCUPIED + 脱敏占用信息（设备名哈希/接入时长）
  Note over DO: 槽位不变；策略=排队时 C2 进 OCCUPIED_PENDING
```

### T4/T5 · 强制接管（预授权）与越权

```mermaid
sequenceDiagram
  participant C2 as 控制端B(预授权)
  participant A as 被控端
  participant DO as Room DO
  participant C1 as 控制端A
  C2->>DO: takeover_request(reason)
  DO->>A: 校验预授权表；未预授权→按拒绝处理并写审计（T5）
  A->>C1: session_takeover{reason_code}
  Note over C1: 3s 优雅退出窗口
  A->>A: close 旧 PeerConnection（完成后才允许新连接建媒体）
  A-->>C1: SESSION_PREEMPTED
  C1-->>DO: leave / 断开
  DO-->>C2: joined + 新 lease
  Note over DO: OCCUPIED → TERMINATING → OCCUPIED（无脏态）
```

### T6/T7/T8 · 判死、窗口内重连、窗口过期

```mermaid
sequenceDiagram
  participant C1 as 控制端A
  participant DO as Room DO
  participant C2 as 排队控制端B
  Note over C1,DO: 45s 无心跳（假时钟注入，不真等）
  DO->>DO: 判死 → RECONNECTING（槽位保留）
  alt 15s 内凭 lease token 恢复
    C1->>DO: reconnect(lease_token)
    DO-->>C1: resumed → OCCUPIED（不触发新配对，T7）
  else 窗口过期
    DO->>DO: TERMINATING 清理 → IDLE（T8）
    DO-->>C2: 按序准入 → OCCUPIED
  end
```

## 4. 实现落点与测试绑定

- Rust 实现：`src/protocol/src/session.rs`（状态机 + 可注入时钟），被控端 `src/agent` 调用。
- Worker 实现：`server/src/do/room.ts`（同构常量 + Hibernatable WebSocket 心跳驱动）。
- 卡3 用例：T1–T11 逐条建用例（`docs/reports/contract-tests.md`），全部用假时钟，错误码断言对照 `docs/contracts.md`。
