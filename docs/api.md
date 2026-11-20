# 接口文档（运维/集成视角）

> 契约唯一基准：`docs/contracts.md`（信令消息/DataChannel/配对/TURN 字段与错误码）。本页汇总 HTTP 面。

## HTTP 端点（Worker）

| 端点 | 方法 | 语义 | 失败 |
|---|---|---|---|
| `/health` | GET | 存活探针 | — |
| `/api/room` | POST | 创建房间（UUIDv4，1h 过期）；限流 10/min/IP | 429 RATE_LIMITED |
| `/ws?room=&role=&device_id=&fingerprint=` | GET Upgrade | 信令 WebSocket（DO 承载） | 400 INVALID_MESSAGE / 401 UNAUTHORIZED / 403 PAIR_EXPIRED / 409 SELF_CONNECTION·ROLE_CONFLICT·ICE_LOOPBACK·DUPLICATE_JOIN·SESSION_OCCUPIED·TAKEOVER_CONFLICT |
| `/turn/credential` | POST | TURN 凭据签发（12h TTL）；限流 5/min/IP | 503 TURN_BLOCKED（fail-closed）/ 200+RATE_LIMITED_STUN_ONLY（降级仅 STUN） |
| `/api/admin/login` | POST | 管理面登录（Access 边缘圈定后兜底；PBKDF2 600k） | 401（防枚举假哈希同耗时） |
| `/admin`、`/api/admin` | * | Cloudflare Access 边缘圈定（Worker 不做鉴权） | 边缘层 401/403 |

- IP 来源一律 `CF-Connecting-IP`，禁信 `X-Forwarded-For`。
- 审计：结构化 JSON 单行（Workers Logs），事件枚举见 `docs/contracts.md` §1。

## 部署参数

- DO：ROOM_DO（每房间一实例）、LIMITER_DO（全局单实例）；迁移 v1 new_classes。
- Secret：TURN_API_KEY（缺 → fail-closed）、PBKDF2_PEPPER、ADMIN_PASSWORD_HASH（格式 `iterations$salt$hash`）。
