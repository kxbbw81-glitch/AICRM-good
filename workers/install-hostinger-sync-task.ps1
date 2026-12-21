<#
.SYNOPSIS
  在当前 Windows 电脑上注册「每 5 分钟自动同步 Hostinger 15 邮箱 -> GoodJob CRM」计划任务，
  并立刻执行一次近 30 天全量同步。密钥仅保存在本机 HostingerCLI\private 目录，不进 Git。
#>
param(
  [string]$CrmUrl = "http://192.168.1.10:4188",
  [int]$IntervalMinutes = 5,
  [int]$InitialDays = 30
)

$ErrorActionPreference = "Stop"
$repoDir = Split-Path -Parent $PSScriptRoot
$scriptPath = Join-Path $repoDir "scripts\sync-hostinger-to-crm.mjs"
$privateDir = "C:\Users\Administrator\AppData\Local\HostingerCLI\private"
$envFile = Join-Path $privateDir "crm-sync.env"
$runnerPs1 = Join-Path $privateDir "run-crm-sync.ps1"

if (-not (Test-Path $scriptPath)) {
  throw "未找到同步脚本: $scriptPath"
}

Write-Host ""
Write-Host "=== GoodJob CRM <-> Hostinger 15 邮箱自动同步配置 ===" -ForegroundColor Cyan
Write-Host "CRM 地址: $CrmUrl"
Write-Host "请从 CRM「Muse 邮件 -> Muse 接入配置 / Token」点击复制本地 X-Muse-Token（以 muse_ 开头）："
$token = Read-Host -Prompt "请粘贴 X-Muse-Token"
$token = $token.Trim()
if (-not $token) {
  throw "Token 不能为空。"
}

New-Item -ItemType Directory -Force -Path $privateDir | Out-Null
@(
  "CRM_BASE_URL=$CrmUrl"
  "MUSE_WEBHOOK_SECRET=$token"
) | Set-Content -Path $envFile -Encoding UTF8

$runnerBody = @"
`$ErrorActionPreference = 'Stop'
`$envLines = Get-Content -Path '$envFile' -Encoding UTF8
foreach (`$line in `$envLines) {
  if (`$line -match '^([^#=]+)=(.*)$') {
    [Environment]::SetEnvironmentVariable(`$matches[1].Trim(), `$matches[2].Trim(), 'Process')
  }
}
`$days = if (`$args.Count -gt 0) { `$args[0] } else { '3' }
& node '$scriptPath' --days `$days
"@
Set-Content -Path $runnerPs1 -Value $runnerBody -Encoding UTF8

Write-Host "`n[1/2] 正在执行首轮近 $InitialDays 天真实互动客户同步（约 2~3 分钟）..." -ForegroundColor Green
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runnerPs1 $InitialDays

Write-Host "`n[2/2] 正在注册每 $IntervalMinutes 分钟自动增量同步计划任务（GoodJob-Hostinger-Mail-Sync）..." -ForegroundColor Green
$taskName = "GoodJob-Hostinger-Mail-Sync"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runnerPs1`" 3"
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

Write-Host "`n全部完成！以后每 $IntervalMinutes 分钟会自动把 15 个邮箱的新客户来信与 Muse 回信增量同步进 CRM。" -ForegroundColor Cyan
