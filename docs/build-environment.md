# 构建环境声明

> 生成时间：2026-11-20T23:10+08:00（无人值守开工时探测）
> 后续所有验收命令在本文件声明的环境中执行。跨平台差异以本文件为准。

## 1. 操作系统与硬件

| 项 | 值 |
|---|---|
| OS | Microsoft Windows 10.0.26300.9550（x64，Win11 内核分支） |
| CPU 架构 | AMD64 |
| 磁盘余量 | G:（工程盘）约 63GB 空闲；C:（系统盘）约 31GB 空闲 |
| 用户权限 | Administrator（本地管理员） |
| Shell | Git Bash（MINGW64）+ cmd / PowerShell 可用 |

## 2. 工具链清单（探测命令 + 版本）

| 工具 | 探测命令 | 结果 | 状态 |
|---|---|---|---|
| Node.js | `node --version` | v22.23.2 | ✅ 可用 |
| npm | `npm --version` | 10.9.8 | ✅ 可用 |
| npx | `npx --version` | 10.9.8 | ✅ 可用 |
| git | `git --version` | 2.56.0.windows.4 | ✅ 可用 |
| Rustc/Cargo | `rustc --version` / `cargo --version` | **1.100.0**（stable-x86_64-pc-windows-gnu，rustup 经清华 TUNA 镜像安装） | ✅ 可用 |
| Flutter/Dart | `flutter --version` | **3.50.1 stable**（`G:\File\Tools\flutter`，经 flutter-io.cn 镜像安装） | ✅ 可用 |
| Android SDK | `flutter doctor` | **Android SDK 36.0.0 可用**（doctor [√]）；JDK 27 | ✅ 可用 |
| .NET SDK | `dotnet --version` | 11.0.100 | ✅ 可用 |
| WiX | `wix --version` | **5.0.2**（`dotnet tool install --global wix --version 5.0.2`，按 spec 固定 v5；首次误装 7.0.1 已卸载） | ✅ 可用 |
| sha256sum | `sha256sum --version` | GNU coreutils 8.32 | ✅ 可用 |
| Python | `python --version` | 3.12.10（仅环境探测辅助，不参与构建） | ✅ 可用 |
| Java | `java -version` | 27.0.1（gradle/Android 构建可引用） | ✅ 可用 |
| winget | `winget --version` | v1.29.380 | ✅ 可用 |

## 3. 缺失组件处置（无人值守，允许安装可公开获取的软件，禁止安装需凭据的任何东西）

1. **Rust 工具链**：Visual Studio 18 Community 已装但**无 VC++ 工具集（cl.exe/link.exe 缺失）**。为避免 2GB+ 的 VS BuildTools 安装，选择 rustup **GNU 工具链**（`--default-host x86_64-pc-windows-gnu`，自包含 MinGW 链接器）。影响：被控服务/宿主 crate 以 `x86_64-pc-windows-gnu` 目标构建，`windows-sys` FFI 完全支持；与 MSVC 产物的 ABI 不混用（本项目单 crate 内闭环，无混用场景）。**已登记 ASSUMPTIONS.md 待确认。**
2. **Flutter**：官方分发源 `storage.googleapis.com` 在本环境不可达（curl 000）；改用国内镜像 `storage.flutter-io.cn`（返回 200）。全部 flutter/pub 命令带环境变量 `FLUTTER_STORAGE_BASE_URL=https://storage.flutter-io.cn`、`PUB_HOSTED_URL=https://pub.flutter-io.cn`。安装路径：`G:\File\Tools\flutter`（仓库外）。最终版本 **3.50.1 stable**。
3. **Android SDK**：flutter doctor 报告 **Android SDK 36.0.0 可用**（位于 Android Studio 安装配置的路径）；`flutter build apk --debug` 有望真做。Gradle 首次构建需从 `dl.google.com`/`maven.google.com` 拉依赖——若被网络阻断，apk 构建标 BLOCKED（缺构建依赖可达性），如实登记。
4. **WiX v5 vs v7**：2026-11 官方源最新为 7.0.1；spec 明确指定 v5，故 `--version 5.0.2` 固定。**已登记 ASSUMPTIONS.md 待确认。**

## 4. 网络可达性（探测：curl HTTP 状态码）

| 目标 | 状态码 | 影响 |
|---|---|---|
| registry.npmjs.org | 200 | npm 依赖可装（vitest/wrangler/markdownlint 等） |
| static.rust-lang.org | 200 | rustup/工具链可装 |
| storage.googleapis.com（Flutter 官方源） | 000 | **不可达** → 改镜像（§3.2） |
| storage.flutter-io.cn（镜像） | 200 | Flutter 分发可用 |
| api.nuget.org | 302→可达 | dotnet tool（WiX）可装 |

## 5. 无凭据项清单（本环境注定 BLOCKED 的部分）

| 缺失项 | 影响范围 |
|---|---|
| Cloudflare 账号 / wrangler 登录态 | Worker 真实部署、`/turn/credential` 真实签发（dry-run 与占位 Secret 测试不受影响） |
| TURN API Key（Secret） | 仅真实签发；两分支测试用占位 Secret |
| Windows 代码签名证书（Authenticode） | MSI/Setup.exe/exe 签名 → 只出 UNSIGNED 产物 |
| Android release 签名 | 只出 debug APK |
| macOS + Xcode | iOS 构建整体 BLOCKED |
| 真机 / Windows 交互会话 | UAC 画面、登录画面连接、重启重连、内存真机曲线、MSI 全流程交互验证 |
| Cloudflare Access 策略（边缘配置） | `/admin` 保护只能交付配置文档，不能实测 |

## 6. 环境指纹（供 BUILD_INFO.json `builder_fingerprint` 引用）

```text
windows-x64; win10.0.26300.9550; node v22.23.2; npm 10.9.8; rust stable-x86_64-pc-windows-gnu(rustup); flutter stable(镜像安装); dotnet 11.0.100; wix 5.0.2; git 2.56.0.windows.4
```

> rust/flutter 安装完成后以 `docs/reports/toolchain-final.txt` 的实测版本为准，本文件在卡2开工前更新。
