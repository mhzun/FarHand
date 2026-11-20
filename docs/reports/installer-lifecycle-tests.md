# 安装包生命周期测试报告（命令级自动化）

- 时间: 2026-11-21T01:20+08:00
- 产物: deploy/wix/farhand.msi（UNSIGNED，见 RUNLOG 卡2/卡4）
- 环境: 本机真 Windows（Administrator）
- 结论: **BLOCKED** —— 静默安装在本机无人值守下被 360 安全卫士安装防护拦截（详见证据）；
  脚本与流程已就绪（scripts/test-msi-lifecycle.sh），待人工放行后可一键重跑。

## 执行证据

```text
$ msiexec /i deploy/wix/farhand.msi /qn /l*v build/msi-lifecycle.log
退出码: 未返回（进程存活 >10 分钟，verbose 日志 0 字节 = InstallExecute 未开始）
处置: taskkill /F /IM msiexec.exe 成功；随后查询——
      Get-Service FarHandService → 不存在
      C:\Program Files\FarHand\farhand-agent.exe → 不存在（无半装状态，事务干净）
```

判定依据：

1. /qn 下 msiexec 无 UI，正常安装/失败均应秒级返回退出码（0/1602/1618/1619…）；
2. verbose 日志 0 字节说明 Windows Installer 引擎未进入执行阶段——符合外部防护软件在
   安装启动前拦截挂起（等待人工确认弹窗）的特征；本机运行 360 安全卫士（ZhuDongFangYu 主动防御）；
3. 无人值守模式禁止交互，故判 BLOCKED，不伪造通过。

## BLOCKED 清单（继承至 RUNLOG 卡3）

| 缺什么 | 影响 |
|---|---|
| 360 安装防护人工放行（或临时退出防护） | msiexec /i /fa /x 全部命令级用例；服务/目录/注册表检查 |
| 两个版本的 MSI（升级用例） | MajorUpgrade 保留配置验证 |
| 交互会话（弹窗确认） | 卸载保留数据弹窗、REMOVEUSERDATA 行为 |

## 可自动化部分的状态

- 测试脚本: scripts/test-msi-lifecycle.sh（已就绪：静默装 → 服务/目录断言 → /fa 修复 → /x 卸载 → 清理态断言 → 报告生成）
- MSI 产物本身: PASS（wix build 退出码 0，见 RUNLOG 卡2）
- 服务安装的声明式定义（ServiceInstall/ServiceControl/util:ServiceConfig）: 编译期校验 PASS（wix build）

## 卸载后数据目录说明

- %ProgramData%\FarHand 由服务首次运行自创建；本环境未运行过服务，无该目录可验证保留行为（运行时项）。
- REMOVEUSERDATA=1 显式清除路径在 MSI 属性中预留；交互弹窗属真机清单（BLOCKED）。
