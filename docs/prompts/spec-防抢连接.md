# spec · 防抢连接（单槽状态机 + lease）

默认先到先得，后来不踢前。被控端同一时刻只服务一个控制端。

## 状态机（5 态）
IDLE / OCCUPIED / OCCUPIED_PENDING / RECONNECTING / TERMINATING。
- IDLE：可接入。
- OCCUPIED：已有活跃控制端。
- OCCUPIED_PENDING：排队/接管协商中。
- RECONNECTING：原控制端失联，重连窗口内。
- TERMINATING：会话收尾，清理后回 IDLE。

## 参数表（统一口径，实现与测试以此为准）
| 参数 | 值 | 说明 |
|---|---|---|
| 心跳/续租间隔 | 10s | 控制端每 10s 发心跳并续租 |
| lease TTL | 30s | 每次续租刷新 |
| 死连接阈值 | 45s | 连续 45s 无心跳判死（≥3 次心跳丢失 + 宽限） |
| 重连窗口 | 15s | 判死后保留槽位 15s，原控制端可凭 lease token 恢复 |
| 空闲清房 | 10min | 连接存活但无任何输入/画面请求 10min → 清房 |
| 接管优雅退出 | 3s | session_takeover 后给原控制端 3s |

## 第二台连接策略（3 种预设，被控端可配）
- **拒绝**（默认）：返回 `SESSION_OCCUPIED`，附占用者脱敏信息（设备名哈希/接入时长，不泄露身份）。
- **排队**：进 OCCUPIED_PENDING，托盘三按钮处置（同意接管 / 拒绝 / 忽略超时自动拒绝）。
- **强制**：仅后台预授权的高优先级设备可触发；未预授权设备请求强制 → 按拒绝处理。触发后返回原控制端 `SESSION_PREEMPTED`。

## 接管流程
先向被占端发结构化 `session_takeover`（含原因码），给 3s 优雅退出，再由被控端主动 close 旧连接；WebRTC 层同一时刻仅一条活跃 PeerConnection。旧连接 close 完成前新连接不得建立媒体通道。

## 测试（十一场景，卡3 逐条建用例 T1–T11，用可注入假时钟，不真等）
- T1 首连成功：IDLE→OCCUPIED，lease 签发。
- T2 默认拒绝：第二台收 SESSION_OCCUPIED + 脱敏信息，槽位不变。
- T3 排队处置：三按钮各一分支（同意→接管流程；拒绝→回 OCCUPIED；超时→自动拒绝）。
- T4 强制接管（已预授权）：session_takeover→3s→旧 close→新建立，原端收 SESSION_PREEMPTED。
- T5 强制越权（未预授权）：按拒绝处理，审计日志记录越权尝试。
- T6 心跳超时：45s 无心跳→判死→RECONNECTING，槽位保留。
- T7 窗口内重连：15s 内凭 lease token 恢复→OCCUPIED，不触发新配对。
- T8 窗口过期：→TERMINATING→IDLE；排队者按序准入。
- T9 并发抢占：两台同时请求接管，仅一台成功，另一台收冲突错误码，状态机无脏态。
- T10 正常断开：主动 close→TERMINATING→IDLE，lease 作废。
- T11 空闲清房：10min 无操作→清房→IDLE，审计日志记录。