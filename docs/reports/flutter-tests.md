# Flutter 测试报告（卡3）

- 命令: `flutter test --coverage`（FLUTTER_STORAGE_BASE_URL/PUB_HOSTED_URL=flutter-io.cn 镜像）
- 退出码: **0**
- 用例数: **10**（core_test 8 + ui_test 2）
- 通过: 10 / 失败: 0
- 行覆盖（coverage/lcov.info）: **85.5%（94/110）**
  - lib/core/pairing.dart: 84%（21/25）——配对 URI 解析/S7 自扫/过期
  - lib/core/models.dart: 81%（18/22）——四档预设/降档顺序/弱网阈值/本机判定
  - lib/ui/device_list_page.dart: **100%**（14/14）——S6 本机灰化不可点
  - lib/ui/quality_panel.dart: 83%（41/49）——四档/手动滑杆/"请求值非保证值"声明
- 核心安全相关模块（防自连接第三层 + 配对）行覆盖 ≥80% ✓（pairing 84% / device_list 100%）

## 用例清单

| 用例 | 对照 |
|---|---|
| 合法配对 URI 解析 / 非法格式异常 | contracts.md §4 字段校验 |
| 本机二维码 → selfScan 不发起信令 | spec-防自连接 S7（第三层） |
| 过期 nonce → expired | contracts.md §4 TTL |
| deviceId/fingerprint 命中即本机 | spec-防自连接 第三层数据基础 |
| 本机条目灰化且不可点（widget） | spec-防自连接 S6（第三层） |
| 四档预设数值与契约一致 | contracts.md §3.4 / A-21 |
| 降档顺序 fps→resolution→bitrate | 总纲红线 |
| 弱网阈值触发降档 | A-21 阈值策略 |
| 画质面板四档+手动+非保证值声明（widget） | 总纲体验目标 |

## BLOCKED

| 项 | 缺什么 |
|---|---|
| iOS 用例 | macOS + Xcode（总纲门禁：非 macOS 整体 BLOCKED） |
| 真机 UI 流程（扫码/渲染/触控） | 真机（widget test 已覆盖的逻辑层为上限） |
| flutter_webrtc 集成用例 | WebRTC 运行时（真机） |
