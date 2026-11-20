# 二期路线图（Web / Docker / MSIX）

> 首版不实现；接口预留已在首版落地（`docs/dist-layout.md` 的 dist/web、dist/docker 预留目录；`docker-compose.yml` 预留文件位）。

## Web 控制端（二期）

- 被控端**永远非纯 Web**（红线）；Web 仅控制端形态，作为浏览器侧兜底。
- `getDisplayMedia` 仅作二期 Web 控制端兜底采集（不替代系统级采集）。
- 复用：信令契约/DataChannel 协议原样；TURN 凭据接口原样（限流/计费口径不变）。

## Docker 自建（二期）

- `ghcr.io` 仅二期 Docker 镜像使用（首版不用——spec-dist规范）。
- 自建目标：信令 Worker 的自托管替代（非 Cloudflare 环境的用户）；TURN 仍建议 Cloudflare Realtime 或自建 coturn。
- `docker-compose.yml` 预留：signaling + coturn + 可选 R2 兼容存储（审计持久化）。

## MSIX 打包（二期）

- 首版 WiX v5 MSI（企业批量部署友好）；MSIX 面向商店分发/沙箱权限场景。
- 迁移点：ServiceInstall 声明式服务与 MSIX 服务模型差异评估；MajorUpgrade→MSIX 升级语义。

## 其他预留

- 管理后台完整 UI（首版仅登录兜底+占位）。
- 审计持久化到 R2/D1（接口已留，A-11）。
- 文件传输病毒扫描接通（`scan_hook` 配置位已留，A-22）。
