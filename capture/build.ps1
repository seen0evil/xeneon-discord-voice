param([switch]$BuildTest)
$ErrorActionPreference = 'Stop'
$finder = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs = & $finder -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Install MSVC x64 and a Windows 10 or 11 SDK with C++/WinRT headers.' }
$vc = (Get-ChildItem -Directory -LiteralPath "$vs\VC\Tools\MSVC" | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1).FullName
$kit = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10'
$sdk = (Get-ChildItem -Directory -LiteralPath "$kit\Include" | Where-Object { Test-Path "$($_.FullName)\cppwinrt\winrt\Windows.Graphics.Capture.h" } | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1).Name
if (!$sdk) { throw 'C++/WinRT headers were not found.' }
$compiler = "$vc\bin\Hostx64\x64\cl.exe"
$previous = @($env:INCLUDE, $env:LIB, $env:TEMP, $env:TMP)
Push-Location -LiteralPath $PSScriptRoot
try {
    $env:INCLUDE = "$vc\include;$kit\Include\$sdk\ucrt;$kit\Include\$sdk\shared;$kit\Include\$sdk\um;$kit\Include\$sdk\winrt;$kit\Include\$sdk\cppwinrt"
    $env:LIB = "$vc\lib\x64;$kit\Lib\$sdk\ucrt\x64;$kit\Lib\$sdk\um\x64"
    $env:TEMP = $PSScriptRoot
    $env:TMP = $PSScriptRoot
    $flags = @('/nologo','/std:c++20','/MT','/O2','/EHsc','/W4','/utf-8','/guard:cf','/DUNICODE','/D_UNICODE')
    & $compiler @flags /LD StreamCapture.cpp /Fe:StreamCapture.dll /link /guard:cf /DYNAMICBASE /NXCOMPAT windowsapp.lib runtimeobject.lib user32.lib d3d11.lib ole32.lib
    if ($LASTEXITCODE) { throw 'StreamCapture.dll failed to compile.' }
    & "$vc\bin\Hostx64\x64\dumpbin.exe" /nologo /exports /dependents StreamCapture.dll
    if ($BuildTest) {
        $out = '..\dist\tests'
        [void](New-Item -ItemType Directory -Force -Path $out)
        & $compiler @flags ..\tests\integration\windows\StreamCaptureTest.cpp "/Fo:$out\StreamCaptureTest.obj" "/Fe:$out\StreamCaptureTest.exe" /link /guard:cf StreamCapture.lib user32.lib gdi32.lib ole32.lib
        if ($LASTEXITCODE) { throw 'StreamCaptureTest.exe failed to compile.' }
        Copy-Item -LiteralPath StreamCapture.dll -Destination $out -Force
    }
} finally {
    $env:INCLUDE, $env:LIB, $env:TEMP, $env:TMP = $previous
    Pop-Location
}
