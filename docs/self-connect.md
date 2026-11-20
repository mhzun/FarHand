# 防自连接设计说明

> 权威：`docs/prompts/spec-防自连接.md`（三层 fail-fast + S1–S7 枚举）。本页讲实现映射。

## 三层实现映射

| 层 | 位置 | 机制 | 测试 |
|---|---|---|---|
| 第一层 协议（四道校验） | Rust `src/protocol/src/selfconnect.rs` + `session.rs`；Worker `server/src/room-state.ts` | 指纹自比 / 设备ID 自比（互为兜底：指纹缺失→自连，不符→冒用 ROLE_CONFLICT）/ 角色冲突 / ufrag 互异 + 候选回灌 | 卡3 S1–S4 双端用例 |
| 第二层 信令（双键唯一） | Worker `src/do/room.ts`（DO 原子） | 房间ID+角色唯一；重复 join → HTTP 409 + DUPLICATE_JOIN（同设备二次 join 语义，S5） | worker-integration 409 码族 |
| 第三层 UI | Flutter `device_list_page.dart`（灰化不可点）+ `pairing.dart`（自扫检测）；信任库 `trust.rs`（拒绝锁本机指纹） | 本机条目灰化；扫到本机配对码提示"这是本机"不发起信令 | ui_test/core_test（S6/S7） |

## 语义定桩（与 spec 场景枚举对齐的实现口径）

- 指纹相同（含 deviceId 相同且指纹相同）→ SELF_CONNECTION（连到本机）。
- deviceId 相同但指纹不同（冒用）→ ROLE_CONFLICT。
- 同设备同角色二次 join（含并发双发）→ 409 DUPLICATE_JOIN（S5）；不同设备第二台 → T2 SESSION_OCCUPIED（防抢连接策略）。
- 端到端兜底：DataChannel `selfcheck.hello` 见 `docs/datachannel-protocol.md`。

## 测试对照表

`docs/reports/contract-tests.md` §S1–S7（逐条错误码 + 审计 + 纵深防御断言）。
