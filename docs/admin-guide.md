# 管理员后台手册

## 访问路径与保护

- `/admin`、`/api/admin`：**由 Cloudflare Access 边缘策略按路径圈定**（Access 是边缘配置，不是 Worker 代码——红线）。
- Access 后为登录页兜底（`POST /api/admin/login`）：PBKDF2-HMAC-SHA256 ≥600000 迭代 + 盐 + pepper；无账号同样跑假哈希（防枚举耗时相近）；恒时比较。

## 部署管理员的配置项

1. Access 策略：圈定 `/admin`、`/api/admin`（邮箱 OTP/IdP 按组织策略）。
2. Secret 注入：`wrangler secret put TURN_API_KEY / PBKDF2_PEPPER / ADMIN_PASSWORD_HASH`。
   - `ADMIN_PASSWORD_HASH` 格式 `iterations$base64salt$base64hash`；生成入口 `makeAdminPasswordHash`（测试占位值不得上生产）。
3. 限流口径：房间创建 10/min/IP、TURN 5/min/IP（`CF-Connecting-IP`），超限 TURN 降级仅 STUN。

## 审计

- 七类事件：login/pair/connect/file_transfer/power_event/session_takeover/turn_issuance（结构化 JSON 单行 → Workers Logs）。
- 失败事件（自连/冲突/越权/限流）均带 `result:"deny"`。
- 持久化落 R2/D1 接口已预留（A-11）；未接通前依赖 Workers Logs 保留期。

## 能力边界（首版）

- 后台不提供远程强制接管配置；预授权表在被控端本地（服务级配置）。
- 本手册对应的后台页面为登录兜底 + 占位（`/admin` 返回说明 JSON）；管理 UI 属二期。
