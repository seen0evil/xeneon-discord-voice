# Called by build.ps1 -WithFixtures after the native capture test is built.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath "$PSScriptRoot\..\..\.."
try {
    $sources = @("$PSScriptRoot\MirrorFixture.cs", "$PSScriptRoot\WindowTests.cs")
    & .\tests\fixtures\compile-mirror.ps1 -Sources $sources -OutputDirectory dist\tests

    $compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    & $compiler /nologo /target:exe /main:FakeTray /optimize+ /codepage:65001 /out:dist\tests\Host.exe `
        /win32icon:local\Voice.ico '/resource:widget\assets\dusk.png,dusk.png' /reference:System.Windows.Forms.dll `
        /reference:System.Drawing.dll /reference:System.Web.Extensions.dll local\Tray.cs local\EdgeGesture.cs picker\EdgeDisplay.cs "$PSScriptRoot\Host.cs"
    if ($LASTEXITCODE) { throw 'Host.exe failed to compile.' }
    [void](New-Item -ItemType Directory -Force -Path dist\tests\Companion)
    Copy-Item -LiteralPath tests\fixtures\Companion\bridge.cjs -Destination dist\tests\Companion -Force
} finally { Pop-Location }
