# 安全说明

> fail-closed 是默认姿态（总纲）。本页汇总安全设计、实现位置与残留风险。

## 信任与传输

- 配对指纹为唯一信任根（Ed25519 公钥锁定 + 设备指纹）；信令 WSS 强制 TLS；媒体强制 DTLS（P2P 或 TURN 中继）。

## 账号与会话

- 管理面登录：PBKDF2-HMAC-SHA256 ≥600000 迭代 + 盐 + pepper；不存在账号也跑假哈希防枚举；比较恒时（`server/src/admin-auth.ts`，卡3 用例锁定）。
- 会话 Cookie：`__Host-` 前缀 + HttpOnly/Secure/SameSite=Lax（登录成功路径）。
- 管理面路径由 Cloudflare Access 边缘圈定（非 Worker 代码）。

## TURN 凭据

- 账号级 TURN Key 经 Secret 注入；30 天轮换（运维规程）；缺失 → fail-closed 503 TURN_BLOCKED，绝不硬编码。
- 12h 临时凭据（username 内嵌过期）；限流 5/min/IP，超限降级仅 STUN。

## 限流

- 两条独立滑窗（房间创建 10/min/IP、TURN 5/min/IP）；键 = `CF-Connecting-IP`，**禁信 X-Forwarded-For**。

## 文件传输

- 路径穿越防护（`..`、斜杠、盘符、隐藏名拒绝）；禁写系统目录（黑名单 + 白名单落地目录）；单文件 ≤100MB；类型白名单；病毒扫描接口预留（默认空实现——**残留风险**：接通前依赖接收方本机防护）。

## 审计

- 七类事件结构化 JSON（login/pair/connect/file_transfer/power_event/session_takeover/turn_issuance + 失败事件 deny）；Workers Logs 承载；R2/D1 持久化接口预留。

## 残留风险（诚实清单）

| 风险 | 缓解状态 |
|---|---|
| 未签名 Windows 产物（SmartScreen） | 首版预期；签名进人工前置 |
| debug APK | 仅测试分发 |
| 媒体栈未接线（无 TURN 滥用面） | 部署前完成接线并复核限流/计费 |
| 审计仅 Workers Logs（保留期） | 二期接 R2/D1 |
| 依赖供应链（crates.io/pub/npm） | CI 锁定 `--locked`/lockfile；镜像源信任假设 A-07 待确认 |
