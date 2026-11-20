# 使用指南

> 本版为骨架交付：信令/配对/画质逻辑已就绪并经测试；端到端远控需完成部署与真机联调（见 README 门禁清单）。

## 被控端（Windows）

1. 安装版：管理员运行 `farhand.msi`（当前未签名——SmartScreen 警告属预期）；自动注册 FarHandService（自动启动、失败恢复 60/60/120 每日重置）。
2. 绿色版：直接运行 `farhand-agent.exe`（免管理员；不处理 UAC 黑屏——界面会提示此限制）。
3. 首次初始化：`farhand-agent --init`（生成身份/信任库到 `%ProgramData%\FarHand`，服务级；用户级 `%LOCALAPPDATA%\FarHand`）。
4. 协议自检：`farhand-agent --demo-slot`（本地会话槽占用→释放演示）。

## 控制端

- Android：安装 `farhand-client-debug.apk`（debug 签名）。
- 流程：扫码配对（`farhand://pair` 二维码）→ 设备列表选择目标（本机条目灰化不可点）→ 连接 → 画质四档/手动滑杆（**请求值非保证值**，以被控端回读为准）。

## 安全须知

- 配对二维码 5 分钟内有效、一次性；配对即锁定对端公钥指纹（唯一信任根）。
- 任何"连到自己"的路径都会被三层校验拦截（错误码见 `docs/contracts.md` §0）。

## 故障排查

| 症状 | 检查 |
|---|---|
| TURN 连不上 | `POST /turn/credential` 是否 503 TURN_BLOCKED（Secret 未注入） |
| 仅 STUN 无中继 | 是否触发 5/min/IP 限流（响应带 RATE_LIMITED_STUN_ONLY） |
| 409 SELF_CONNECTION | 目标就是本机（预期防护） |
| 409 SESSION_OCCUPIED | 目标已被占用（默认拒绝策略；被控端可配排队/强制） |
