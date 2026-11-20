# 契约测试报告（卡3）

- 唯一基准: `docs/contracts.md`（错误码统一表 §0 + 字段表）；两个连接 spec 的错误码逐一对照。
- 结论: 契约内错误码与字段**双端（Worker TS / Rust）同构实现且有测试锁定**；未实现项如实标注。

## S1–S7（spec-防自连接）逐条对照

| 场景 | 预期错误码 | Worker 用例 | Rust 用例 | Flutter 用例 | 结论 |
|---|---|---|---|---|---|
| S1 配对指纹自比 | SELF_CONNECTION | room-state: s2_same_fingerprint（指纹命中即自连，含配对语义） | selfconnect: pairing_self_compare + session s2 | — （配对指纹比对在端侧，S7 覆盖 UI 路径） | PASS |
| S2 设备指纹自比（绕过配对） | SELF_CONNECTION | room-state + worker-integration（WS 409 SELF_CONNECTION） | selfconnect: device_self_compare 兜底（指纹缺失→自连） | — | PASS |
| S3 角色冲突（同设备双角色，含反序） | ROLE_CONFLICT | room-state: s3（正反序双断言） | session: s3（正反序双断言） | — | PASS |
| S4 ufrag 互异 + ICE 回灌 | ICE_LOOPBACK | room-state: s4（ufrag 相同 SDP + 候选回灌） | session: s4 + selfconnect | — | PASS |
| S5 重复加入（同房间同角色二次，含并发） | 409 DUPLICATE_JOIN | worker-integration（WS 同设备二次 join 409）+ room-state | session: join（同 deviceId 二次→DuplicateJoin） | — | PASS |
| S6 UI 本机条目灰化；绕 UI 直发仍被一/二层拦截 | —（纵深防御） | worker-integration S2/S5（API 层拦截） | session/selfconnect | ui_test: 本机条目灰化且不可点 | PASS |
| S7 二维码自扫提示不发起 | — | — | trust.lock 拒绝锁本机指纹 | core_test: 本机二维码 → selfScan | PASS |

## T1–T11（spec-防抢连接）逐条对照（假时钟，不真等）

| 场景 | Worker 用例（room-state.test.ts） | Rust 用例（session/tests.rs） | 结论 |
|---|---|---|---|
| T1 首连 IDLE→OCCUPIED+lease | t1_first_join | t1 | PASS（双端） |
| T2 默认拒绝 SESSION_OCCUPIED+脱敏 | t2 + 集成 409 | t2 | PASS（双端） |
| T3 排队三分支（同意/拒绝/超时） | t3（三分支断言） | t3（三分支断言） | PASS（双端；托盘 UI 处置属端侧，BLOCKED 真机） |
| T4 预授权接管（3s 宽限→旧清位→新建立） | t4 | t4 | PASS（双端） |
| T5 越权按拒绝+审计 | t5 | t5 | PASS（双端） |
| T6 45s 判死→RECONNECTING | t6 | t6 | PASS（双端） |
| T7 15s 窗口内 lease 恢复 | t7 | t7 | PASS（双端） |
| T8 窗口过期→IDLE+按序准入 | t8 | t8 | PASS（双端） |
| T9 并发抢占仅一台成功 | t9 | t9 | PASS（双端） |
| T10 正常断开→IDLE+lease 作废 | t10 | t10 | PASS（双端） |
| T11 空闲清房+审计 | t11（心跳保活+媒体空闲） | t11 | PASS（双端） |

## 参数一致性（spec 参数表）

心跳 10 / lease 30 / 死阈 45 / 重连窗口 15 / 空闲清房 600 / 接管宽限 3：
Worker `SESSION_PARAMS`、Rust `params.rs`、卡3 用例、spec 表四处一致（params 测试锁定推导链）。
新增 `pendingDecisionTtlSec=60`（T3 超时）为 **A-34 保守默认，待确认**（spec 参数表未列）。

## DataChannel 自我校验协议（contracts.md §3）

| 项 | 基准 | 用例 | 结论 |
|---|---|---|---|
| 16 字节帧头（magic FH/version/type/flags/len LE/seq LE） | §3.1 | Rust frame::roundtrip / bad_magic_and_len | PASS |
| selfcheck.hello 字段（device_id/fingerprint/ufrag） | §3.3 | Rust selfcheck_hello_roundtrip（对端同值→断开语义由调用方执行） | PASS |
| 画质协商 quality.set/current 请求≠保证值 | §3.4 | Rust quality::requested_is_not_guaranteed + Flutter preset 契约 | PASS |
| 信令消息字段（joined/heartbeat_ack/error 帧） | §2 | worker-integration（joined/lease_token/409 码族） | PASS |

## TURN 凭据接口（contracts.md §5）

| 项 | 用例 | 结论 |
|---|---|---|
| 200 字段（username/credential/ttl 43200/ice_servers TURN+STUN） | turn.test 分支2 | PASS |
| 503 fail-closed（TURN_BLOCKED） | turn.test 分支1 + 集成 | PASS |
| 超限降级仅 STUN（200+warning） | turn.test | PASS |
| 坏请求 400 INVALID_MESSAGE | turn.test | PASS |

## 未实现/未测（诚实登记，非契约违背）

| 项 | 位置 | 状态 |
|---|---|---|
| PAIR_EXPIRED nonce 校验（信令侧完整链路） | Worker join（nonce 校验未接） | BLOCKED：配对信令流待接（卡2 BLOCKED 继承） |
| login 审计真实链路 | /api/admin/login（实现已就绪，需 Access 边缘+真实凭据） | BLOCKED |
| file_transfer/power_event 审计 | 端侧 DataChannel/服务执行层 | BLOCKED（真机/集成） |
| TAKEOVER_CONFLICT DataChannel 通知面 | 状态机返回码已测（t9） | PASS（码层）；通知面属端侧 BLOCKED |
