# Windows x64. Run npm ci once in the repository before building.
# -WithFixtures also compiles the optional synthetic tests. It never runs capture.
[CmdletBinding()]
param([switch]$WithFixtures)

$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $version = (Get-Content -LiteralPath 'widget\manifest.json' -Encoding UTF8 -Raw | ConvertFrom-Json).version
    if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric widget version such as 0.7.0.' }
    $cli = Join-Path $PSScriptRoot 'node_modules\.bin\icuewidget.cmd'
    if (!(Test-Path -LiteralPath $cli -PathType Leaf)) { throw 'Run npm ci in the repository before building.' }
    & node.exe -e 'process.exit(parseInt(process.versions.node, 10) >= 22 ? 0 : 1)'
    if ($LASTEXITCODE) { throw 'Install Node.js 22 or newer.' }
    $framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
    $csc = Join-Path $framework 'csc.exe'
    $output = Join-Path $PSScriptRoot "dist\Discord-Voice-$version"
    $companion = Join-Path $output 'Companion'
    [void][IO.Directory]::CreateDirectory($companion)
    $docs = @('Setup.md', 'QuickStart.zh-CN.md', 'Find-stream.png', 'Restore-behind.png', 'Saved-area.png', 'Streams.png')
    foreach ($file in $docs) {
        Copy-Item -LiteralPath (Join-Path 'docs' $file) -Destination $output -Force
    }

    & $cli validate widget
    if ($LASTEXITCODE) { throw 'Widget validation failed.' }
    & $cli package widget --output "$output\Discord-Voice.icuewidget"
    if ($LASTEXITCODE) { throw 'Widget packaging failed.' }
    & node.exe preview.cjs "$output\Discord-Voice-Preview.html"
    if ($LASTEXITCODE) { throw 'Preview generation failed.' }

    $flags = @('/nologo', '/target:winexe', '/optimize+', '/codepage:65001')
    & $csc @flags /win32icon:local\Voice.ico '/resource:widget\assets\dusk.png,dusk.png' "/out:$output\Discord Voice.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll local\Tray.cs local\EdgeGesture.cs picker\EdgeDisplay.cs
    if ($LASTEXITCODE) { throw 'Discord Voice.exe failed to compile.' }
    & $csc @flags "/out:$companion\CallWindow.exe" "/reference:$framework\WPF\UIAutomationClient.dll" "/reference:$framework\WPF\UIAutomationTypes.dll" "/reference:$framework\WPF\WindowsBase.dll" local\CallWindow.cs
    if ($LASTEXITCODE) { throw 'CallWindow.exe failed to compile.' }

    & .\capture\build.ps1 -BuildTest:$WithFixtures
    & .\picker\PlayerBuild.ps1
    & .\picker\build.ps1
    if ($WithFixtures) { & .\tests\integration\windows\build.ps1 }
    $helpers = @('picker\StreamMirror.exe', 'picker\PlayerProbe.exe', 'capture\StreamCapture.dll',
                 'local\bridge.cjs', 'local\mirror.cjs', 'local\preferences.cjs', 'local\rpc.cjs')
    Copy-Item -LiteralPath $helpers -Destination $companion -Force

    # Check each executable once, from its final location with the packaged dependencies.
    foreach ($path in @('Discord Voice.exe', 'Companion\CallWindow.exe', 'Companion\StreamMirror.exe', 'Companion\PlayerProbe.exe')) {
        $exe = Join-Path $output $path
        $test = Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList '--self-test' -PassThru -Wait
        if ($test.ExitCode) { throw "$path failed self-test $($test.ExitCode)." }
        if ($path -ne 'Companion\CallWindow.exe' -and (Get-Item -LiteralPath $exe).VersionInfo.FileVersion -ne "$version.0") {
            throw "$path version does not match widget version $version."
        }
        Write-Host "$path self-test passed."
    }

    # Only package these runtime files. Extra files from local testing stay out.
    $runtime = $docs + @('Discord Voice.exe', 'Discord-Voice.icuewidget', 'Discord-Voice-Preview.html', 'Companion/CallWindow.exe')
    foreach ($path in $helpers) { $runtime += 'Companion/' + [IO.Path]::GetFileName($path) }
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $zipPath = "$output.zip"
    $tempZip = "$zipPath.$([guid]::NewGuid()).tmp"
    $zip = [IO.Compression.ZipFile]::Open($tempZip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($path in $runtime) {
            $file = Join-Path $output $path
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file, "Discord Voice/$path")
        }
    } finally {
        $zip.Dispose()
    }
    Move-Item -LiteralPath $tempZip -Destination $zipPath -Force
    Write-Host "Built $zipPath"
} finally {
    Pop-Location
}
