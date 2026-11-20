# spec · Windows 安装包生命周期（WiX v5）

## 打包
WiX v5 制作 MSI + Burn bootstrapper 打 FarHand-Setup.exe。选型理由（须写入 docs）：WiX v3 已停止维护，v4/v5 仍在维护；v5 提供声明式服务安装、成熟的 MajorUpgrade、MSI 事务回滚、Burn 引导器一体。

## MSI 标准命令
支持 `msiexec /i /x /fa /qn /l*v` 与 `INSTALLFOLDER` 属性。
ServiceInstall/ServiceControl 声明式定义服务：自动（延迟启动）、LocalSystem、失败恢复 60s/60s/120s 每日重置、装启卸停升先停后启；**禁止自定义 action 调 sc.exe**。

## 目录分离
- 程序文件 → `%ProgramFiles%\FarHand\`。
- 配置/私钥/配对/审计日志 → 首次运行自创建到 `%ProgramData%\FarHand\`（服务级）或 `%LOCALAPPDATA%\FarHand\`（用户级），绝不写 Program Files。

## 升级与卸载
- MajorUpgrade 保留用户配置：UpgradeCode 稳定、ProductCode 每版变、组件 GUID 稳定。
- 卸载默认保留数据，弹窗询问是否清除（静默卸载 `/qn` 时默认保留，用属性 `REMOVEUSERDATA=1` 显式清除）。
- 修复 `msiexec /fa` 只恢复安装器拥有物，不覆盖用户配置。

## 其他
- UAC 提权 manifest requireAdministrator；无管理员拒绝半装（要么全装要么不装）。
- 失败事务回滚，不留半装状态。
- Setup.exe/MSI/主程序/服务 exe 全部 Authenticode 签名（无证书则 BLOCKED，只出未签名产物并标注 UNSIGNED）。
- WebView2 运行时依赖检测（仅控制模式需要），缺失引导下载；被控服务与绿色版不依赖 WebView2。

## 可自动化测试边界（卡3 用）
- 可自动化（有 Windows 环境即可）：`msiexec /i ... /qn /l*v log.txt` 静默装/升/修/卸 + 退出码断言 + 目录/服务/注册表检查 + 日志检查。
- 必须人工（进真机清单）：弹窗交互、UAC 画面、登录画面连接、重启重连。