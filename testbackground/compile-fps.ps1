$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    $lib='C:\Program Files (x86)\Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8'
    $flags=@('/nologo','/noconfig','/nostdlib+','/optimize+','/langversion:5','/platform:x64','/codepage:65001','/target:exe','/define:MIRROR_TEST')
    foreach ($ref in 'mscorlib','System','System.Core','System.Drawing','System.Security','System.Windows.Forms') {
        $flags+="/reference:$lib\$ref.dll"
    }
    $parts='Capture','Area','Recovery','Detection','MirrorFixture','EdgeParking' | ForEach-Object {"..\picker\$_.cs"}
    & $compiler @flags /main:FpsFixture /out:FpsFixture.exe FpsFixture.cs @parts
    if ($LASTEXITCODE -ne 0) {throw 'FpsFixture compilation failed.'}
    & $compiler @flags /main:MirrorFixture /out:MirrorFixture.exe @parts
    if ($LASTEXITCODE -ne 0) {throw 'MirrorFixture compilation failed.'}
    Copy-Item -LiteralPath ..\capture\StreamCapture.dll -Destination .\StreamCapture.dll -Force
} finally { Pop-Location }
