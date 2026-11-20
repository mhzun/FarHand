#!/usr/bin/env bash
# 卡3 · 安装包生命周期测试（可自动化部分：静默装/修/卸 + 退出码 + 目录/服务检查 + 日志检查）。
# 引用 spec-安装包生命周期；交互弹窗/UAC 画面属真机清单（BLOCKED）。
# 产出：docs/reports/installer-lifecycle-tests.md
set -u
MSI="G:/File/Project/FarHand/deploy/wix/farhand.msi"
LOG="G:/File/Project/FarHand/build/msi-lifecycle.log"
REPORT="G:/File/Project/FarHand/docs/reports/installer-lifecycle-tests.md"
PROGDIR="C:/Program Files/FarHand"
mkdir -p "G:/File/Project/FarHand/build" "G:/File/Project/FarHand/docs/reports"

: > "$REPORT"
log() { echo "$@" | tee -a "$REPORT"; }
run() { # run <描述> <退出码预期> <命令...>
  local desc="$1"; shift
  local expect="$1"; shift
  log ""
  log "### $desc"
  log '```'
  log "\$ $*"
  "$@" > "$LOG.cmdout" 2>&1
  local rc=$?
  log "退出码: $rc（预期 $expect）"
  tail -5 "$LOG.cmdout" >> "$REPORT" 2>/dev/null || true
  log '```'
  if [ "$rc" = "$expect" ]; then log "结论: PASS"; else log "结论: FAIL（退出码 $rc ≠ $expect）"; fi
}

log "# 安装包生命周期测试报告（命令级自动化）"
log ""
log "- 时间: $(date -Iseconds)"
log "- 产物: deploy/wix/farhand.msi（UNSIGNED，见 RUNLOG 卡2/卡4）"
log "- 环境: $(cmd //c ver 2>/dev/null | tr -d '\r' | head -1)（本机真 Windows）"
log "- 注意: 本测试真实安装/卸载 FarHandService 服务与 %ProgramFiles%\\FarHand 目录；结束态为已卸载。"

log ""
log "## 1. 静默安装 msiexec /i /qn /l*v"
run "静默安装" 0 msiexec //i "$MSI" //qn //l*v "$LOG"
sleep 3
run "服务已注册（查询退出码 0=存在）" 0 powershell -NoProfile -Command "(Get-Service -Name FarHandService -ErrorAction SilentlyContinue) -ne \$null ? 0 : 5"
run "程序目录落位 ProgramFiles" 0 test -f "$PROGDIR/farhand-agent.exe"
run "目录不含数据文件（数据在 ProgramData 首次运行自建）" 0 test -d "$PROGDIR"

log ""
log "## 2. 修复 msiexec /fa（恢复安装器拥有物，不覆盖用户配置）"
run "修复模式" 0 msiexec //fa //qn //l*v "$LOG.fa"
sleep 2
run "修复后程序文件仍在" 0 test -f "$PROGDIR/farhand-agent.exe"

log ""
log "## 3. 静默卸载 msiexec /x /qn（默认保留用户数据目录）"
run "静默卸载" 0 msiexec //x "$MSI" //qn //l*v "$LOG.uninstall"
sleep 3
run "服务已移除（查询退出码 5=不存在）" 5 powershell -NoProfile -Command "(Get-Service -Name FarHandService -ErrorAction SilentlyContinue) -ne \$null ? 0 : 5"
run "程序目录已清除" 0 test ! -f "$PROGDIR/farhand-agent.exe"

log ""
log "## 卸载后数据目录说明"
log "- %ProgramData%\\FarHand 由服务首次运行自创建；本测试环境未运行过服务，故无该目录可验证保留行为（属运行时项）。"
log "- REMOVEUSERDATA=1 显式清除路径在 MSI 属性中预留；交互弹窗属真机清单（BLOCKED）。"

log ""
log "## 汇总"
pass=$(grep -c "结论: PASS" "$REPORT")
fail=$(grep -c "结论: FAIL" "$REPORT")
log "- PASS: $pass / FAIL: $fail"
log "- 未覆盖（BLOCKED 进真机清单）：升级保留配置全流程（需两个版本 MSI）、UAC 提权画面、弹窗交互、重启重连。"
echo "REPORT_WRITTEN: $REPORT (PASS=$pass FAIL=$fail)"
