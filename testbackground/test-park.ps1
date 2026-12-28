param([switch]$RunSynthetic)
$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    $lib='C:\Program Files (x86)\Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8'
    $flags=@('/nologo','/noconfig','/nostdlib+','/optimize+','/langversion:5','/platform:x64','/codepage:65001')
    foreach ($ref in 'mscorlib','System','System.Core','System.Drawing','System.Security','System.Windows.Forms') {
        $flags+="/reference:$lib\$ref.dll"
    }
    $parts='Capture','Area','Recovery','Detection','MirrorFixture','EdgeParking' | ForEach-Object {"..\picker\$_.cs"}
    & $compiler @flags /target:exe /main:ParkedVideoTest /define:MIRROR_TEST /out:ParkedVideoTest.exe ParkedVideoTest.cs @parts
    if ($LASTEXITCODE -ne 0) {throw 'ParkedVideoTest compilation failed.'}
    Copy-Item -LiteralPath ..\capture\StreamCapture.dll -Destination .\StreamCapture.dll -Force
    if ($RunSynthetic) {
        & .\ParkedVideoTest.exe --synthetic
        if ($LASTEXITCODE -ne 0) {throw "ParkedVideoTest failed at check $LASTEXITCODE"}
    }
} finally { Pop-Location }
