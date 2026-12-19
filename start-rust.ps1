# Runs the Rust base. Builds first (release) if the binary is missing or older than the source.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

# Make sure cargo is on PATH for this session.
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) { $env:Path = "$cargoBin;$env:Path" }

$exe = Join-Path $root 'target\release\sunteam-base.exe'
$needsBuild = -not (Test-Path $exe)
if (-not $needsBuild) {
  $exeTime = (Get-Item $exe).LastWriteTime
  $srcNewer = Get-ChildItem -Recurse -File -Include *.rs, Cargo.toml -Path $root | Where-Object { $_.LastWriteTime -gt $exeTime -and $_.FullName -notlike '*\target\*' }
  if ($srcNewer) { $needsBuild = $true }
}

if ($needsBuild) {
  Write-Host 'Building release binary...' -ForegroundColor Yellow
  & cargo build --release
  if ($LASTEXITCODE -ne 0) { throw 'cargo build failed' }
}

if (-not $env:PORT) { $env:PORT = '8080' }
if (-not $env:SITE_DIR) { $env:SITE_DIR = $root }
& $exe
