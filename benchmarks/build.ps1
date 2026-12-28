# Optional. Use the capture DLL built by the regular project build.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath "$PSScriptRoot\.."
try {
    if (!(Test-Path -LiteralPath capture\StreamCapture.dll)) { throw 'Run .\build.ps1 first.' }
    & .\tests\fixtures\compile-mirror.ps1 -Sources benchmarks\FpsFixture.cs -OutputDirectory dist\benchmarks
    Copy-Item -LiteralPath capture\StreamCapture.dll -Destination dist\benchmarks -Force
} finally { Pop-Location }
