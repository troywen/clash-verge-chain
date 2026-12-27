# One-click Windows build script for Clash Verge Rev (Residential Chain Edition)
# Run in PowerShell on Windows 10/11 (x64).
# Prerequisites:
#   - Node.js 22+ & pnpm
#   - Rust toolchain (rustup; repo rust-toolchain.toml pins the version automatically)
#   - Visual Studio Build Tools 2022 ("Desktop development with C++")
#   - WebView2 Runtime (preinstalled on Windows 11)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

Write-Host "==> Checking required tools..." -ForegroundColor Cyan
foreach ($cmd in @("node", "pnpm", "cargo", "rustc")) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        throw "Missing required command: $cmd. Please install it first."
    }
}

Write-Host "==> Installing frontend dependencies..." -ForegroundColor Cyan
pnpm install --frozen-lockfile

Write-Host "==> Running prebuild (downloading mihomo sidecar & resources for Windows x64)..." -ForegroundColor Cyan
pnpm run prebuild x86_64-pc-windows-msvc

Write-Host "==> Generating i18n types..." -ForegroundColor Cyan
pnpm run i18n:types

Write-Host "==> Building Windows installer (NSIS)..." -ForegroundColor Cyan
pnpm run build -- --target x86_64-pc-windows-msvc --bundles nsis

$OutDir = Join-Path $RepoRoot "src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis"
Write-Host ""
Write-Host "==> Build finished! Installer location:" -ForegroundColor Green
if (Test-Path $OutDir) {
    Get-ChildItem $OutDir -Filter "*.exe" | ForEach-Object {
        Write-Host "    $($_.FullName)" -ForegroundColor Green
    }
} else {
    Write-Host "    (Check $OutDir)" -ForegroundColor Yellow
}
