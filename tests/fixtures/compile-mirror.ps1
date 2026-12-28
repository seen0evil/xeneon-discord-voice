# Called from the repository root by both fixture builds. MIRROR_TEST
# replaces the external player probe with MirrorFixture's synthetic stub.
param([string[]]$Sources, [string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$lib = Join-Path ${env:ProgramFiles(x86)} 'Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8'
$flags = @('/nologo','/noconfig','/nostdlib+','/optimize+','/langversion:5','/platform:x64','/codepage:65001','/target:exe','/define:MIRROR_TEST')
foreach ($ref in 'mscorlib','System','System.Core','System.Drawing','System.Security','System.Windows.Forms') {
    $flags += "/reference:$lib\$ref.dll"
}
$parts = 'Capture','Area','Recovery','Detection','EdgeDisplay','EdgeParking','PlayerBehind' | ForEach-Object { "picker\$_.cs" }
[void](New-Item -ItemType Directory -Force -Path $OutputDirectory)
foreach ($source in $Sources) {
    $name = [IO.Path]::GetFileNameWithoutExtension($source)
    & $compiler @flags "/out:$OutputDirectory\$name.exe" $source tests\fixtures\TestPanel.cs @parts
    if ($LASTEXITCODE) { throw "$name.exe failed to compile." }
}
