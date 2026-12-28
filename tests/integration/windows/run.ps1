# Explicit opt-in to synthetic window capture. Never use a live Discord window.
param([switch]$Edge)
$ErrorActionPreference = 'Stop'
$bin = Join-Path $PSScriptRoot '..\..\..\dist\tests'

function Invoke-WindowTest([string]$Name, [string]$Mode) {
    $exe = Join-Path $bin "$Name.exe"
    if (!(Test-Path -LiteralPath $exe)) { throw "Missing $Name.exe. Run .\build.ps1 -WithFixtures first." }
    Write-Host "Running $Name $Mode"
    if ($Mode) { & $exe $Mode } else { & $exe }
    if ($LASTEXITCODE) { throw "$Name $Mode failed at check $LASTEXITCODE." }
}

Invoke-WindowTest Host
Invoke-WindowTest WindowTests --synthetic
Invoke-WindowTest StreamCaptureTest --synthetic
Invoke-WindowTest MirrorFixture --synthetic
if ($Edge) { Invoke-WindowTest WindowTests --edge }
