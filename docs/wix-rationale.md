# WiX v5 选型说明

> **本卡为文档卡：不宣称交付签名产物或真机验证结果；缺凭据/设备项一律标 BLOCKED（登记于 RUNLOG.md）。**
> 环境事实：本机构装的是 **WiX 5.0.2**（`dotnet tool install --global wix --version 5.0.2`，见 `docs/build-environment.md` §3.4）。

## 背景事实（总纲事实基线，已核实定稿）

- **WiX v3 已停止维护**（v3.x EOL，官方停止支持）。
- **WiX v4 / v5 仍在维护**（后续主线为 v4→v5→… 的 MSI 工具链现代化路线）。
- WebView2 运行时下限 Win10 1709（含 SAC）；Win10 系统总支持到 2028-10-14（与安装器最低目标相关，见 A-29 待核实项）。

## 选 v5 的四点理由（spec-安装包生命周期 指定，此处展开）

1. **声明式服务安装**：`ServiceInstall`/`ServiceControl` 元素声明 FarHandService（自动-延迟启动、LocalSystem、失败恢复 60s/60s/120s 每日重置、装启卸停升先停后启），**禁止自定义 action 调 sc.exe**——声明式定义可被 MSI 事务统一回滚，避免半装状态残留服务。
2. **MajorUpgrade 成熟**：UpgradeCode 稳定 + ProductCode 每版变 + 组件 GUID 稳定，实现"升级保留用户配置"；卸载默认保留数据、`REMOVEUSERDATA=1` 显式清除、`/fa` 修复不覆盖用户配置——全部有成熟标准机制支撑。
3. **MSI 事务回滚**：安装失败自动回滚，不留半装状态（对应 spec "无管理员拒绝半装：要么全装要么不装"）。
4. **Burn 引导器一体**：同一工具链产出 FarHand-Setup.exe，可承载 WebView2 运行时依赖检测/引导下载与 MSI 主包（被控服务与绿色版不依赖 WebView2，检测仅控制模式需要）。

## 为何不选 v3 / v4 / 其他

| 备选 | 不选理由 |
|---|---|
| WiX v3 | 已停止维护，安全补丁无来源；与 .NET SDK 风格构建（dotnet tool）脱节 |
| WiX v4 | 在维护，但 v5 的 Burn/服务安装体验更完整且同为维护线；无 v4 独有收益 |
| NSIS / Inno | 无 MSI 事务回滚与 MajorUpgrade 标准机制；企业环境（GPO/Intune）批量部署需要 MSI |
| MSIX | 二期路线图预留（总纲），首版不做 |

## 本项目落地参数（引用 spec-安装包生命周期，不复述）

- 程序文件 `%ProgramFiles%\FarHand\`；数据/私钥/审计 `%ProgramData%\FarHand\`（服务级）或 `%LOCALAPPDATA%\FarHand\`（用户级），绝不写 Program Files。
- `msiexec /i /x /fa /qn /l*v` 与 `INSTALLFOLDER` 属性支持；`requireAdministrator` manifest。
- 签名：Authenticode（Setup.exe/MSI/主程序/服务 exe）——**本环境无证书 → BLOCKED，只出 UNSIGNED 产物并标注**（总纲门禁）。
