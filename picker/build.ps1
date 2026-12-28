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
    & $compiler @flags /target:winexe /win32icon:..\local\Voice.ico /out:StreamMirror.exe Capture.cs Area.cs Detection.cs Recovery.cs PlayerBehind.cs EdgeDisplay.cs EdgeParking.cs Picker.cs
    if ($LASTEXITCODE -ne 0) { throw 'StreamMirror compilation failed' }
    Copy-Item -LiteralPath ..\capture\StreamCapture.dll -Destination .\StreamCapture.dll -Force
} finally { Pop-Location }
