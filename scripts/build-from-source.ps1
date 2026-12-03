# Build the Screencap Windows app yourself, from this source code, on your own Windows PC.
#
# Nothing here needs Screencap's keys. The installer this makes is UNSIGNED, so when you run it
# Windows SmartScreen will warn you and show "Unknown publisher". That is expected for your own build.
# The app talks to https://screencap.co exactly like the official download, so you sign in and share
# as usual. Read the code first (or have an AI assistant review it), then run, in PowerShell:
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-from-source.ps1
#
# You need (the script checks all of these first and tells you what is missing):
#   - Git for Windows (https://git-scm.com/download/win). It provides bash, which the build uses.
#   - Rust (https://rustup.rs).
#   - Bun (https://bun.sh).
#   - Node 20 or newer (https://nodejs.org).
#   - Visual Studio 2022 or Build Tools 2022 with the "Desktop development with C++" workload,
#     plus its "C++ Clang tools for Windows" and "C++ CMake tools for Windows" components.
# The first build takes about 1 to 2 hours on a typical PC (less on later builds) and needs about
# 16 GB of RAM (or a large pagefile) and 20 GB of free disk space.
#
# Works in Windows PowerShell 5.1 and PowerShell 7. x64 Windows only.

$ErrorActionPreference = "Stop"
Set-StrictMode -Version 2.0

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

# Not named TARGET: the web build (vinxi) reads TARGET as its server preset and fails.
$RustTarget = "x86_64-pc-windows-msvc"

function Stop-Build([string]$Message) {
    Write-Host ""
    Write-Host "ERROR: $Message" -ForegroundColor Red
    exit 1
}

# Run a native command and stop on failure. $ErrorActionPreference = "Stop" does not catch a failing
# native command in PowerShell 5.1, so we check the exit code ourselves.
function Invoke-Step([string]$Name, [scriptblock]$Command) {
    Write-Host ""
    Write-Host "== $Name"
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $global:LASTEXITCODE = 0
    try {
        & $Command
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    if ($code -ne 0) {
        Stop-Build "Step failed: $Name (exit code $code). Scroll up for the cause."
    }
}

# --- Windows on x64 only -------------------------------------------------------------------------
$arch = $env:PROCESSOR_ARCHITECTURE
if ($env:PROCESSOR_ARCHITEW6432) { $arch = $env:PROCESSOR_ARCHITEW6432 }
try {
    $arch = [string][System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture
} catch {
    # Older .NET: keep the environment variable value.
}
if ($arch -match "Arm") {
    Stop-Build "This build supports 64-bit Intel/AMD (x64) Windows only. ARM64 Windows is not supported."
}
if ($env:OS -ne "Windows_NT") {
    Stop-Build "This script builds the Windows app and runs on Windows only. On a Mac use scripts/build-from-source.sh."
}

# --- Prerequisites ---------------------------------------------------------------------------------
$env:PATH = "$env:USERPROFILE\.bun\bin;$env:USERPROFILE\.cargo\bin;$env:PATH"
$missing = New-Object System.Collections.Generic.List[string]

function Find-Command([string]$Name) {
    return (Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1)
}

# Git for Windows: the build runs bash scripts (scripts/build-gpui-binary.sh and friends) and clones a
# pinned dependency with git. Use Git's own bash, never the WSL bash.exe in System32.
$gitBashDir = $null
$git = Find-Command "git"
if ($git) {
    $gitRoot = Split-Path -Parent (Split-Path -Parent $git.Source)
    foreach ($candidate in @("$gitRoot\bin\bash.exe", "$env:ProgramFiles\Git\bin\bash.exe")) {
        if (Test-Path $candidate) { $gitBashDir = Split-Path -Parent $candidate; break }
    }
} elseif (Test-Path "$env:ProgramFiles\Git\bin\bash.exe") {
    $gitBashDir = "$env:ProgramFiles\Git\bin"
}
if (-not $gitBashDir) {
    $missing.Add("Git for Windows (provides bash and git): https://git-scm.com/download/win")
}

if (-not (Find-Command "rustup") -or -not (Find-Command "cargo")) {
    $missing.Add("Rust via rustup: https://rustup.rs")
}
if (-not (Find-Command "bun")) {
    $missing.Add("Bun: https://bun.sh")
}

$node = Find-Command "node"
if (-not $node) {
    $missing.Add("Node 20 or newer: https://nodejs.org")
} else {
    $nodeVersion = (& node --version) -replace "^v", ""
    $nodeMajor = 0
    [void][int]::TryParse(($nodeVersion -split "\.")[0], [ref]$nodeMajor)
    if ($nodeMajor -lt 20) {
        $missing.Add("Node 20 or newer (found $nodeVersion): https://nodejs.org")
    }
}

# Visual Studio 2022 / Build Tools 2022 with the C++ workload. scripts/setup.js uses vswhere to find
# it, bundles the VC++ runtime DLLs and needs libclang (for bindgen) and cmake from it.
$vsPath = $null
$vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
$vsHint = "Visual Studio 2022 or Build Tools 2022 with the 'Desktop development with C++' workload, " +
    "plus the components 'C++ Clang tools for Windows' and 'C++ CMake tools for Windows': " +
    "https://visualstudio.microsoft.com/downloads/ (Build Tools for Visual Studio 2022)"
if (-not (Test-Path $vswhere)) {
    $missing.Add($vsHint)
} else {
    $found = & $vswhere -latest -products "*" -requires "Microsoft.VisualStudio.Component.VC.Tools.x86.x64" -property installationPath
    if ($found) { $vsPath = ([string]($found | Select-Object -First 1)).Trim() }
    if (-not $vsPath) {
        $missing.Add($vsHint)
    } else {
        if (-not (Test-Path (Join-Path $vsPath "VC\Tools\LLVM\x64\bin\libclang.dll"))) {
            $missing.Add("Visual Studio component 'C++ Clang tools for Windows' (Visual Studio Installer, Modify, Individual components)")
        }
        $vsCmake = Join-Path $vsPath "Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
        if (-not (Test-Path $vsCmake) -and -not (Find-Command "cmake")) {
            $missing.Add("Visual Studio component 'C++ CMake tools for Windows' (or cmake on your PATH: https://cmake.org/download/)")
        }
    }
}

if ($missing.Count -gt 0) {
    Write-Host ""
    Write-Host "Missing tools. Install these, then run this script again:" -ForegroundColor Red
    foreach ($item in $missing) { Write-Host "  - $item" -ForegroundColor Red }
    Write-Host "Open a NEW PowerShell window after installing so the new tools are on your PATH."
    exit 1
}

# Make sure `bash` means Git's bash for every child process (the build calls plain "bash").
$env:PATH = "$gitBashDir;$env:PATH"

$ramGb = 0
try { $ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB) } catch { }
if ($ramGb -gt 0 -and $ramGb -lt 16) {
    Write-Host "Note: this PC has about $ramGb GB of RAM. The final link step is heavy; if it fails with an" -ForegroundColor Yellow
    Write-Host "out-of-memory or 'paging file is too small' error, enlarge the Windows pagefile and run again." -ForegroundColor Yellow
}

# --- Version and environment -----------------------------------------------------------------------
$cargoToml = Join-Path $RepoRoot "apps\desktop\src-tauri\Cargo.toml"
$versionLine = Select-String -Path $cargoToml -Pattern '^version = "(.*)"$' | Select-Object -First 1
if (-not $versionLine) { Stop-Build "Could not read the app version from apps\desktop\src-tauri\Cargo.toml." }
$Version = $versionLine.Matches[0].Groups[1].Value

# No Screencap secrets: forget any signing settings, and anything that confuses the web build.
foreach ($name in @("TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
        "AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET", "TARGET")) {
    Remove-Item "Env:$name" -ErrorAction SilentlyContinue
}

Write-Host "== Building Screencap $Version for $RustTarget"

$envFile = Join-Path $RepoRoot ".env"
if (Test-Path $envFile) {
    Write-Host "Found an existing .env in the repository root. Keeping it as it is."
} else {
    $lines = @(
        "appVersion=$Version",
        "VITE_ENVIRONMENT=production",
        "VITE_SERVER_URL=https://screencap.co",
        "NEXT_PUBLIC_WEB_URL=https://screencap.co",
        "NEXTAUTH_URL=https://screencap.co",
        "RUST_TARGET_TRIPLE=$RustTarget"
    )
    [System.IO.File]::WriteAllText($envFile, (($lines -join "`n") + "`n"), (New-Object System.Text.ASCIIEncoding))
    Write-Host "Wrote .env (public settings only, no secrets)."
}

$env:RUST_TARGET_TRIPLE = $RustTarget

# The setup step unpacks archives with Windows PowerShell (powershell.exe). When this script runs in
# PowerShell 7, its module path leaks into that child process and Expand-Archive fails to load, so
# hand child processes the plain Windows PowerShell module path.
if ($PSVersionTable.PSVersion.Major -ge 6) {
    $env:PSModulePath = "$env:ProgramFiles\WindowsPowerShell\Modules;$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
}

# --- Build -------------------------------------------------------------------------------------------
Invoke-Step "Adding the Rust target $RustTarget" { rustup target add $RustTarget }
Invoke-Step "Installing JavaScript dependencies (bun install)" { bun install }
Invoke-Step "Downloading FFmpeg and the other native libraries (cap-setup)" { bun run cap-setup }
Invoke-Step "Building the desktop helper programs" { bash ./scripts/build-desktop-binaries.sh $RustTarget }

# Skip the update archives (those need Screencap's updater key). The JSON goes in a file because
# Windows PowerShell 5.1 mangles quotes in command-line arguments.
$noUpdaterConfig = Join-Path ([System.IO.Path]::GetTempPath()) "screencap-no-updater.json"
[System.IO.File]::WriteAllText($noUpdaterConfig, '{"bundle":{"createUpdaterArtifacts":false}}', (New-Object System.Text.ASCIIEncoding))

$oldCi = $env:CI
$env:CI = "false"   # https://github.com/tauri-apps/tauri-action/issues/740
$env:TURBO_FORCE = "true"
Push-Location (Join-Path $RepoRoot "apps\desktop")
try {
    Invoke-Step "Building the app and the NSIS installer (the long step)" {
        bun run build:tauri --target $RustTarget --config src-tauri/tauri.prod.conf.json --config $noUpdaterConfig --bundles nsis
    }
} finally {
    Pop-Location
    if ($null -eq $oldCi) { Remove-Item Env:CI -ErrorAction SilentlyContinue } else { $env:CI = $oldCi }
}

# --- Result ------------------------------------------------------------------------------------------
$nsisDir = Join-Path $RepoRoot "target\$RustTarget\release\bundle\nsis"
$installer = Join-Path $nsisDir "Screencap_${Version}_x64-setup.exe"
if (-not (Test-Path $installer)) {
    $other = $null
    if (Test-Path $nsisDir) {
        $other = Get-ChildItem -Path $nsisDir -Filter "*-setup.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    }
    if (-not $other) { Stop-Build "Build finished but no installer was found in $nsisDir." }
    $installer = $other.FullName
}

Write-Host ""
Write-Host "Built: $installer" -ForegroundColor Green
Write-Host "Run it to install. Windows SmartScreen will warn: click 'More info', then 'Run anyway'. The publisher shows as unknown because this is your own unsigned build."
exit 0
