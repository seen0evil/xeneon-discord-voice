param([switch]$WithFixture)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    $refs = "\Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8"
    $lib = (Get-Item -LiteralPath 'C:\Program Files (x86)').FullName + $refs
    $flags = @('/nologo','/noconfig','/nostdlib+','/optimize+','/langversion:5','/platform:x64','/codepage:65001')
    foreach ($name in 'mscorlib','System','System.Core','System.Drawing','System.Security','System.Windows.Forms') {
        $flags += "/reference:$lib\$name.dll"
    }
    & $compiler @flags /target:winexe /win32icon:..\local\Voice.ico /out:StreamMirror.exe Capture.cs Area.cs Detection.cs Recovery.cs PlayerBehind.cs EdgeParking.cs Picker.cs
    if ($LASTEXITCODE -ne 0) { throw 'StreamMirror compilation failed' }
    Copy-Item -LiteralPath ..\capture\StreamCapture.dll -Destination .\StreamCapture.dll -Force
    $self = Start-Process -FilePath (Join-Path $PSScriptRoot 'StreamMirror.exe') -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
    if ($self.ExitCode -ne 0) { throw "StreamMirror self-test failed at check $($self.ExitCode)" }
    Write-Output 'StreamMirror.exe built. Geometry, title, filter, JPEG, DPAPI, detection and freshness checks passed.'
    if ($WithFixture) {
        & $compiler @flags /target:exe /define:MIRROR_TEST /out:MirrorFixture.exe Capture.cs Area.cs Detection.cs Recovery.cs MirrorFixture.cs
        if ($LASTEXITCODE -ne 0) { throw 'MirrorFixture compilation failed' }
        Write-Output 'MirrorFixture.exe built. It only runs with --synthetic.'
    }
} finally { Pop-Location }
