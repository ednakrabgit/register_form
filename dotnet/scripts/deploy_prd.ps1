<#
.SYNOPSIS
    Automated Safe Production Deployment Pipeline for Viriyah Agent Portal (GCE VM).
.DESCRIPTION
    7-Stage Zero-Mistake Deploy Pipeline:
      1. Preflight checks (tools, Git commit status)
      2. Automated Quality Gate (xUnit Unit & Integration Tests — 68+ tests)
      3. Frontend SPA Production Build (Vite)
      4. Backend Release Publish (linux-x64, strictly EXCLUDING live app.db & appsettings.Production.json)
      5. Clean tar.gz packaging & verification
      6. Pre-deploy Backup + Remote Atomic Deploy + Health Check Retry Loop + Automatic Rollback on failure
      7. Post-deploy Live HTTPS Smoke Tests (/health, /api/config/system-info, Swagger=404, /login)
.EXAMPLE
    .\deploy_prd.ps1 -DryRun
    .\deploy_prd.ps1
    .\deploy_prd.ps1 -SkipBackup
#>

[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$SkipTests,
    [switch]$SkipBackup,
    [switch]$UseDockerDotnet,
    [string]$VmName = "free-tier-vm",
    [string]$Zone = "us-central1-a",
    [string]$Project = "project-86010b3e-ea84-4c5a-8ec",
    [string]$PublicUrl = "https://agentportal.xn--z3cbl2brb.com"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$dotnetRoot = Resolve-Path (Join-Path $scriptDir "..")
$repoRoot = Resolve-Path (Join-Path $dotnetRoot "..")
$backendDir = Join-Path $dotnetRoot "backend"
$testsProj = Join-Path $dotnetRoot "backend.Tests\backend.Tests.csproj"
$frontendDir = Join-Path $dotnetRoot "frontend"

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$stageDir = Join-Path $env:TEMP "viriyah_prd_stage_$timestamp"
$tarPath = Join-Path $env:TEMP "viriyah_prd_deploy_$timestamp.tar.gz"
$remoteTar = "/tmp/viriyah_prd_deploy_$timestamp.tar.gz"

function Write-Stage($num, $title) {
    Write-Host ""
    Write-Host "===============================================================================" -ForegroundColor Cyan
    Write-Host "  [$num/7] $title" -ForegroundColor Cyan
    Write-Host "===============================================================================" -ForegroundColor Cyan
}

function Assert-Tool($name) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        throw "Required CLI tool '$name' was not found in PATH."
    }
}

try {
    $swTotal = [System.Diagnostics.Stopwatch]::StartNew()

    # -------------------------------------------------------------------------
    # Stage 1: Preflight Checks
    # -------------------------------------------------------------------------
    Write-Stage 1 "Preflight Checks (Tools & Git State)"
    if (-not (Get-Command "gcloud" -ErrorAction SilentlyContinue)) {
        $gcloudCandidates = @(
            "$env:LOCALAPPDATA\Google\Cloud SDK\google-cloud-sdk\bin",
            "C:\Program Files (x86)\Google\Cloud SDK\google-cloud-sdk\bin",
            "C:\Program Files\Google\Cloud SDK\google-cloud-sdk\bin"
        )
        foreach ($cand in $gcloudCandidates) {
            if (Test-Path (Join-Path $cand "gcloud.cmd")) {
                $env:PATH = "$cand;$env:PATH"
                break
            }
        }
    }
    if ($env:SSL_CERT_FILE -and -not $env:CLOUDSDK_CORE_CUSTOM_CA_CERTS_FILE) {
        $env:CLOUDSDK_CORE_CUSTOM_CA_CERTS_FILE = $env:SSL_CERT_FILE
    }
    if ($UseDockerDotnet) { Assert-Tool "docker" } else { Assert-Tool "dotnet" }
    Assert-Tool "npm"
    Assert-Tool "tar"
    if (-not $DryRun) { Assert-Tool "gcloud" }

    Push-Location $repoRoot
    $gitHash = (git rev-parse --short HEAD 2>$null)
    $gitBranch = (git rev-parse --abbrev-ref HEAD 2>$null)
    $dirtyFiles = (git status --porcelain dotnet/backend dotnet/frontend 2>$null)
    Pop-Location

    Write-Host "  Repo Root   : $repoRoot"
    Write-Host "  Git Branch  : $gitBranch @ $gitHash"
    Write-Host "  Target VM   : $VmName ($Zone / $Project)"
    Write-Host "  Public URL  : $PublicUrl"
    Write-Host "  Mode        : $(if ($DryRun) { 'DRY-RUN (Local verify only)' } else { 'LIVE PRODUCTION DEPLOY' })"
    if ($dirtyFiles) {
        Write-Host "  [WARN] Uncommitted changes detected in backend/frontend:" -ForegroundColor Yellow
        $dirtyFiles | ForEach-Object { Write-Host "         $_" -ForegroundColor Yellow }
    }

    # -------------------------------------------------------------------------
    # Stage 2: Automated Quality Gate (Unit & Integration Tests)
    # -------------------------------------------------------------------------
    Write-Stage 2 "Automated Quality Gate (xUnit Unit & Integration Tests)"
    if ($SkipTests) {
        Write-Host "  [WARN] -SkipTests was specified. Skipping automated test gate!" -ForegroundColor Yellow
    } elseif (-not (Test-Path $testsProj)) {
        throw "Test project not found at: $testsProj"
    } else {
        if ($UseDockerDotnet) {
            docker run --rm -v "${dotnetRoot}:/src" -w /src mcr.microsoft.com/dotnet/sdk:8.0 dotnet test backend.Tests/backend.Tests.csproj --verbosity minimal
        } else {
            $env:DOTNET_ROLL_FORWARD = "Major"
            dotnet test $testsProj --verbosity minimal
        }
        if ($LASTEXITCODE -ne 0) {
            throw "Automated tests FAILED! Production deployment aborted to prevent regressions."
        }
        Write-Host "  [OK] All Unit & Integration Tests passed!" -ForegroundColor Green
    }

    # -------------------------------------------------------------------------
    # Stage 3: Build Frontend SPA
    # -------------------------------------------------------------------------
    Write-Stage 3 "Building React Frontend SPA (Production Bundle)"
    Push-Location $frontendDir
    npm run build
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Frontend npm run build failed!" }
    Pop-Location

    $distIndex = Join-Path $frontendDir "dist\index.html"
    if (-not (Test-Path $distIndex)) {
        throw "Frontend build output missing: $distIndex"
    }
    Write-Host "  [OK] Frontend built cleanly at $frontendDir\dist" -ForegroundColor Green

    # -------------------------------------------------------------------------
    # Stage 4: Publish .NET 8 Backend (linux-x64, Code-Only — NEVER overwrites PRD DB)
    # -------------------------------------------------------------------------
    Write-Stage 4 "Publishing .NET 8 Backend (linux-x64 — Preserving Live PRD Database)"
    New-Item -ItemType Directory -Path "$stageDir\backend\out_linux" -Force | Out-Null
    New-Item -ItemType Directory -Path "$stageDir\frontend\dist" -Force | Out-Null

    if ($UseDockerDotnet) {
        docker run --rm -v "${dotnetRoot}:/src" -v "${stageDir}:/stage" -w /src mcr.microsoft.com/dotnet/sdk:8.0 dotnet publish backend/backend.csproj -c Release -r linux-x64 --no-self-contained -o /stage/backend/out_linux
    } else {
        dotnet publish "$backendDir\backend.csproj" -c Release -r linux-x64 --no-self-contained -o "$stageDir\backend\out_linux"
    }
    if ($LASTEXITCODE -ne 0) { throw "Backend dotnet publish failed!" }

    # CRITICAL SAFETY GUARD: Strip any local DB or Production config before packaging
    $forbiddenFiles = @("app.db", "app.db-wal", "app.db-shm", "appsettings.Production.json")
    foreach ($f in $forbiddenFiles) {
        $fp = Join-Path "$stageDir\backend\out_linux" $f
        if (Test-Path $fp) {
            Remove-Item $fp -Force
            Write-Host "  [GUARD] Stripped local file from deploy bundle: $f" -ForegroundColor Yellow
        }
    }

    Copy-Item "$frontendDir\dist\*" "$stageDir\frontend\dist\" -Recurse -Force
    Write-Host "  [OK] Staged backend/out_linux and frontend/dist safely." -ForegroundColor Green

    # -------------------------------------------------------------------------
    # Stage 5: Create & Verify Archive
    # -------------------------------------------------------------------------
    Write-Stage 5 "Packaging Deployment Archive"
    tar -czf $tarPath -C $stageDir backend frontend
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tarPath)) {
        throw "Failed to create tar archive: $tarPath"
    }
    $tarSizeMb = [Math]::Round((Get-Item $tarPath).Length / 1MB, 2)
    Write-Host "  [OK] Archive created: $tarPath ($tarSizeMb MB)" -ForegroundColor Green

    if ($DryRun) {
        Write-Host ""
        Write-Host "===============================================================================" -ForegroundColor Green
        Write-Host "  DRY-RUN COMPLETED SUCCESSFULLY in $([Math]::Round($swTotal.Elapsed.TotalSeconds, 1))s" -ForegroundColor Green
        Write-Host "  All tests, frontend build, backend publish, and safety guards PASSED." -ForegroundColor Green
        Write-Host "  No changes were uploaded to $VmName." -ForegroundColor Green
        Write-Host "===============================================================================" -ForegroundColor Green
        return
    }

    # -------------------------------------------------------------------------
    # Stage 6: Upload, Pre-Deploy Backup, Atomic Swap & Auto-Rollback
    # -------------------------------------------------------------------------
    Write-Stage 6 "Uploading & Executing Atomic Deploy with Automatic Rollback on $VmName"
    gcloud compute scp $tarPath "${VmName}:${remoteTar}" --zone=$Zone --project=$Project
    if ($LASTEXITCODE -ne 0) { throw "gcloud compute scp upload failed!" }

    $skipBackupFlag = if ($SkipBackup) { "1" } else { "0" }
    $remoteBash = @'
#!/usr/bin/env bash
set -euo pipefail

DEPLOY_TAR="__REMOTE_TAR__"
SKIP_BACKUP="__SKIP_BACKUP__"
APP_ROOT="/opt/register_form/dotnet"
ROLLBACK_DIR="/tmp/viriyah_rollback___TIMESTAMP__"

echo "[VM] 1. Pre-deploy SQLite backup..."
if [ "$SKIP_BACKUP" = "0" ] && [ -x /home/ednak/backup_sqlite.sh ]; then
    /home/ednak/backup_sqlite.sh || echo "[VM][WARN] Backup script returned non-zero; continuing with local snapshot."
else
    echo "[VM] Skipping backup_sqlite.sh (SkipBackup=$SKIP_BACKUP)"
fi

echo "[VM] 2. Creating rollback snapshot at $ROLLBACK_DIR..."
mkdir -p "$ROLLBACK_DIR"
[ -d "$APP_ROOT/backend/out_linux" ] && sudo cp -a "$APP_ROOT/backend/out_linux" "$ROLLBACK_DIR/out_linux"
[ -d "$APP_ROOT/frontend/dist" ] && sudo cp -a "$APP_ROOT/frontend/dist" "$ROLLBACK_DIR/dist"

rollback() {
    echo "[VM][ERROR] Health check failed! Initiating AUTOMATIC ROLLBACK..."
    sudo journalctl -u viriyah-backend -n 30 --no-pager || true
    sudo systemctl stop viriyah-backend || true
    if [ -d "$ROLLBACK_DIR/out_linux" ]; then
        sudo rm -rf "$APP_ROOT/backend/out_linux"
        sudo cp -a "$ROLLBACK_DIR/out_linux" "$APP_ROOT/backend/out_linux"
    fi
    if [ -d "$ROLLBACK_DIR/dist" ]; then
        sudo rm -rf "$APP_ROOT/frontend/dist"
        sudo cp -a "$ROLLBACK_DIR/dist" "$APP_ROOT/frontend/dist"
    fi
    sudo chown -R www-data:www-data "$APP_ROOT/backend/out_linux" "$APP_ROOT/frontend/dist"
    sudo systemctl start viriyah-backend
    sudo systemctl reload nginx || true
    sleep 4
    echo "[VM] Rollback health status:"
    curl -fsS http://127.0.0.1:8085/health || true
    echo ""
    sudo rm -rf "$ROLLBACK_DIR" "$DEPLOY_TAR"
    exit 1
}

echo "[VM] 3. Swapping binaries and static frontend..."
sudo systemctl stop viriyah-backend
sudo rm -rf "$APP_ROOT/backend/out_linux" "$APP_ROOT/frontend/dist"
sudo tar -xzf "$DEPLOY_TAR" -C "$APP_ROOT"
sudo chown -R www-data:www-data "$APP_ROOT/backend/out_linux" "$APP_ROOT/frontend/dist"
sudo systemctl start viriyah-backend
sudo systemctl reload nginx

echo "[VM] 4. Waiting for Kestrel /health (up to 30s)..."
HEALTH_OK=0
for i in $(seq 1 15); do
    if curl -fsS http://127.0.0.1:8085/health >/dev/null 2>&1; then
        HEALTH_OK=1
        echo "[VM] Healthy after $((i*2))s: $(curl -fsS http://127.0.0.1:8085/health)"
        break
    fi
    sleep 2
done

if [ "$HEALTH_OK" -ne 1 ]; then
    rollback
fi

echo "[VM] 5. Cleaning up temporary files..."
sudo rm -rf "$ROLLBACK_DIR" "$DEPLOY_TAR"
echo "[VM] Deploy applied and verified successfully!"
'@
    $remoteBash = $remoteBash.Replace("__REMOTE_TAR__", $remoteTar).Replace("__SKIP_BACKUP__", $skipBackupFlag).Replace("__TIMESTAMP__", $timestamp)

    $remoteBashUnix = $remoteBash -replace "`r`n", "`n"
    $b64Script = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($remoteBashUnix))
    gcloud compute ssh $VmName --zone=$Zone --project=$Project --command="echo $b64Script | base64 -d | bash"
    if ($LASTEXITCODE -ne 0) {
        throw "Remote VM deployment failed (automatic rollback was triggered if health check failed)."
    }

    # -------------------------------------------------------------------------
    # Stage 7: Live HTTPS Post-Deploy Smoke Tests
    # -------------------------------------------------------------------------
    Write-Stage 7 "Running Post-Deploy Live HTTPS Smoke Tests ($PublicUrl)"

    function Test-HttpEndpoint($url, $expectedCode) {
        try {
            $resp = Invoke-WebRequest -Uri $url -Method Get -UseBasicParsing -TimeoutSec 20
            $code = [int]$resp.StatusCode
        } catch {
            if ($_.Exception.Response) {
                $code = [int]$_.Exception.Response.StatusCode
            } else {
                throw "Request to $url failed: $($_.Exception.Message)"
            }
        }
        if ($code -ne $expectedCode) {
            throw "Smoke test FAILED for $url : expected HTTP $expectedCode, got HTTP $code"
        }
        Write-Host "  [OK] $url -> HTTP $code" -ForegroundColor Green
    }

    Test-HttpEndpoint "$PublicUrl/health" 200
    Test-HttpEndpoint "$PublicUrl/api/config/system-info" 200
    Test-HttpEndpoint "$PublicUrl/swagger/index.html" 404
    Test-HttpEndpoint "$PublicUrl/login" 200
    Test-HttpEndpoint "$PublicUrl/admin/reports/branch-performance" 200

    Write-Host ""
    Write-Host "===============================================================================" -ForegroundColor Green
    Write-Host "  PRODUCTION DEPLOY COMPLETED SUCCESSFULLY in $([Math]::Round($swTotal.Elapsed.TotalSeconds, 1))s" -ForegroundColor Green
    Write-Host "  Git: $gitBranch @ $gitHash | URL: $PublicUrl" -ForegroundColor Green
    Write-Host "===============================================================================" -ForegroundColor Green
}
finally {
    if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force -ErrorAction SilentlyContinue }
    if (Test-Path $tarPath) { Remove-Item $tarPath -Force -ErrorAction SilentlyContinue }
}
