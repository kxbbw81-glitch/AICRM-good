<#
.SYNOPSIS
  NexFab AI CRM — LM-01 首次初始化配置、老数据无损迁移与服务注册一键脚本

.DESCRIPTION
  在 LM-01 服务器（192.168.1.10）上以管理员 PowerShell 运行本脚本，将自动完成：
  1. 只读解析 D:\GoodJobServer\crm.env 中的 MySQL 连接参数（绝不明文打印密码，不动旧系统）；
  2. 在现有 GoodJobMySQL 中新建独立数据库 nexfab_crm（UTF8MB4，与旧库完全隔离）；
  3. 自动生成 D:\NexFabAICRM\.env（强随机 AUTH_SECRET / PII_ENCRYPTION_KEY / MUSE_WEBHOOK_SECRET）；
  4. 安装依赖、执行 prisma generate & prisma db push 建表；
  5. 先执行 --dry-run 盘点，再执行 --apply 将 GoodJobCRM 历史客户/供应商/产品/15邮箱会话/快报价无损迁入 nexfab_crm；
  6. 构建 Next.js standalone，放行防火墙 3000 端口，并注册 Windows 后台服务 NexFabAICRM（与现有 4188 端口并行共存）。

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\lm01-first-time-setup.ps1
#>

param(
  [string]$GoodJobRoot = "D:\GoodJobServer",
  [string]$ServerRoot = "D:\NexFabAICRM",
  [string]$TargetDbName = "nexfab_crm",
  [string]$ServiceName = "NexFabAICRM",
  [int]$Port = 3000,
  [switch]$DryRunOnly
)

$ErrorActionPreference = "Stop"

if (Test-Path "C:\Program Files\nodejs") {
  $env:PATH = "C:\Program Files\nodejs;$env:PATH"
}

function Write-Step($msg) {
  $ts = Get-Date -Format "HH:mm:ss"
  Write-Host "[$ts] [LM-01 Setup] $msg" -ForegroundColor Cyan
}

function New-RandomHex([int]$bytes = 32) {
  $buf = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
  return -join ($buf | ForEach-Object { $_.ToString("x2") })
}

function Parse-EnvFile([string]$path) {
  $map = @{}
  if (-not (Test-Path $path)) { return $map }
  foreach ($line in Get-Content $path -Encoding UTF8) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith("#")) { continue }
    $idx = $t.IndexOf("=")
    if ($idx -lt 1) { continue }
    $k = $t.Substring(0, $idx).Trim()
    $v = $t.Substring($idx + 1).Trim().Trim('"').Trim("'")
    $map[$k] = $v
  }
  return $map
}

$RepoDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$goodJobEnvPath = Join-Path $GoodJobRoot "crm.env"

if (-not (Test-Path $goodJobEnvPath)) {
  throw "未找到 $goodJobEnvPath ，请确认本脚本在 LM-01 服务器上运行，或通过 -GoodJobRoot 指定 GoodJobServer 目录。"
}

# 1. 解析现有 GoodJob MySQL 配置（严禁输出密码）
Write-Step "Step 1/7: 只读解析 GoodJob MySQL 连接参数..."
$gjEnv = Parse-EnvFile $goodJobEnvPath
$mysqlHost = if ($gjEnv["MYSQL_HOST"]) { $gjEnv["MYSQL_HOST"] } else { "127.0.0.1" }
$mysqlPort = if ($gjEnv["MYSQL_PORT"]) { $gjEnv["MYSQL_PORT"] } else { "3306" }
$mysqlUser = if ($gjEnv["MYSQL_USER"]) { $gjEnv["MYSQL_USER"] } else { "root" }
$mysqlPass = if ($gjEnv["MYSQL_PASSWORD"]) { $gjEnv["MYSQL_PASSWORD"] } else { "" }
$sourceDbName = if ($gjEnv["MYSQL_DATABASE"]) { $gjEnv["MYSQL_DATABASE"] } else { "goodjob_crm" }

$encUser = [System.Uri]::EscapeDataString($mysqlUser)
$encPass = [System.Uri]::EscapeDataString($mysqlPass)
$authPart = if ($mysqlPass) { "${encUser}:${encPass}" } else { $encUser }
$sourceUrl = "mysql://${authPart}@${mysqlHost}:${mysqlPort}/${sourceDbName}"
$targetUrl = "mysql://${authPart}@${mysqlHost}:${mysqlPort}/${TargetDbName}"

Write-Host "  源库: ${mysqlHost}:${mysqlPort}/${sourceDbName}  ->  目标库: ${mysqlHost}:${mysqlPort}/${TargetDbName}"

# 2. 创建目标目录与 .env（如已存在则保留原密钥）
Write-Step "Step 2/7: 初始化目录 $ServerRoot 与生产 .env..."
$appDir = Join-Path $ServerRoot "app"
$backupDir = Join-Path $ServerRoot "backups"
$workersDir = Join-Path $ServerRoot "workers"
$logDir = Join-Path $ServerRoot "logs"
New-Item -ItemType Directory -Force -Path $appDir, $backupDir, $workersDir, $logDir | Out-Null

$targetEnvPath = Join-Path $ServerRoot ".env"
if (Test-Path $targetEnvPath) {
  Write-Host "  已存在 $targetEnvPath ，保留现有密钥与配置。"
  $existingTargetEnv = Parse-EnvFile $targetEnvPath
  $piiKey = $existingTargetEnv["PII_ENCRYPTION_KEY"]
} else {
  $authSecret = New-RandomHex 32
  $piiKey = New-RandomHex 32
  $museSecret = if ($gjEnv["MUSE_WEBHOOK_SECRET"]) { $gjEnv["MUSE_WEBHOOK_SECRET"] } else { "muse_" + (New-RandomHex 20) }

  $envContent = @"
# NexFab AI CRM Production Environment (LM-01)
DATABASE_URL="$targetUrl"
NEXT_PUBLIC_BASE_PATH=""
SESSION_COOKIE_SECURE="false"
PORT=$Port
HOSTNAME="0.0.0.0"

# Security Secrets (auto-generated)
AUTH_SECRET="$authSecret"
PII_ENCRYPTION_KEY="$piiKey"

# Hostinger 15-Mailbox & Muse Mail Webhook Secret
MUSE_WEBHOOK_SECRET="$museSecret"
WEBSITE_LEAD_HMAC_SECRET="$museSecret"

# Independent WhatsApp Plugin URL (reuse existing GoodJobWhatsApp service)
NEXT_PUBLIC_WHATSAPP_PLUGIN_URL="http://192.168.1.10:5193/whatsapp-plugin/"
"@
  Set-Content -Path $targetEnvPath -Value $envContent -Encoding UTF8
  Write-Host "  已生成安全配置文件 $targetEnvPath（密钥已自动随机生成）。"
}

Copy-Item -Path $targetEnvPath -Destination (Join-Path $RepoDir ".env") -Force

# 3. 安装依赖并确保目标 MySQL 数据库存在
Write-Step "Step 3/7: 安装依赖并创建独立数据库 $TargetDbName..."
Push-Location $RepoDir
try {
  & npm.cmd install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm install 失败" }

  # 使用已安装的 mysql2 创建数据库（无需依赖系统 PATH 里的 mysql.exe）
  $env:SETUP_ADMIN_URL = "mysql://${authPart}@${mysqlHost}:${mysqlPort}/"
  $env:SETUP_TARGET_DB = $TargetDbName
  & node -e "import('mysql2/promise').then(async ({default: mysql}) => { const c = await mysql.createConnection(process.env.SETUP_ADMIN_URL); await c.query('CREATE DATABASE IF NOT EXISTS \`' + process.env.SETUP_TARGET_DB + '\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'); await c.end(); console.log('  MySQL 数据库已就绪:', process.env.SETUP_TARGET_DB); })"
  if ($LASTEXITCODE -ne 0) { throw "创建 MySQL 数据库失败，请确认 GoodJobMySQL 服务正在运行" }

  # 4. Prisma 生成客户端并推送表结构
  Write-Step "Step 4/7: 推送 Prisma MySQL 表结构到 $TargetDbName..."
  & npx.cmd prisma generate
  if ($LASTEXITCODE -ne 0) { throw "prisma generate 失败" }
  & npx.cmd prisma db push
  if ($LASTEXITCODE -ne 0) { throw "prisma db push 失败" }

  & node scripts/seed-local-roles.mjs
  if ($LASTEXITCODE -ne 0) { throw "初始化默认角色账号失败" }

  # 5. 老数据迁移（先盘点演练，再正式写入）
  Write-Step "Step 5/7: 执行 GoodJobCRM -> NexFab AI CRM 数据迁移..."
  $env:SOURCE_DATABASE_URL = $sourceUrl
  $env:DATABASE_URL = $targetUrl
  if ($piiKey) { $env:PII_ENCRYPTION_KEY = $piiKey }

  & node scripts/migrate-goodjob-to-nexfab.mjs --dry-run
  if ($LASTEXITCODE -ne 0) { throw "数据迁移演练失败" }

  if (-not $DryRunOnly) {
    & node scripts/migrate-goodjob-to-nexfab.mjs --apply
    if ($LASTEXITCODE -ne 0) { throw "正式数据迁移失败" }
  } else {
    Write-Host "  已启用 -DryRunOnly，跳过正式写入与服务启动。"
    return
  }

  # 6. 生产构建并同步到 D:\NexFabAICRM\app
  Write-Step "Step 6/7: 构建 Next.js standalone 并发布到 $appDir..."
  & npx.cmd next build
  if ($LASTEXITCODE -ne 0) { throw "next build 失败" }

  $standalone = Join-Path $RepoDir ".next\standalone"
  New-Item -ItemType Directory -Force -Path (Join-Path $standalone ".next\static"), (Join-Path $standalone "public") | Out-Null
  Copy-Item -Path (Join-Path $RepoDir ".next\static\*") -Destination (Join-Path $standalone ".next\static") -Recurse -Force
  if (Test-Path (Join-Path $RepoDir "public")) {
    Copy-Item -Path (Join-Path $RepoDir "public\*") -Destination (Join-Path $standalone "public") -Recurse -Force
  }

  Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2

  robocopy $standalone $appDir /MIR /NFL /NDL /NJH /NJS /XF ".env" | Out-Null
  if ($LASTEXITCODE -gt 7) { throw "robocopy standalone 失败" }
  Copy-Item -Path $targetEnvPath -Destination (Join-Path $appDir ".env") -Force
  if (Test-Path (Join-Path $RepoDir "workers")) {
    Copy-Item -Path (Join-Path $RepoDir "workers\*") -Destination $workersDir -Recurse -Force
  }
} finally {
  Pop-Location
}

# 7. 防火墙放行 + 注册/启动 Windows 服务
Write-Step "Step 7/7: 放行防火墙端口 $Port 并启动后台服务 $ServiceName..."
$fwRule = Get-NetFirewallRule -DisplayName "NexFab AI CRM ($Port)" -ErrorAction SilentlyContinue
if (-not $fwRule) {
  New-NetFirewallRule -DisplayName "NexFab AI CRM ($Port)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null
}

$nssmCandidates = @(
  (Join-Path $GoodJobRoot "nssm\nssm.exe"),
  (Join-Path $GoodJobRoot "tools\nssm.exe"),
  "C:\tools\nssm\nssm.exe",
  "nssm.exe"
)
$nssm = $nssmCandidates | Where-Object { (Get-Command $_ -ErrorAction SilentlyContinue) -or (Test-Path $_) } | Select-Object -First 1
$nodeExe = (Get-Command node.exe).Source

if ($nssm) {
  $svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
  if (-not $svc) {
    & $nssm install $ServiceName $nodeExe (Join-Path $appDir "server.js")
  }
  & $nssm set $ServiceName AppDirectory $appDir
  & $nssm set $ServiceName AppEnvironmentExtra "NODE_ENV=production" "PORT=$Port" "HOSTNAME=0.0.0.0"
  & $nssm set $ServiceName AppStdout (Join-Path $logDir "stdout.log")
  & $nssm set $ServiceName AppStderr (Join-Path $logDir "stderr.log")
  & $nssm set $ServiceName Start SERVICE_AUTO_START
  Start-Service -Name $ServiceName
  Write-Host "  已通过 NSSM 注册并启动开机自启服务：$ServiceName" -ForegroundColor Green
} else {
  Write-Host "  未找到 nssm.exe，改为后台进程启动（建议后续用 NSSM 注册为开机服务）：" -ForegroundColor Yellow
  Start-Process -FilePath $nodeExe -ArgumentList (Join-Path $appDir "server.js") -WorkingDirectory $appDir -WindowStyle Hidden
}

# 健康检查
Start-Sleep -Seconds 3
$ok = $false
for ($i = 1; $i -le 12; $i++) {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 5
    if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400) { $ok = $true; break }
  } catch { Start-Sleep -Seconds 2 }
}

Write-Host ""
if ($ok) {
  Write-Host "============================================================" -ForegroundColor Green
  Write-Host " NexFab AI CRM 已在 LM-01 初始化并迁移完成！" -ForegroundColor Green
  Write-Host " 局域网访问地址: http://192.168.1.10:$Port/" -ForegroundColor Green
  Write-Host " 旧版 GoodJobCRM (4188) 与 MySQL 保持原样未受任何影响。" -ForegroundColor Green
  Write-Host "============================================================" -ForegroundColor Green
} else {
  Write-Host "服务已启动但健康检查暂未返回 200，请查看日志: $logDir\stderr.log" -ForegroundColor Yellow
}
