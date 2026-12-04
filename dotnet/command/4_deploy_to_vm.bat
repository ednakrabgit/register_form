@echo off
chcp 65001 >nul
setlocal

title Viriyah Insurance - Safe Automated PRD Deploy (free-tier-vm)

echo ===============================================================================
echo      Viriyah Insurance - Safe Automated Production Deploy Pipeline
echo      (Unit/Integration Tests + Build + Backup + Atomic Swap + Auto-Rollback)
echo ===============================================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\scripts\deploy_prd.ps1" %*
set EXIT_CODE=%errorlevel%

echo.
if %EXIT_CODE% neq 0 (
    echo [ERROR] Deployment failed with exit code %EXIT_CODE%.
) else (
    echo [OK] Deployment finished cleanly.
)
pause
exit /b %EXIT_CODE%
