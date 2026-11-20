# UAC 提权不黑屏 · 会话 0 隔离方案（卡2 交付）

> 本卡不宣称真机验证结果；UAC 画面/登录画面连接属真机清单（BLOCKED，见 RUNLOG）。

## 目标

安装版在无人值守场景下：被控服务能处理 UAC 提权窗口的显示与操作、winlogon（登录画面）连接、重启后自动重连；控制端画面不因会话切换黑屏。

## 架构（双进程跨会话）

```mermaid
flowchart LR
  subgraph S0[会话 0（服务会话）]
    SVC[FarHandService<br/>LocalSystem, 自动-延迟启动]
    CAP[采集 WGC/DXGI<br/>跨会话 DWM 复制]
    INJ[SendInput 注入<br/>面向目标会话桌面]
  end
  subgraph S1[交互会话（控制目标）]
    UI[托盘 UI/锁屏画面]
    UAC[UAC 提权窗口<br/>Secure Desktop]
  end
  SVC --- CAP
  SVC --- INJ
  UI -. 命名管道 RPC .-> SVC
```

要点：

1. **服务在会话 0**（MSI ServiceInstall 已声明：LocalSystem、自动启动、失败恢复 60/60/120 每日重置）。
2. 采集使用系统级 API（Windows.Graphics.Capture 优先 / DXGI Desktop Duplication 兜底）在会话 0 对交互桌面做 DWM 复制——采集不依赖 UI 会话，锁屏/Secure Desktop 仍有画面。
3. 键鼠注入由服务跨会话 SendInput 到目标输入桌面；UAC Secure Desktop 的输入面由 LocalSystem 覆盖。
4. 用户级托盘 UI（绿色版/控制模式）与服务通过**命名管道 RPC** 通信（`\\.\pipe\farhand-agent`），管道 ACL 限本机 SYSTEM+Administrators。
5. 提权窗口出现时（WinSta0 切换 Winlogon），服务端会话保持复制；控制端画面切换为"锁屏/提权中"占位提示（不黑屏）。

## 绿色版边界（spec 红线）

绿色版免管理员、运行在用户会话内：无法跨会话复制、**不处理 UAC 黑屏**——界面明确提示此限制（spec-安装包生命周期）。

## 服务运行时实现位置

- `src/agent`：服务入口（`--service` 参数，MSI ServiceInstall Arguments 已带）、配置/信任库/协议槽已就绪。
- **BLOCKED（真机清单）**：采集/注入的真实联调、UAC Secure Desktop 画面验证、登录画面连接、重启重连。本卡交付的 `--demo-slot`/`--init`/`--version` 为可自动化自检路径。

## 延迟启动说明（WiX 5.0.2 工具链限制）

WiX 5.0.2 的 `ServiceInstall`/`util:ServiceConfig` 无 `DelayedAutoStart` 属性（Util 扩展后续版本才有）。按 SDK 正路：MSI 安装为 `Start="auto"`，服务首次启动时通过 `ChangeServiceConfig2(SERVICE_CONFIG_DELAYED_AUTO_START_INFO)` 自调为延迟启动（属服务运行时实现项，随服务联调落地；已在 farhand.wxs 注释登记）。
