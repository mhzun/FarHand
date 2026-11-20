# FarHand 架构蓝图

> **本卡为文档卡：不宣称交付签名产物或真机验证结果；缺凭据/设备项一律标 BLOCKED（登记于 RUNLOG.md）。**
> 本文档为卡1 交付物；事实基线见 `docs/prompts/01-总纲.md`；dist 布局只引用 spec，不复述。

## 1. 组件拓扑

| 组件 | 技术 | 职责 | 仓库位置 |
|---|---|---|---|
| 信令与凭据服务 | Cloudflare Worker（TS） | WSS 信令中转、房间创建限流、`/turn/credential` 签发（fail-closed）、审计日志、配对校验 | `server/` |
| 房间单槽 | Durable Object（每房间一实例） | 防抢连接状态机（5 态）+ lease 续租 + 防自连接第二层（房间ID+角色双键唯一） | `server/src/do/` |
| 限流器 | Durable Object（全局单实例） | 两条独立滑动窗口限流（房间创建 10/min/IP、TURN 5/min/IP） | `server/src/do/ratelimit.ts` |
| STUN/TURN | Cloudflare Realtime（stun/turn.cloudflare.com） | P2P 打洞失败时的中继回退；纯 P2P 不产生 TURN 流量 | 外部服务（无账号 → 真实签发 BLOCKED） |
| 被控服务 | Rust（`x86_64-pc-windows-gnu`） | Windows.Graphics.Capture 优先 / DXGI 兜底采集、SendInput 键鼠注入、配对、防自连接第一/三层、托盘原生 UI、无人值守服务（安装版） | `src/agent` |
| 控制端宿主 | Rust | WebView2 承载富 UI、WebRTC（webrtc-rs）媒体栈、跨会话 RPC 到服务 | `src/host` |
| Windows 富 UI | Preact（红线：仅控制模式可用 WebView2） | 设备列表/四档画质/滑杆/文件传输 UI | `deploy/webui`（构建产物进宿主资源） |
| 移动控制端 | Flutter（Android/iOS） | 画面渲染（flutter_webrtc）、键鼠/触控映射、扫码配对、设备列表本机条目灰化 | `client/` |
| 安装器 | WiX v5.0.2 | MSI + Burn Setup.exe、服务声明式安装、MajorUpgrade | `deploy/wix/` |

## 2. 数据流（mermaid）

```mermaid
flowchart LR
  subgraph Client[控制端]
    H[宿主 Rust host / Flutter]
    UI[WebView2+Preact / Flutter UI]
  end
  subgraph CF[Cloudflare 边缘]
    W[Worker: 信令/限流/凭据/审计]
    DO[(Room DO: 状态机+lease)]
    DO2[(RateLimit DO)]
    AC[Cloudflare Access: /admin 圈定 边缘策略]
  end
  subgraph AgentSide[被控端]
    A[Rust agent 服务/托盘]
    C[采集 WinGraphicsCapture/DXGI]
    I[注入 SendInput]
  end
  T[Cloudflare Realtime STUN/TURN]

  H --> UI
  H -- WSS TLS --> W
  W --- DO
  W --- DO2
  A -- WSS TLS --> W
  AC -.-> W
  H <-. DTLS/SRTP P2P .-> A
  H -. 回退 .-> T
  T -. 中继 .-> A
  A --- C
  A --- I
```

要点：

- 信令只中转 SDP/ICE（并做 ufrag/回灌校验与双键唯一约束），不解析媒体。
- 媒体走 WebRTC DataChannel/MediaStream 端到端 DTLS；TURN 仅回退，中继流量按 $0.05/实时 GB 出站计费（见 `docs/turn-cost.md`）。
- 被控端**永远非纯 Web**（红线）；`getDisplayMedia` 仅二期 Web 控制端兜底预留。

## 3. 信任边界（mermaid）

```mermaid
flowchart TB
  TR[信任根：配对二维码首次配对 + Ed25519 公钥锁定 + 设备指纹]
  TR --> B1[边界1：信令 WSS 强制 TLS<br/>Worker 校验配对指纹/设备指纹/双键唯一]
  TR --> B2[边界2：媒体强制 DTLS<br/>P2P 直连或 TURN 中继]
  TR --> B3[边界3：管理面 /admin /api/admin<br/>Cloudflare Access 边缘策略圈住，非 Worker 代码]
  B1 --> B4[边界4：被控端本机<br/>路径穿越防护/禁写系统目录/大小与类型白名单/病毒扫描接口]
  B4 --> B5[边界5：会话与凭据<br/>PBKDF2≥600k+盐+pepper、timingSafeEqual、TURN Secret 注入 fail-closed]
```

## 4. 防自连接 / 防抢连接 / 安装生命周期

三层 fail-fast 防自连接、单槽状态机 + lease 防抢连接、WiX 安装生命周期**只引用 spec**：
`docs/prompts/spec-防自连接.md`、`docs/prompts/spec-防抢连接.md`、`docs/prompts/spec-安装包生命周期.md`；
状态机时序展开见 `docs/session-state-machine.md`；错误码统一表见 `docs/contracts.md`。

## 5. 组件间接口总览

| 接口 | 载体 | 契约位置 |
|---|---|---|
| 信令消息（create_room/join/heartbeat/sdp/ice/…） | WSS | `docs/contracts.md` §2 |
| DataChannel 帧（画面/键鼠/文件/自我校验） | WebRTC DataChannel | `docs/contracts.md` §3 |
| 配对协议（二维码 + nonce） | 扫码 + 信令 | `docs/contracts.md` §4 |
| TURN 凭据（POST /turn/credential） | HTTPS | `docs/contracts.md` §5 |
| UAC 跨会话 RPC（安装版服务 ↔ UI） | 命名管道 | 卡2 `docs/uac-session0.md` |
