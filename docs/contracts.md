# 接口契约（信令 / DataChannel / 配对 / TURN 凭据）

> **本卡为文档卡：不宣称交付签名产物或真机验证结果；缺凭据/设备项一律标 BLOCKED（登记于 RUNLOG.md）。**
> 本文件是**卡3 契约测试的唯一基准**：字段与错误码逐一对照；错误码与 `spec-防自连接`、`spec-防抢连接` 保持一致，任何改动须同步三处（本文件、Rust `src/protocol`、Worker `server/`）。

## 0. 错误码统一表（与两个连接 spec 对齐）

| 错误码 | 层 | HTTP/WSS | 触发条件 | 审计事件 |
|---|---|---|---|---|
| `SELF_CONNECTION` | 协议层1-1/1-2 | 信令 error 帧 | 配对指纹自比 / 设备指纹自比（互为兜底） | `self_connection` |
| `ROLE_CONFLICT` | 协议层1-3 | 信令 error 帧 | 同设备同时占控制/被控两角色 | `role_conflict` |
| `ICE_LOOPBACK` | 协议层1-4 | 信令 error 帧 | SDP ufrag 互异校验失败 / ICE 候选回灌 | `ice_loopback` |
| `DUPLICATE_JOIN` | 信令层2 | HTTP 409（join） | 房间ID+角色双键重复加入（含并发双发，DO 内原子） | `duplicate_join` |
| `SESSION_OCCUPIED` | 状态机 | 信令 error 帧 | 第二台接入且策略=拒绝（附脱敏占用信息） | `session_occupied` |
| `SESSION_PREEMPTED` | 状态机 | DataChannel CONTROL | 原控制端被预授权设备强制接管 | `session_takeover` |
| `TAKEOVER_CONFLICT` | 状态机 | 信令 error 帧 | T9 两台并发接管仅一台成功，另一台收此码 | `takeover_conflict` |
| `TURN_BLOCKED` | 凭据 | HTTP 503 | TURN Secret 缺失/签发失败 → fail-closed | `turn_issuance_failed` |
| `RATE_LIMITED` | 限流 | HTTP 429 | 房间创建 >10/min/IP | `rate_limited_room` |
| `RATE_LIMITED_STUN_ONLY` | 限流 | HTTP 200（降级） | TURN 凭据 >5/min/IP → 响应降级为仅 STUN | `rate_limited_turn` |
| `PAIR_EXPIRED` | 配对 | 信令 error 帧 | nonce 不存在/已用/超 5min TTL | `pair_expired` |
| `INVALID_MESSAGE` | 全层 | 信令 error 帧 / DataChannel NAK | 字段缺失/类型未知/帧头非法 | `invalid_message` |
| `UNAUTHORIZED` | 管理面 | HTTP 401/403 | 未过 Cloudflare Access（边缘层，非 Worker 判定） | `admin_access_denied` |

## 1. 通用约定

- 信令传输：WSS（TLS 强制）；消息为 UTF-8 JSON 对象，首字段 `t`（type）。
- 所有请求带 `seq`（单调递增 u32），响应/错误回带同 `seq`。
- 所有 error 帧：`{"t":"error","seq":N,"code":"<错误码>","message":"人类可读"}`。
- 时间字段一律 unix 秒；ID 一律小写 hex/UUID。
- 审计日志为结构化 JSON 单行（`console.log` 承载 + DO 环形缓冲），事件类型枚举：
  `login | pair | connect | file_transfer | power_event | session_takeover | turn_issuance`
  （总纲七类；`self_connection/role_conflict/...` 等失败事件复用对应大类并带 `result:"deny"`）。

## 2. 信令消息类型（Worker ↔ 客户端，WSS）

### 2.1 房间与加入

| 消息 | 方向 | 字段 | 说明 |
|---|---|---|---|
| `create_room` | C→S | `t`,`seq`,`device_id`(24hex),`fingerprint`(32hex),`role`(`controller`\|`agent`) | 创建前先限流（10/min/IP，键=`CF-Connecting-IP`，禁信 X-Forwarded-For） |
| `room_created` | S→C | `t`,`seq`,`room_id`(UUIDv4),`expires_in`(3600) | 房间 1h 过期 |
| `join` | C→S | `t`,`seq`,`room_id`,`role`,`device_id`,`fingerprint`,`pairing_nonce?`(首次),`lease_token?`(重连) | 双键唯一（room_id+role）；首次需配对 nonce |
| `joined` | S→C | `t`,`seq`,`lease_token`,`lease_ttl`(30),`heartbeat_interval`(10),`peers`[] | lease 参数与 spec 参数表一致 |
| `resume` | C→S | `t`,`seq`,`room_id`,`lease_token` | 15s 重连窗口内使用 |
| `resumed` / `leave` / `left` | 双向 | `t`,`seq` (+`room_id`) | `leave` 后 DO → TERMINATING → IDLE |

### 2.2 WebRTC 中转（Worker 不解析内容，仅校验 ufrag 与回灌）

| 消息 | 方向 | 字段 | 说明 |
|---|---|---|---|
| `sdp_offer` / `sdp_answer` | 双向 | `t`,`seq`,`to`,`sdp`,`ufrag` | ufrag 必须与自身已登记 ufrag 互异（层1-4 校验，违者 `ICE_LOOPBACK`） |
| `ice_candidate` | 双向 | `t`,`seq`,`to`,`candidate`(原始 sdp 行),`ufrag` | 服务端维护每端已发候选集，发现回灌（自身候选原样回流）→ `ICE_LOOPBACK` |
| `media_ready` | 双向 | `t`,`seq`,`to` | DataChannel/Track 就绪通知 |

### 2.3 心跳与接管

| 消息 | 方向 | 字段 | 说明 |
|---|---|---|---|
| `heartbeat` | C→S | `t`,`seq`,`lease_token` | 每 10s；续租刷新 TTL 30s |
| `heartbeat_ack` | S→C | `t`,`seq`,`lease_ttl` | TTL 剩余值 |
| `session_takeover` | S→C(被占端)/DataChannel | `t`,`seq`,`reason_code`(`support_request`\|`admin`\|`pre_authorized`) | 结构化接管通知，3s 优雅退出 |
| `takeover_ack` | C→S | `t`,`seq`,`accepted`(bool) | 原端确认退出 |
| `session_terminated` | S→C | `t`,`seq`,`reason`(`normal`\|`idle_timeout`\|`preempted`\|`dead`) | 收尾通知 |

## 3. DataChannel 协议（控制端 ↔ 被控端，P2P DTLS）

### 3.1 帧格式（二进制通道，16 字节定长帧头）

```text
偏移  长度  字段      说明
0     2    magic     0x46 0x48 ("FH")，不符 → 丢弃 + INVALID_MESSAGE 审计
2     1    version   0x01
3     1    type      见 3.2
4     1    flags     bit0=加密无关(DTLS已加密) bit1=分片首 bit2=分片末
5     3    reserved  0x000000
8     4    len       payload 字节数（u32 LE，≤256KiB）
12    4    seq       u32 LE 单调递增（按通道独立计数）
```

### 3.2 帧类型

| type | 名称 | payload | 方向 |
|---|---|---|---|
| 0x01 | VIDEO | VP8/H264 打包帧 | A→C |
| 0x02 | AUDIO | Opus 帧 | A→C |
| 0x03 | INPUT | 键鼠/触控事件（JSON） | C→A |
| 0x04 | FILE_CHUNK | 文件分片（≤128KiB） | 双向 |
| 0x05 | CONTROL | JSON 控制消息（3.4/3.5/3.6） | 双向 |
| 0x06 | SELF_CHECK | 自我校验帧（3.3） | 双向 |

### 3.3 自我校验帧（防自连接与连通性校验的端到端手段）

JSON 文本（type 0x06 或 CONTROL 内 `t:"selfcheck.*"`）：

| 消息 | 字段 | 语义 |
|---|---|---|
| `selfcheck.hello` | `t`,`seq`,`ts`,`device_id`,`fingerprint`,`ufrag` | 双端建立后互发；**对端 device_id/fingerprint 与自身相同 → 立即断开并报 `SELF_CONNECTION`**（层1-1/1-2 的端到端兜底）；ufrag 相同 → `ICE_LOOPBACK` |
| `selfcheck.ping` | `t`,`seq`,`ts` | RTT 测量 |
| `selfcheck.pong` | `t`,`seq`,`ts_echo` | 回带 echo |

### 3.4 画质协商（弱网降档：降帧率 → 降分辨率 → 降码率）

| 消息 | 字段 | 说明 |
|---|---|---|
| `quality.set` | `preset`(`smooth`\|`balanced`\|`sharp`\|`original`)\|`manual{fps,res_h,bitrate_kbps}` | 控制端 → 被控端 |
| `quality.current` | `requested{...}`,`actual{fps,res_h,bitrate_kbps}` | 被控端按系统采集约束请求并**回读真实值**；UI 声明"请求值非保证值" |
| `quality.downgrade` | `stage`(`fps`\|`resolution`\|`bitrate`),`reason`(`rtt`\|`loss`) | 被控端执行侧收到降档指令后回执 |
| `network.stats` | `rtt_ms`,`loss_pct`,`jitter_ms` | 控制端每 2s 上报，驱动 A-21 阈值策略 |

### 3.5 文件传输（安全约束：路径穿越防护、禁写系统目录、白名单、大小上限，见 A-22）

| 消息 | 字段 | 说明 |
|---|---|---|
| `file.offer` | `id`,`name`,`size`,`sha256`,`mode`(`download`\|`upload`) | 超限/黑名单类型 → `INVALID_MESSAGE` + 审计 `file_transfer{result:"deny"}` |
| `file.accept` / `file.reject` | `id`,`reason?` | 接收方决策；默认落地 `%ProgramData%\FarHand\Files`（服务级）或用户下载目录（用户级） |
| `file.chunk` | `id`,`index`,`data`(FILE_CHUNK 帧) | ≤128KiB |
| `file.finish` / `file.abort` | `id`,`sha256_ok`(bool) | 完整性校验失败 → abort |

### 3.6 会话与设备状态

| 消息 | 字段 |
|---|---|
| `session.state` | `state`(`idle`\|`occupied`\|`pending`\|`reconnecting`\|`terminating`),`occupant_hash?` |
| `power.event` | `action`(`lock`\|`signout`\|`restart`\|`shutdown`)，仅安装版服务可执行，写 `power_event` 审计 |

## 4. 配对协议

- 二维码内容（A-19）：`farhand://pair?v=1&did=<24hex>&fp=<32hex>&room=<8位短码>&nonce=<16hex>&ts=<unix秒>`
- 校验链：
  1. 解析后先做**自比**：`fp` == 本机指纹 或 `did` == 本机 did → UI 提示"这是本机"，不发起信令（第三层 S7）。
  2. 信令侧校验 `nonce`（单次有效、5min TTL、与 room 绑定）→ 失败 `PAIR_EXPIRED`。
  3. `did` 必须等于 SHA-256(公钥)前 16 字节对应公钥的 Ed25519 公钥前 12 字节 hex；`fp` 与公钥重新计算值比对 → 不符 `UNAUTHORIZED`。
  4. 通过后写审计 `pair{result:"allow"}`。
- 公钥锁定：配对成功后对端公钥入本机信任库（`%ProgramData%\FarHand\trust.json` / 用户级 `%LOCALAPPDATA%\FarHand\trust.json`），后续连接指纹不符即拒。

## 5. TURN 凭据接口

`POST /turn/credential`（HTTPS，Worker）

### 请求

```text
Headers: Content-Type: application/json
Body: {"room_id":"<uuid>","device_id":"<24hex>","fingerprint":"<32hex>"}
```

### 成功 200（限流 5/min/IP，键=`CF-Connecting-IP`）

```json
{
  "username": "1730000000:abcd1234",
  "credential": "<HMAC-SHA1(apiKey, username) base64>",
  "ttl": 43200,
  "ice_servers": [
    {"urls": ["turn:turn.cloudflare.com:3478?transport=udp", "turn:turn.cloudflare.com:443?transport=udp"], "username": "…", "credential": "…"},
    {"urls": ["stun:stun.cloudflare.com:3478"]}
  ]
}
```

### 失败 503（fail-closed，A-13）

```json
{"error": {"code": "TURN_BLOCKED", "message": "TURN credential issuance unavailable: secret not configured"}}
```

- Secret 缺失（`TURN_API_KEY` 未注入）：绝不硬编码、绝不返回 STUN 之外的侥幸结果 → `TURN_BLOCKED`（占位 Secret 的两分支测试见卡2/卡3）。
- TURN 限流超限：HTTP 200 但 `ice_servers` 仅含 STUN + `"warning":"RATE_LIMITED_STUN_ONLY"`。
- 域名端口口径（总纲事实基线）：`stun.cloudflare.com:3478/udp`、`443/udp`；`turn.cloudflare.com:3478/udp`、`443/udp`。
