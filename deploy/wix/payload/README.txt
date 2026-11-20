FarHand（远手）v0.1.0
====================

本目录内容（%ProgramFiles%\FarHand\）：
  farhand-agent.exe   被控端服务（安装后注册为 FarHandService，自动-延迟启动）

服务管理（管理员权限）：
  启停由 MSI ServiceControl 声明式管理；服务失败恢复 60s/60s/120s（每日重置）。

数据目录（首次运行自创建，绝不写入 Program Files）：
  服务级：%ProgramData%\FarHand\（身份私钥、信任库、审计、文件中转 Files\）
  用户级：%LOCALAPPDATA%\FarHand\（绿色版/用户级配置）

常用命令：
  farhand-agent --version
  farhand-agent --init          初始化身份与信任库
  farhand-agent --demo-slot     本地会话槽协议自检

升级与卸载：
  升级保留用户配置（MajorUpgrade）；卸载默认保留数据（静默 /qn 同样默认保留）。
  修复 msiexec /fa 只恢复安装器拥有物，不覆盖用户配置。

注意：本构建未签名（UNSIGNED）。首次运行/安装时 SmartScreen 警告属预期。
