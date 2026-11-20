# 部署运维

## 部署步骤

1. `npx wrangler login`（人工前置：Cloudflare 账号）
2. Secret 注入（TURN_API_KEY / PBKDF2_PEPPER / ADMIN_PASSWORD_HASH）——**绝不写进 wrangler.toml/git**
3. Cloudflare Access 策略圈定 `/admin`、`/api/admin`
4. `npx wrangler deploy`（域名/TLS 由 Cloudflare 承载；自定义域在 dashboard 绑定）
5. 客户端信令地址指向 `wss://<域名>`（`.env.example` FARHAND_SIGNALING_URL）

## 容量与成本

- TURN：$0.05/实时 GB 出站（无免费额度——1TB 是 R2 的）；纯 P2P 不产生 TURN 流量。成本表见 `docs/turn-cost.md`。
- 限流是费用闸门；账单告警在 dashboard 配置（人工前置）。

## DO 与限流

- ROOM_DO 每房间一实例（状态机 + lease）；LIMITER_DO 全局单实例（两条滑窗）。
- 重启不丢配置；DO 内存态随隔离回收（会话级数据，无需持久化——lease/心跳自动重建）。

## 监控与告警

- `/health` 探针；审计日志 → Workers Logs（结构化 JSON）。
- 建议告警：TURN 签发量异常、429 频次、WS 断连率（Workers Analytics）。

## 升级

- Worker：直接 `wrangler deploy`（DO 迁移 v1 new_classes 已声明，后续新 DO 需新迁移 tag）。
- Windows 端：MSI MajorUpgrade（UpgradeCode 稳定）；`msiexec /i 新版.msi /qn`；卸载默认保留用户数据。
